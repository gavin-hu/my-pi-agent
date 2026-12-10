/**
 * Plan-file storage for plan mode.
 *
 * A plan is written to disk as markdown: one file per plan, named from the
 * title and stamp. A refinement rewrites that file atomically, so the user can
 * read the same artifact the model is working from and the plan survives
 * outside the conversation without a partial write ever being visible.
 *
 * Plans live under `<agent-dir>/plans/<repo-key>`, keyed by the repository's
 * common git directory, so every worktree and every session of one repository
 * reads one store — a plan approved in a worktree is the same plan from the main
 * checkout. Outside a repository they land under `<agent-dir>/plans`. An
 * extension tool sees the session cwd rather than the worktree the user entered,
 * so the active worktree is applied before any path is resolved.
 *
 * Plans are outside the project, so they are never untracked files and never appear in a rewind
 * snapshot. A store an older version kept under `<repo>/.pi/plans` is moved in once, and nothing is
 * deleted before its plans have arrived. Paths and bytes only; tool wiring lives in `tools.ts`.
 */

import { existsSync, lstatSync, readFileSync, readdirSync, statSync } from "node:fs";
import type { LedgerClose } from "./ledger.ts";
import { join } from "node:path";
import {
	CONFIG_DIR_NAME,
	getAgentDir,
	type ExtensionAPI,
	withFileMutationQueue,
} from "@earendil-works/pi-coding-agent";
import { resolveEffectiveCwd } from "../../lib/host/env.ts";
import { sanitizeLine, shortenPath } from "../../lib/base/text.ts";
import {
	isContainedPlan,
	isPlanFileName,
	PLANS_DIR_NAME,
	plansDirFor,
	resolvePlanArg,
} from "../../lib/record/plans/paths.ts";
import { pageRevision } from "./doc/digest.ts";
import { scanDoc } from "./doc/scan.ts";
import { extractChecks, extractPlanSteps, setCheckStatuses, stepMarks, type StepMark } from "./doc/projections.ts";
import type { PlanNote, PlanState } from "./ledger.ts";
import type { NoteOutcomeClaim } from "./plan-note.ts";
import type { PlanDeferred } from "./types.ts";

/** Largest plan accepted, in UTF-8 bytes. */
export const MAX_PLAN_BYTES = 256 * 1024;

/**
 * A write the size limit refused, with the size that would have landed.
 *
 * A class rather than a bare `Error` because a caller has to be able to answer it as the
 * refusal it is: the browser page shows 413 with this sentence, where any other throw from
 * the store is a server fault. The cap belongs to the file, so both write paths throw this
 * and neither can grow past it.
 */
export class PlanTooLargeError extends Error {
	constructor(readonly bytes: number) {
		super(`The plan is too large with its review comments (${bytes} bytes; the limit is ${MAX_PLAN_BYTES}).`);
		this.name = "PlanTooLargeError";
	}
}
/** Longest slug derived from a plan title. */
const MAX_SLUG_LENGTH = 60;
/** A plan read from disk. */
export interface StoredPlan {
	/** Absolute path. */
	path: string;
	/** How the path is shown to the user: `~`-shortened, since plans live outside the project. */
	relativePath: string;
	content: string;
	bytes: number;
}

/**
 * A save refused because the plan is not the revision the page rendered.
 *
 * A class because the answer is not a server fault: the page reloads and reviews again, and
 * the write paths turn this into `409`. It is thrown from inside the per-plan queue, where
 * the file is read for the write that would follow — so "did the plan move" and "write it"
 * are one turn and no tick can land between them.
 */
export class PlanMovedError extends Error {
	constructor() {
		super("The plan changed on disk; reload the page and review again.");
		this.name = "PlanMovedError";
	}
}

/** A plan written to disk, carrying the title that named it. */
export interface WrittenPlan extends StoredPlan {
	title: string;
	/**
	 * The revision this write replaced, when it refined an existing plan: the text as the
	 * reviewer last read it, kept beside the plan.
	 */
	replaced?: { path: string; relativePath: string };
}

