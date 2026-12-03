/**
 * The landing verb: a reviewed card's merge and proof, as fixed argv.
 *
 * `review` runs the card's own check in the tree the work was made in; this puts that tree on trunk,
 * and it runs the commands itself rather than through a shell so every argument is one this module
 * wrote. The merge's tree is the signed tree's, so the proof is that the merge carries it and that
 * the numstat says nothing else moved. The order is the safety argument — fetch, the checkout's
 * equality with the remote, the signed commit's ancestry, the merge, the proof — and anything that
 * fails after the merge undoes it with `reset --keep`, never `--hard`: the checkout this runs in is
 * shared, and a peer's edit can land between a `status` check and the undo, so the undo refuses
 * rather than eating a file that is not ours.
 *
 * It writes no file and pushes no ref: a landing leaves the merge on `main` and names the push that
 * publishes it, and the changelog a release ships is derived at release time from the cards this
 * verb landed, not written here.
 *
 * The caller supplies the seam — {@link RunGit} — and this module keeps no state, so a suite
 * drives every refusal without a repository and a second landing cannot see the first's memory.
 */

import type { Card } from "../board/card.ts";
import { messageOf } from "../core/errors.ts";
import type { RunGit } from "../git/runner.ts";
import { type Call, firstLine, short } from "./git-call.ts";
import { landScopeProblem, landSubject } from "./land-subject.ts";
import { staleVerb } from "./land-verb.ts";
import { type DeclaredSuite, declaredSuites, suiteFileOf } from "./suite-declarations.ts";

/** The branch a landing writes. Fixed: the record's landing is resolved against it too. */
export const LAND_BRANCH = "main";

/**
 * The remote a landing reads and a person pushes to.
 *
 * Fixed for the same reason the branch is, and read twice: the fetch that makes the merge's base the
 * remote's, and the sentence that names the push this verb leaves owed.
 */
export const LAND_REMOTE = "origin";

/** The hotspot whose deletion a card may owe: the line a removed suite leaves behind. */
export const SUITE_HOTSPOT = "test/suite-manifest.ts";

/** How long one git command may take before the seam gives up on it. */
export const LAND_TIMEOUT_MS = 120_000;

/** What a landing needs: the card, the tree it was signed in, and the git seam. */
export interface LandOptions {
	/** The card being landed: its title and paths write the subject, and nothing else is read. */
	card: Card;
	/** The checkout to merge in — the session's own, which must be on {@link LAND_BRANCH}. */
	cwd: string;
	/**
	 * What the spot-check recorded: the commit that was read, and the branch it was made on.
	 *
	 * Both come from the review's own evidence, so a branch that moved after the sign is caught
	 * by the ancestry check rather than merged because a caller said so.
	 */
	reviewed: { sha: string; branch: string };
	/** The git seam: `createExecRunner` in production, a fake in a suite. */
	run: RunGit;
	/**
	 * The verb's fingerprint as this process holds it, recomputed at land time.
	 *
	 * The one fact a suite cannot fake through {@link RunGit}: a case says "moved" or `undefined` the
	 * way it says "the merge conflicts", and the default is the real read of {@link VERB_SOURCES}.
	 */
	fingerprint?: () => string | undefined;
	/**
	 * The card's own record of the tree this landing was handed, or the sentence refusing it.
	 *
	 * Called once every read-only refusal above has passed and immediately before the merge, because
	 * that position is the whole of the guarantee: a process that dies after the merge must leave the
	 * reviewed commit on the card, and there is no later moment when that tree is still the tip to
	 * record. A refusal here stops the landing with nothing merged — so no undo is owed.
	 */
	record?: () => Promise<string | undefined>;
}

/** One numstat row, as the proof reports it. */
export interface LandRow {
	/** The path git names, which a rename spells `old => new`. */
	path: string;
	/** Lines the merge added. */
	added: number;
	/** Lines it removed. */
	deleted: number;
}

/** What a landing produced, or the sentence stopping it. */
export type LandAnswer =
	| {
			/** The merge commit that carried the reviewed tree. */
			merge: string;
			/** The subject it was given. */
			subject: string;
			/** Its numstat, so the caller can print what moved. */
			rows: LandRow[];
			/** The ref that is now behind the merge, as `origin main`, and the push that closes it. */
			owed: string;
	  }
	| { error: string };

/**
 * Land `options.card`, or answer why not.
 *
 * Every refusal that leaves the branch alone says so; every refusal after the merge says the merge
 * was undone, because a caller reading one must know whether the checkout is ahead of the remote it
 * did not move. A landing that succeeds leaves `main` ahead of `origin/main` by one merge and says
 * so — the push is a person's, and the next landing refuses until it happens.
 */
