/**
 * Worktree entry (and creation): bind the session to a worktree and rebind its
 * effective root.
 */

import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { createExecRunner, gitOnPath, revParse } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import { isInside } from "@gavin-hu/pi-bytefly/lib/base/path.ts";
import { linkedWorktreeCheckout } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { realPathOfNearest } from "@gavin-hu/pi-bytefly/lib/host/real-path.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { loadConfig, type WorktreeConfig } from "./config.ts";
import { WorktreeCancelledError } from "./errors.ts";
import {
	branchExists,
	claimLock,
	commitsAhead,
	currentBranch,
	fetchPrRef,
	hasCommits,
	isIgnored,
	liveLockSentence,
	mergeBase,
	parsePrReference,
	type PrReference,
	repoRoot,
	resetHard,
	resolveBaseRef,
	statusEntries,
	worktreeAdd,
	worktreeExists,
	worktreePath,
} from "./git.ts";
import { upsertRecord, registryFileFor } from "./registry.ts";
import {
	applyWorktreeEnv,
	clearConfigCache,
	getActive,
	isGitignoreOffered,
	lockSelfFor,
	markGitignoreOffered,
	publishWorktree,
	setActive,
	setBaseCwd,
	setStatus,
} from "./runtime.ts";
import { persistState, type WorktreeState } from "./state.ts";
import { stateSummary, worktreeLabel } from "./status.ts";

function generateName(): string {
	const adjectives = ["bright", "quiet", "swift", "calm", "bold", "lucky", "clever", "gentle"];
	const animals = ["fox", "otter", "heron", "lynx", "robin", "marten", "badger", "kite"];
	const pick = <T>(items: T[]): T => items[Math.floor(Math.random() * items.length)];
	return `${pick(adjectives)}-${pick(animals)}-${Math.floor(Math.random() * 900 + 100)}`;
}

/** Offer once per session to ignore the managed worktree directory. */
async function maybeIgnoreWorktreeDir(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	root: string,
	config: WorktreeConfig,
): Promise<void> {
	if (isGitignoreOffered()) return;
	if (!ctx.hasUI) return;
	markGitignoreOffered();

	const entry = `${config.dir.replace(/\/+$/, "")}/`;
	// Only a definite "not ignored" offers: `undefined` is git declining to answer, and asking the
	// user to append a line on a guess is what made this repeat every session (#822).
	if ((await isIgnored(pi, root, entry)) !== false) return;

	const gitignorePath = join(root, ".gitignore");
	let content = "";
	try {
		content = existsSync(gitignorePath) ? readFileSync(gitignorePath, "utf-8") : "";
	} catch {
		return;
	}

	const confirmed = await ctx.ui.confirm(
		"Add the worktree directory to .gitignore?",
		`${entry} is not ignored, so worktrees show up as untracked files in the main checkout.`,
	);
	if (!confirmed) return;
	try {
		appendFileSync(gitignorePath, `${content.length > 0 && !content.endsWith("\n") ? "\n" : ""}${entry}\n`);
		ctx.ui.notify(`Added ${entry} to .gitignore`, "info");
	} catch {
		// A read-only .gitignore should not fail the enter.
	}
}

export interface EnterOptions {
	name?: string;
	path?: string;
}

/** Host seams for tests: whether git can run, instead of reading process PATH. */
export interface EnterDeps {
	readonly gitAvailable?: () => boolean;
}

async function resolveCommit(pi: ExtensionAPI, dir: string, ref: string): Promise<string | undefined> {
	return revParse(createExecRunner(pi), dir, ref);
}