/** One row of the plan index: enough to choose a plan without opening it. */
export interface PlanSummary {
	/** Absolute path. */
	path: string;
	/** How the path is shown to the user: `~`-shortened, since plans live outside the project. */
	relativePath: string;
	/** The plan's `# title`, or a title derived from the file name. */
	title: string;
	/** File modification time, ms since the epoch. */
	modified: number;
	bytes: number;
	/** Steps done and total, or undefined for a file the store would not have written. */
	steps?: { done: number; total: number };
	/** What the landing answered, for a closed plan: the merge, the claims left unproven, and how many it holds. */
	close?: { merge?: string; unproven: number; checks: number };
	/** True when the file is over {@link MAX_PLAN_BYTES} and was listed without a read. */
	oversize?: boolean;
	/**
	 * The state its own record puts it in, which is the lane `/plans` draws it under.
	 *
	 * Every row has one: a file too large to read, and one that throws while being read, are
	 * `unrecorded` — the store cannot act on a record it never got.
	 */
	state: PlanState;
	/** For `unrecorded` only: the line that says why no approval can cover this file. */
	record?: { line: number; message: string };
}

export interface WritePlanInput {
	/** Short title; drives the file-name slug. */
	title: string;
	/** Full plan as markdown. */
	content: string;
	/** Existing file to overwrite (a refinement) instead of creating a new one. */
	planPath?: string;
}

export interface PlanStore {
	/** Directory plans are written to for `cwd`. */
	dirFor(cwd: string): Promise<string>;
	write(cwd: string, input: WritePlanInput): Promise<WrittenPlan>;
	/** Read a plan inside the plans directory, or undefined when missing/outside. */
	read(cwd: string, planPath: string): Promise<StoredPlan | undefined>;
	/**
	 * Remove a plan inside the plans directory, with the revision chain it wrote, or undefined
	 * when the path is missing or outside the store.
	 */
	remove(cwd: string, planPath: string): Promise<{ removed: string; revisions: number } | undefined>;
	/**
	 * Every plan in the directory, newest first. The directory is the index, so
	 * this is one `readdir`, one `stat` per file, and one bounded read per plan.
	 */
	index(cwd: string): Promise<PlanSummary[]>;
	/**
	 * Record that a person approved the promise this file holds now, and when.
	 *
	 * The revision does not move: an approval is not an edit. A refinement that changes a
	 * promise field clears it, which is what makes "this is not the plan I approved" a
	 * comparison rather than a memory.
	 */
	setApproval(cwd: string, planPath: string, at: string): Promise<StoredPlan>;
	/**
	 * Stamp a close into the plan's ledger: the landing that closed it, and the claims left open.
	 *
	 * A deviation the landing itself found — its own file list against the plan's — rides along, so
	 * the answer and the difference it named are one write rather than two.
	 */
	close(
		cwd: string,
		planPath: string,
		closed: LedgerClose,
		deviation?: { section: string; did: string; because: string },
	): Promise<StoredPlan>;
	/** Mark steps done in the body: the projection of the completed rows — a box is not a word. */
	markSteps(cwd: string, planPath: string, marks: readonly StepMark[]): Promise<StoredPlan>;
	/** Tick the claims a session's command answered, by index: additive, and no digest moves. */
	markChecks(cwd: string, planPath: string, checks: readonly number[]): Promise<StoredPlan>;
	/**
	 * Make these notes the plan's, writing only into the revision `options.expect` names when it
	 * is given — the check and the write share one turn of the per-plan queue.
	 *
	 * The list replaces the plan's: the page posts what it holds, so a note it dropped is gone.
	 * That is the one rule a delete needs, and it is why this is not a merge.
	 */
	saveFeedback(
		cwd: string,
		planPath: string,
		notes: readonly PlanNote[],
		options?: { expect?: string },
	): Promise<StoredPlan>;
	/**
	 * Write what became of these notes, by the instant each was made at, into the revision the caller
	 * read — the check and the write in one turn of the per-plan queue, like a save.
	 *
	 * A note whose section the revision deleted still takes its outcome: the record outlives the
	 * placement, and a card that lost its line is drawn at the column's foot rather than dropped. That
	 * is why this is not `saveFeedback` — that door refuses a note the body cannot hold. Optional
	 * because the doubles that stand in for a store (a capture's read-only plan, a command's) hold no
	 * ledger to write: `present` refuses a call that names outcomes when the door is absent, rather
	 * than reporting a write it did not make.
	 */
	answerNotes?(
		cwd: string,
		planPath: string,
		claims: readonly NoteOutcomeClaim[],
		options?: { expect?: string },
	): Promise<StoredPlan>;
	/**
	 * The line a one-time migration wants reported, or undefined.
	 *
	 * A moved store is the user's business — plans are not where they used to be —
	 * so the first caller that can show a notice takes it and clears it.
	 */
	takeNotice(): string | undefined;
}