export async function landCard(options: LandOptions): Promise<LandAnswer> {
	const { card, cwd, reviewed, run } = options;
	// The card's own record, before any command: a scope that names a module is the record's defect
	// rather than the checkout's, and a card the door would write `merge(lib)` for is refused while
	// the branch is still untouched.
	const unnamed = landScopeProblem(card);
	if (unnamed !== undefined) return { error: unnamed };
	const remote = LAND_REMOTE;
	const branch = LAND_BRANCH;
	const call = async (args: string[]): Promise<Call> => {
		try {
			const result = await run(args, { cwd, timeoutMs: LAND_TIMEOUT_MS });
			return { ok: result.code === 0, out: `${result.stdout}${result.stderr}`.trim() };
		} catch (error) {
			// A seam that broke is a failed command, never a pass: the answer quotes it.
			return { ok: false, out: messageOf(error) };
		}
	};

	const fetched = await call(["fetch", remote]);
	if (!fetched.ok) {
		return { error: `could not fetch ${remote} (${firstLine(fetched.out)}) — \`/lead take\` and land by hand.` };
	}

	const head = await call(["rev-parse", "--abbrev-ref", "HEAD"]);
	if (!head.ok) return { error: `could not read this checkout's branch (${firstLine(head.out)}).` };
	if (head.out !== branch) {
		return {
			error: `this checkout is on \`${head.out}\`, not \`${branch}\`: a landing runs in the checkout — \`/lead take\` and land by hand.`,
		};
	}

	const status = await call(["status", "--porcelain"]);
	if (!status.ok) return { error: `could not read the working tree (${firstLine(status.out)}).` };
	if (status.out !== "") {
		return {
			error: `this checkout has uncommitted changes: a landing starts from a clean tree — commit or stash them, then \`/lead take\` and land by hand.`,
		};
	}

	const local = await call(["rev-parse", "HEAD"]);
	const remoteTip = await call(["rev-parse", `${remote}/${branch}`]);
	if (!local.ok || !remoteTip.ok) {
		return {
			error: `could not read \`${branch}\` and \`${remote}/${branch}\` (${firstLine(local.out || remoteTip.out)}).`,
		};
	}
	if (local.out !== remoteTip.out) {
		return {
			error: `\`${branch}\` is not \`${remote}/${branch}\` (${short(local.out)} vs ${short(remoteTip.out)}): reconcile it first — \`/lead take\` and land by hand.`,
		};
	}
	/** The commit the merge starts from, and the one an undo returns to. */
	const base = local.out;
	const undo = (): Promise<Call> => call(["reset", "--keep", base]);

	const branchTip = await call(["rev-parse", reviewed.branch]);
	if (!branchTip.ok) {
		return {
			error: `could not read \`${reviewed.branch}\` (${firstLine(branchTip.out)}): the branch a spot-check ran on must still exist.`,
		};
	}
	// The signed tree *is* the branch: ancestry is not enough, or a commit added after the sign
	// would land under it — the same defect as a stale spot-check, one layer out. The refusal names
	// what a holder can act on rather than merging a tree nobody read, and it names the whole door:
	// the repair drops the review and keeps the contract and the approval, then a presentation signs
	// the tip again (card #1073) — a sync after the sign is the one act that leaves no other way out.
	if (branchTip.out !== reviewed.sha) {
		return {
			error: `\`${reviewed.branch}\` is at ${short(branchTip.out)}, not ${short(reviewed.sha)}: the branch moved past the sign — review it again, and \`move\` it to \`plan\` then back to \`execute\` first: that drops the review and keeps the contract and the approval, so the presentation signs this tip.`,
		};
	}

	// The verb this process holds is the one a landing would run: the files it imported are the files
	// on disk. It is the last read-only refusal, because every check above names a remedy a holder can
	// act on, and a stale process must not mask one.
	const stale = staleVerb(options.fingerprint);
	if (stale !== undefined) return { error: stale };

	// The card's record of the tree it was handed, before the merge that can outlive this process: the
	// last read-only refusal is behind it, and everything after is git's own work, with an undo.
	const recorded = options.record === undefined ? undefined : await options.record();
	if (recorded !== undefined) return { error: recorded };

	const subject = landSubject(card);
	const merged = await call(["merge", "--no-ff", "-m", subject, branchTip.out]);
	if (!merged.ok) {
		// A conflict leaves a half-merge behind: abort it, so the branch is the one it was.
		await call(["merge", "--abort"]);
		return { error: `the merge conflicts; the branch is untouched — \`/lead take\`, then resolve it by hand.` };
	}

	const mergeSha = await call(["rev-parse", "HEAD"]);
	if (!mergeSha.ok) {
		await undo();
		return {
			error: `could not read the merge's sha (${firstLine(mergeSha.out)}): the merge was undone.`,
		};
	}
	const merge = mergeSha.out;

	// The signed tree is what the merge carries, so the landing's whole proof is that and the numstat
	// that follows: a hook, a filter, or a stray write that changed anything else is caught there.
	const carries = await call(["merge-base", "--is-ancestor", reviewed.sha, merge]);
	if (!carries.ok) {
		await undo();
		return {
			error: `the merge does not carry the signed tree ${short(reviewed.sha)}: the merge was undone.`,
		};
	}

	const numstat = await call(["diff", "--numstat", base, merge]);
	if (!numstat.ok) {
		await undo();
		return {
			error: `could not read the landing's numstat (${firstLine(numstat.out)}): the merge was undone.`,
		};
	}
	const rows = parseNumstat(numstat.out);
	// The manifest's deletion is the one a suite's removal requires, so it is judged by the suite it
	// names: gone from the merge is a removal, still there is a rewritten record.
	if (rows.some((row) => row.deleted > 0 && row.path === SUITE_HOTSPOT)) {
		const suites = await removedSuitesAbove(call, base, merge);
		if (suites.kind === "failed") {
			await undo();
			return { error: `${suites.message}: the merge was undone.` };
		}
		if (suites.alive.length > 0) {
			await undo();
			const named = suites.alive.map((suite) => `"${suite.stem}" (${suite.path})`).join(", ");
			return {
				error: `the landing removes the suite line ${named}, which the merge still carries — a suite's removal is the deletion the layout gate requires, while a line whose suite survives is a rewritten record: the merge was undone.`,
			};
		}
	}

	// The push is not this verb's: the merge is on `main`, and the person who asked for it publishes
	// it. `owed` is the ref a reply names, and the next landing's own fetch refuses until it happens.
	return {
		merge,
		subject,
		rows,
		owed: `${remote} ${branch}`,
	};
}