/** Create or enter a worktree and rebind the session's effective root. */
export async function enterWorktree(
	pi: ExtensionAPI,
	ctx: ExtensionContext,
	options: EnterOptions,
	deps: EnterDeps = {},
): Promise<{ state: WorktreeState; summary: string }> {
	const current = getActive();
	if (current?.borrowed) {
		throw new Error("This session inherited a worktree from its parent process; only the parent can change it.");
	}
	if (current) {
		throw new Error(
			`Already working in a worktree (${worktreeLabel(current)}). Run /worktree exit, or call \`worktree\` action \`exit\`, before entering another.`,
		);
	}
	if (!(deps.gitAvailable ?? gitOnPath)()) {
		throw new Error("git is not installed or not on PATH — install git, then restart Pi before `worktree enter`.");
	}

	const top = await repoRoot(pi, ctx.cwd);
	if (!top) throw new Error(`Not a git repository: ${ctx.cwd}`);
	// A session started inside a linked worktree has that tree as its cwd; entering from there
	// must still root the repository at the main checkout, or the new worktree nests under the old.
	const main = linkedWorktreeCheckout(top);
	const root = main === undefined ? top : realPathOfNearest(main);
	if (!(await hasCommits(pi, root))) {
		if (!ctx.hasUI) {
			throw new Error("This repository has no commits yet; a worktree needs a commit to branch from.");
		}
		const ok = await ctx.ui.confirm(
			"Create a baseline commit?",
			"This repository has no commits yet. Create an empty baseline commit so a worktree can branch from it?",
		);
		if (!ok) throw new Error("This repository has no commits yet; a worktree needs a commit to branch from.");
		const { ensureBaselineCommit } = await import("@gavin-hu/pi-bytefly/lib/host/git/activate.ts");
		const { createExecRunner } = await import("@gavin-hu/pi-bytefly/lib/host/git/runner.ts");
		const answer = await ensureBaselineCommit(createExecRunner(pi), root);
		if (!answer.ok) throw new Error(answer.error);
	}

	clearConfigCache();
	const config = loadConfig(root);
	let name = options.name?.trim() || undefined;
	const pathArg = options.path?.trim() || undefined;
	if (name && pathArg) throw new Error('"name" and "path" are mutually exclusive.');

	// A pull/merge request reference can arrive as `#1234` or a host URL.
	const prRef: PrReference | undefined = name ? parsePrReference(name) : undefined;

	let target: string;
	let branch: string | undefined;
	let createdByUs = true;

	if (pathArg) {
		target = realPathOfNearest(resolve(ctx.cwd, pathArg));
		if (target === realPathOfNearest(root)) {
			throw new Error("The main checkout is not a worktree; enter a separate worktree path.");
		}
		const managedRoot = realPathOfNearest(resolve(root, config.dir));
		if (!isInside(managedRoot, target)) {
			if (!ctx.hasUI) throw new Error(`Refusing to enter ${target} outside ${managedRoot} without confirmation.`);
			const ok = await ctx.ui.confirm(
				"Enter worktree outside the managed directory?",
				`${target}\n\nThis moves the session's working directory and write access there.`,
			);
			if (!ok) throw new WorktreeCancelledError("Worktree entry cancelled.");
		}
		if (!(await worktreeExists(pi, target))) {
			throw new Error(`No git worktree found at ${target}.`);
		}
		branch = await currentBranch(pi, target);
		createdByUs = false;
	} else {
		if (prRef) name = `pr-${prRef.number}`;
		if (!name) name = generateName();
		target = worktreePath(root, config, name);
		// `name` becomes both a directory and a branch, so an absolute name or one
		// with `..` can otherwise place the worktree outside the managed root.
		const managedRoot = realPathOfNearest(resolve(root, config.dir));
		if (!isInside(managedRoot, target)) {
			throw new Error(
				`Refusing to create a worktree outside ${managedRoot}: ${target}. ` +
					`Use a name relative to the managed directory.`,
			);
		}
		branch = `${config.branchPrefix}${name}`;
	}

	let baseRef = "HEAD";
	let baseRefMode: "fresh" | "head" = "head";
	let baseCommit: string | undefined;
	const existed = await worktreeExists(pi, target);
	// A lock is another session's claim on this checkout, and the reuse rules below can move it
	// with `reset --hard`: claim it before deciding anything, on the one rule a restore also uses.
	// A lock whose owner is gone is taken over, as `prune` does, and so is this process's own lock
	// under an id a `/new` replaced — the reason carries the pair, so the pid is not the question.
	const self = lockSelfFor(ctx);
	const claim = existed
		? await claimLock(pi, root, target, self, { whenUnlocked: createdByUs ? "claim" : "leave" })
		: undefined;
	if (claim?.status === "refused") {
		throw new Error(
			`Refusing to enter: ${liveLockSentence(target, claim.held)} ` +
				`Enter it after that session exits, or use a different name.`,
		);
	}

	if (!existed) {
		if (prRef) {
			const fetched = await fetchPrRef(pi, root, prRef, config.fetchTimeoutMs);
			if (!fetched.ok) throw new Error(fetched.error);
			baseRef = "FETCH_HEAD";
			baseRefMode = "fresh";
		} else {
			const base = await resolveBaseRef(pi, root, config);
			baseRef = base.ref;
			baseRefMode = base.mode;
		}
		const targetBranch = branch ?? `${config.branchPrefix}${basename(target)}`;
		// A branch kept by an earlier exit already exists; attach it instead of
		// failing on `-b`, and treat its tip as the base for exit checks.
		const createBranch = !(await branchExists(pi, root, targetBranch));
		if (!createBranch) {
			baseRef = targetBranch;
			baseRefMode = "head";
		}
		const created = await worktreeAdd(pi, root, target, targetBranch, baseRef, createBranch);
		if (!created.ok) {
			throw new Error(`Failed to create worktree at ${target}:\n${created.error}`);
		}
		baseCommit = await resolveCommit(pi, target, baseRef);
	} else {
		branch = branch ?? (await currentBranch(pi, target));
		// Reuse rules: a clean worktree still on its generated branch, with no
		// commits of its own, is reset to the fresh base; otherwise it reopens
		// at its old tip.
		if (config.baseRef === "fresh" && name && branch === `${config.branchPrefix}${name}`) {
			const base = await resolveBaseRef(pi, root, config);
			baseRef = base.ref;
			baseRefMode = base.mode;
			const status = await statusEntries(pi, target);
			// A status git refused is not a clean tree: the reset below would discard whatever the
			// refusal hid, so only a count that came back empty is proof there is nothing there.
			const clean = status !== undefined && status.length === 0;
			const ahead = await commitsAhead(pi, target, base.ref);
			if (clean && ahead === 0) {
				await resetHard(pi, target, base.ref);
				baseCommit = await resolveCommit(pi, target, base.ref);
			} else {
				baseCommit = await mergeBase(pi, target, base.ref);
			}
		} else {
			// A pre-existing or non-reset worktree keeps its own history. Record
			// where it forked from the main checkout so exit can see its commits;
			// using the worktree's own HEAD here would make every commit look
			// pre-existing and let exit force-delete the branch.
			const mainHead = await resolveCommit(pi, root, "HEAD");
			baseCommit = mainHead ? await mergeBase(pi, target, mainHead) : undefined;
		}
	}

	let copiedIncludes: string[] = [];
	if (!existed) {
		const { copyIncludes, includePatterns } = await import("./include.ts");
		copiedIncludes = await copyIncludes(pi, root, target, includePatterns(root, config.include), config.dir);
		await maybeIgnoreWorktreeDir(pi, ctx, root, config);
	}

	const state: WorktreeState = {
		active: true,
		name: name ?? basename(target),
		path: target,
		branch,
		repoRoot: root,
		baseRef,
		baseRefMode,
		baseCommit,
		createdByUs,
	};
	// A tree that did not exist had nothing to claim before `worktree.add`, so its claim is written
	// now; one that existed was claimed, or deliberately left, above. The state records the reason
	// only when the lock is really there.
	const claimed = claim ?? (await claimLock(pi, root, target, self, { whenUnlocked: createdByUs ? "claim" : "leave" }));
	if (claimed.status === "held") state.lockReason = claimed.reason;
	setActive(state);
	setBaseCwd(ctx.cwd);
	persistState((customType, data) => pi.appendEntry(customType, data), state);
	// Best-effort provenance for management (list/prune/switch); never blocks enter.
	try {
		upsertRecord(await registryFileFor(pi, ctx.cwd), {
			path: target,
			name: state.name,
			branch,
			repoRoot: root,
			base: { ref: baseRef, commit: baseCommit, mode: baseRefMode },
			createdAt: Date.now(),
			lastUsedAt: Date.now(),
			pr: prRef ? { number: prRef.number, host: prRef.host } : undefined,
			createdByUs,
		});
	} catch {
		// The registry is a cache; entering must still succeed.
	}
	applyWorktreeEnv(state);
	publishWorktree(pi, state);
	setStatus(ctx, `${GLYPHS.worktree} ${worktreeLabel(state)}`);
	const summary =
		`Entered worktree.\n${stateSummary(state)}\n\n` +
		`Relative paths now resolve inside the worktree. When finished, call \`worktree\` action \`exit\`.` +
		(claimed.replaced === undefined
			? ""
			: `\n\nTook back this process's own earlier lock: session ${claimed.replaced.slice(0, 8)} wrote it, and no session runs that id now.`) +
		(claimed.status === "unheld" && (createdByUs || claimed.held !== undefined)
			? "\n\nThis worktree could not be locked; a peer's prune may remove it while this session works here."
			: "") +
		(copiedIncludes.length > 0 ? `\n\nCopied ${copiedIncludes.length} gitignored file(s).` : "");
	return { state, summary };
}