/** Timestamp prefix the plan store adds to file names. */
const PLAN_STAMP = /^\d{4}-\d{2}-\d{2}-\d{4}-/;

/** Human title for a plan file name: drop the extension and the timestamp prefix. */
export function planTitle(fileName: string): string {
	return fileName.replace(/\.md$/i, "").replace(PLAN_STAMP, "") || fileName;
}

/** Turn a title into a filename-safe slug. */
export function slugify(title: string): string {
	const slug = title
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+/, "")
		.slice(0, MAX_SLUG_LENGTH)
		.replace(/-+$/, "");
	return slug || "plan";
}

/** Local `YYYY-MM-DD-HHmm` stamp. */
export function stamp(date: Date): string {
	const pad = (value: number): string => String(value).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

export function createPlanStore(pi: ExtensionAPI, options: { now?: () => Date; deferred: PlanDeferred }): PlanStore {
	const now = options.now ?? (() => new Date());
	// The store's own record: `saveFeedback` has an `options` of that call's, so this is held here.
	const deferred = options.deferred;
	// One `git rev-parse` per effective root; a worktree switch changes that root.
	const dirCache = new Map<string, { dir: string; root: string | undefined }>();
	let notice: string | undefined;

	const takeNotice = (): string | undefined => {
		const line = notice;
		notice = undefined;
		return line;
	};

	/**
	 * The root every path here is resolved against.
	 *
	 * A tool registered by an extension receives the session's cwd, not the
	 * worktree the user entered: only the built-ins are re-rooted. The worktree
	 * extension publishes its root in the environment, so this is where the two
	 * meet, and it is applied before the repository lookup, the migration of an
	 * older store, and the plan path resolution.
	 */
	const baseOf = (cwd: string): string => resolveEffectiveCwd(cwd);

	const resolve = async (cwd: string): Promise<{ dir: string; root: string | undefined }> => {
		// The repository key needs `git`, the heaviest thing a planning start could pay for: no plan
		// is read or written before this call, so the cluster loads here rather than at import.
		const { repoStoreDirFor } = await deferred.storePaths.get();
		const base = baseOf(cwd);
		const cached = dirCache.get(base);
		if (cached) return cached;
		const agentDir = getAgentDir();
		// The store is filed under the identity two machines agree on, inside the one layout, and a
		// store an older build wrote at the flat spelling is taken across once — one body shared
		// with every other owner, so the five cannot disagree about what that means.
		const { dir, repo } = await repoStoreDirFor(pi, base, agentDir, PLANS_DIR_NAME, (found) =>
			plansDirFor(agentDir, found),
		);
		dirCache.set(base, { dir, root: repo.fromGit ? repo.root : undefined });
		if (repo.fromGit) {
			// A second migration, and the one the shared helper cannot express: a store an older
			// version left in the checkout moves in *file by file*, with a fresh name for a
			// collision, rather than as one directory renamed into place. The move itself lives beside
			// the two helpers it calls, so it is not one more leaf between the store's types and its writer.
			const { migrateLegacyStore } = await deferred.planFiles.get();
			const moved = migrateLegacyStore(dir, join(base, CONFIG_DIR_NAME, "plans"));
			if (moved > 0) notice = `Moved ${moved} plan${moved === 1 ? "" : "s"} to ${shortenPath(dir)}.`;
		}
		return { dir, root: repo.fromGit ? repo.root : undefined };
	};

	const dirFor = async (cwd: string): Promise<string> => (await resolve(cwd)).dir;

	const write = async (cwd: string, input: WritePlanInput): Promise<WrittenPlan> => {
		const { createAtomic, ensurePlanDir, keepRevision, writeAtomic } = await deferred.planFiles.get();
		const base = baseOf(cwd);
		const title = input.title.trim();
		if (!title) throw new Error("A plan title is required.");
		const bytes = Buffer.byteLength(input.content, "utf-8");
		if (bytes > MAX_PLAN_BYTES) {
			throw new PlanTooLargeError(bytes);
		}

		const dir = await dirFor(base);
		ensurePlanDir(dir);

		// A new plan has nobody to read: the name is *claimed* with the finished text, so two
		// sessions writing one title in the same minute land on two files instead of the second
		// replacing the first.
		if (input.planPath === undefined) {
			const content = input.content;
			const nextBytes = Buffer.byteLength(content, "utf-8");
			if (nextBytes > MAX_PLAN_BYTES) {
				throw new PlanTooLargeError(nextBytes);
			}
			const path = createAtomic(dir, `${stamp(now())}-${slugify(title)}`, content);
			// A name can still land on a dangling symlink; refuse to write through it.
			if (!isContainedPlan(dir, path)) {
				throw new Error("The plan path is not writable inside the plans directory.");
			}
			return { path, relativePath: shortenPath(path), title, content, bytes: nextBytes };
		}

		const path = resolvePlanArg(dir, input.planPath);
		if (!isContainedPlan(dir, path)) {
			throw new Error("plan_path must be a markdown plan file inside the plans directory.");
		}
		// A refinement is a read-modify-write, so it takes its turn per plan file: a browser save
		// or a `steps` tick arriving beside it would otherwise be written back over from the copy
		// read before the other one landed.
		return withFileMutationQueue(path, async () => {
			// A refinement rewrites the body but not the review: every note whose section survives is
			// carried into the new ledger, so revising a plan under review does not discard what the
			// reader asked. Nothing is re-anchored: a note names a section and quotes its words, so it
			// moves with the section rather than being guessed at.
			const previous = existsSync(path) ? readFileSync(path, "utf-8") : undefined;
			const content =
				previous === undefined ? input.content : (await import("./plan-note.ts")).carryNotes(previous, input.content);
			const nextBytes = Buffer.byteLength(content, "utf-8");
			if (nextBytes > MAX_PLAN_BYTES) {
				throw new PlanTooLargeError(nextBytes);
			}

			// Both are kept: the plan is what the review and the model read from now on, and the
			// revision is what they read before this call — the only thing a diff, or a comment
			// carried onto a block that moved, can be answered against.
			// A refinement that changed nothing has nothing to keep: the copy would be the plan.
			const replaced = previous === undefined || previous === content ? undefined : keepRevision(path, previous);
			writeAtomic(path, content);
			return {
				path,
				relativePath: shortenPath(path),
				title,
				content,
				bytes: nextBytes,
				...(replaced === undefined ? {} : { replaced: { path: replaced, relativePath: shortenPath(replaced) } }),
			};
		});
	};

	const read = async (cwd: string, planPath: string): Promise<StoredPlan | undefined> => {
		const base = baseOf(cwd);
		const dir = await dirFor(base);
		const resolved = resolvePlanArg(dir, planPath);
		if (!isContainedPlan(dir, resolved) || !existsSync(resolved)) return undefined;
		try {
			const content = readFileSync(resolved, "utf-8");
			return {
				path: resolved,
				relativePath: shortenPath(resolved),
				content,
				bytes: Buffer.byteLength(content, "utf-8"),
			};
		} catch {
			return undefined;
		}
	};

	/**
	 * Remove a plan the store holds, with the revision chain it wrote.
	 *
	 * `read` is the guard: a path outside the store, or one that is not there, is not removed,
	 * so the caller needs no second containment rule. The chain leaves through the same naming
	 * a refinement writes, in `plan-files`, where the sweep's own removal reads it.
	 */
	const remove = async (cwd: string, planPath: string): Promise<{ removed: string; revisions: number } | undefined> => {
		const plan = await read(cwd, planPath);
		if (!plan) return undefined;
		const { removePlanFile } = await deferred.planFiles.get();
		return removePlanFile(plan.path);
	};

	/**
	 * The key a plan's mutations queue on: the resolved path, so `a.md` and its absolute form
	 * are one file. A path outside the store is keyed too — `read` refuses it inside the
	 * queue, with the sentence it has always given.
	 */
	const queueKey = async (cwd: string, planPath: string): Promise<string> =>
		resolvePlanArg(await dirFor(cwd), planPath);

	/**
	 * One body write: read the plan under the per-file queue, hand it to `transform`, write what comes
	 * back. The transform gets the plan as the store read it, so a caller's guard — the page's
	 * revision, a step's own words — is answered against the text the write lands on.
	 */
	const writeBody = async (
		cwd: string,
		planPath: string,
		transform: (plan: StoredPlan) => string | Promise<string>,
		missing = "No plan file there; pass a plan_path written by `plan` action `write`.",
	): Promise<StoredPlan> => {
		const { writeAtomic } = await deferred.planFiles.get();
		const resolved = await queueKey(cwd, planPath);
		return withFileMutationQueue(resolved, async () => {
			const plan = await read(cwd, planPath);
			if (!plan) throw new Error(missing);
			const content = await transform(plan);
			writeAtomic(plan.path, content);
			return {
				path: plan.path,
				relativePath: plan.relativePath,
				content,
				bytes: Buffer.byteLength(content, "utf-8"),
			};
		});
	};

	const setApproval = async (cwd: string, planPath: string, at: string): Promise<StoredPlan> => {
		const { stampApproval } = await deferred.planCompose.get();
		return writeBody(cwd, planPath, (plan) => {
			const stamped = stampApproval(plan.content, at);
			if (!stamped.ok) {
				throw new Error(`${plan.relativePath} is not a plan this build can approve: ${stamped.message}`);
			}
			return stamped.text;
		});
	};

	/** Stamp a close into the ledger: the landing that closed the plan, and the claims it left open. */
	const close = async (
		cwd: string,
		planPath: string,
		closed: LedgerClose,
		deviation?: { section: string; did: string; because: string },
	): Promise<StoredPlan> => {
		const { stampClose } = await deferred.planCompose.get();
		return writeBody(
			cwd,
			planPath,
			(plan) => {
				const stamped = stampClose(plan.content, closed, deviation);
				if (!stamped.ok) {
					throw new Error(`${plan.relativePath} is not a plan this build can close: ${stamped.message}`);
				}
				return stamped.text;
			},
			"No plan file there; the card's plan name resolved to nothing.",
		);
	};

	/** Tick the steps a list completed: the body's projection, and no digest moves. */
	const markChecks = async (cwd: string, planPath: string, checks: readonly number[]): Promise<StoredPlan> =>
		writeBody(cwd, planPath, (plan) => {
			const ticked = setCheckStatuses(plan.content, checks);
			if (ticked === undefined) throw new Error("Could not tick the plan's claims; pass the claims the file holds.");
			return ticked;
		});

	const markSteps = async (cwd: string, planPath: string, marks: readonly StepMark[]): Promise<StoredPlan> =>
		writeBody(cwd, planPath, (plan) => {
			const marked = stepMarks(plan.content, marks, plan.relativePath);
			if (!marked.ok) throw new Error(marked.message);
			return marked.text;
		});

	const saveFeedback = async (
		cwd: string,
		planPath: string,
		notes: readonly PlanNote[],
		options: { expect?: string } = {},
	): Promise<StoredPlan> =>
		writeBody(cwd, planPath, async (plan) => {
			// The anchor, taken in the same turn as the write it guards: a save names the revision
			// its page rendered, and a file that hashes to anything else is a page that would file
			// its notes under text nobody read.
			const actual = pageRevision(plan.content);
			if (options.expect !== undefined && options.expect !== actual) {
				throw new PlanMovedError();
			}
			const { withPlanNotes } = await import("./plan-note.ts");
			const content = withPlanNotes(plan.content, notes);
			// The same cap `write` keeps: a page can hold more notes than a plan may carry, and a
			// file past this limit is one `write` then refuses to refine — the plan would be stuck
			// behind its own notes. Checked here, inside the queue and before the write.
			const bytes = Buffer.byteLength(content, "utf-8");
			if (bytes > MAX_PLAN_BYTES) throw new PlanTooLargeError(bytes);
			return content;
		});

	const answerNotes = async (
		cwd: string,
		planPath: string,
		claims: readonly NoteOutcomeClaim[],
		options: { expect?: string } = {},
	): Promise<StoredPlan> =>
		writeBody(cwd, planPath, async (plan) => {
			const actual = pageRevision(plan.content);
			if (options.expect !== undefined && options.expect !== actual) throw new PlanMovedError();
			const { answerNotes: write } = await import("./plan-note.ts");
			const content = write(plan.content, claims, actual);
			const bytes = Buffer.byteLength(content, "utf-8");
			if (bytes > MAX_PLAN_BYTES) throw new PlanTooLargeError(bytes);
			return content;
		});

	/**
	 * Every plan in the directory, newest first: one `readdir`, one `stat` per entry, and one
	 * bounded read per plan. A file past {@link MAX_PLAN_BYTES} is listed `oversize` without being
	 * read — the store would never have written it — and a symlink, a dotfile or a file that
	 * vanishes mid-walk is simply not a plan.
	 */
	const index = async (cwd: string): Promise<PlanSummary[]> => {
		const base = baseOf(cwd);
		const dir = await dirFor(base);
		// The lane is the ledger reader's answer, so it loads from the runtime's one loader and not
		// with the entry: a session that never opens the store pays nothing for the parser a walk
		// uses (d00008), and no second site defers it (#1193).
		const { stateOf } = await deferred.planFile.get();
		let names: string[];
		try {
			names = readdirSync(dir);
		} catch {
			return [];
		}

		const summaries: PlanSummary[] = [];
		for (const name of names) {
			const path = join(dir, name);
			if (!isPlanFileName(path)) continue;
			let info: ReturnType<typeof statSync>;
			try {
				// lstat, not stat: a symlink is never a plan.
				info = lstatSync(path);
			} catch {
				continue;
			}
			if (!info.isFile()) continue;
			if (!isContainedPlan(dir, path)) continue;

			// Everything the walk can answer without reading the file; the read adds the rest.
			const summary: Omit<PlanSummary, "state"> = {
				path,
				relativePath: shortenPath(path),
				title: planTitle(name),
				modified: info.mtimeMs,
				bytes: info.size,
			};
			if (info.size > MAX_PLAN_BYTES) {
				// No read, so no record: the store would never have written a file this large, and the
				// cap is the whole reason it sits outside the states a reader can act on.
				summaries.push({
					...summary,
					oversize: true,
					state: "unrecorded",
					record: { line: 1, message: `this file is ${info.size} bytes; the store writes at most ${MAX_PLAN_BYTES}` },
				});
				continue;
			}
			try {
				const content = readFileSync(path, "utf-8");
				// The document's own H1, through the fence-aware parser: a `#` inside a code
				// sample is not a heading, and the row's name must be the one a reader sees.
				const heading = scanDoc(content).sections.find((section) => section.level === 1)?.title ?? "";
				const title = sanitizeLine(heading).trim();
				const steps = extractPlanSteps(content);
				const state = stateOf(content);
				summaries.push({
					...summary,
					...(title ? { title } : {}),
					steps: { done: steps.filter((step) => step.status === "completed").length, total: steps.length },
					state: state.state,
					...(state.record === undefined ? {} : { record: state.record }),
					// Both halves of the close: a count of claims the plan no longer holds is not a fact about it.
					...(state.close === undefined ? {} : { close: { ...state.close, checks: extractChecks(content).length } }),
				});
			} catch (error) {
				// An unreadable plan is still a file the user may want to see; list the row from
				// its name, and say why the store can make no promise about it.
				summaries.push({
					...summary,
					state: "unrecorded",
					record: {
						line: 1,
						message: `this file could not be read (${error instanceof Error ? error.message : String(error)})`,
					},
				});
			}
		}
		// Newest first, with the name (which carries the stamp) as the tie break, so the
		// list's own first row is the plan a reader would call newest.
		summaries.sort((a, b) => b.modified - a.modified || (a.path < b.path ? 1 : a.path > b.path ? -1 : 0));
		return summaries;
	};

	return { dirFor, write, read, remove, index, setApproval, close, saveFeedback, answerNotes, markSteps, markChecks, takeNotice };
}