/** The suite a removed declaration left behind: its stem, and the file the merge still has for it. */
interface RemovedSuite {
	stem: string;
	path: string;
}

/** A declaration's identity: the group it sat in, and the stem it named. */
function declarationKey(entry: DeclaredSuite): string {
	const owner = entry.owner.kind === "extension" ? `extensions/${entry.owner.key}` : entry.owner.kind;
	return `${owner}:${entry.stem}`;
}

/**
 * The declarations a landing stopped making while the merge still carries their file.
 *
 * A removal is legitimate when the suite left the tree; it is a rewrite when the merge still has it.
 * The unit is the declaration: several groups declare `runtime`, `tools`, `format` and `presence`,
 * so a stem's absence does not say which group lost it — only the file that group's shape spells may
 * refuse. A surviving file, or a manifest this cannot read, still refuses and names what it found.
 */
async function removedSuitesAbove(
	call: (args: string[]) => Promise<Call>,
	base: string,
	merge: string,
): Promise<{ kind: "failed"; message: string } | { kind: "checked"; alive: RemovedSuite[] }> {
	const before = await call(["show", `${base}:${SUITE_HOTSPOT}`]);
	if (!before.ok) return { kind: "failed", message: `could not read the base manifest (${firstLine(before.out)})` };
	const after = await call(["show", `${merge}:${SUITE_HOTSPOT}`]);
	if (!after.ok) return { kind: "failed", message: `could not read the merge's manifest (${firstLine(after.out)})` };
	const from = declaredSuites(before.out);
	const to = declaredSuites(after.out);
	if (from === undefined || to === undefined) {
		return { kind: "failed", message: `could not read the groups ${SUITE_HOTSPOT} declares` };
	}
	const kept = new Set(to.map(declarationKey));
	const removed = from.filter((entry) => !kept.has(declarationKey(entry)));
	if (removed.length === 0) return { kind: "checked", alive: [] };
	const tree = await call(["ls-tree", "-r", "--name-only", merge]);
	if (!tree.ok) return { kind: "failed", message: `could not read the merge's files (${firstLine(tree.out)})` };
	const files = new Set(
		tree.out
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line !== ""),
	);
	const alive: RemovedSuite[] = [];
	for (const entry of removed) {
		const path = suiteFileOf(entry.owner, entry.stem);
		if (files.has(path)) alive.push({ stem: entry.stem, path });
	}
	return { kind: "checked", alive };
}

/**
 * One numstat's rows, in git's order.
 *
 * A binary file reports `-` for both counts; it is read as zero rather than a number, because the
 * count is the thing a reader acts on and "-" is how git says it cannot give one. A rename's
 * `old => new` spelling is kept whole: the path is what a hotspot check needs, and no hotspot is
 * ever renamed by hand.
 */
export function parseNumstat(text: string): LandRow[] {
	const rows: LandRow[] = [];
	for (const line of text.split("\n")) {
		if (line.trim() === "") continue;
		const [added = "", deleted = "", ...rest] = line.split("\t");
		const path = rest.join("\t").trim();
		if (path === "") continue;
		rows.push({ path, added: numstatCount(added), deleted: numstatCount(deleted) });
	}
	return rows;
}

/** `-` is git saying it cannot count; anything else is a count. */
function numstatCount(raw: string): number {
	const value = Number.parseInt(raw, 10);
	return Number.isFinite(value) ? value : 0;
}
