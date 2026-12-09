/**
 * Git plumbing for the worktree extension.
 *
 * Everything goes through `pi.exec`, so commands run with the same shell
 * configuration (and abort/timeout handling) as the rest of Pi.
 */

import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	createExecRunner,
	currentBranch as sharedCurrentBranch,
	defaultBranch as sharedDefaultBranch,
	gitCommonDir,
	hasCommits as sharedHasCommits,
	repoRootFor,
	revParse,
	type RunGitOptions,
	type WorktreeEntry,
	worktrees,
} from "../../lib/host/git/index.ts";
import { isInside } from "../../lib/base/path.ts";
import { realPathOfNearest } from "../../lib/host/real-path.ts";
import { isPidAlive } from "../../lib/host/spawn.ts";
import type { WorktreeConfig } from "./config.ts";

/** What a caller may add to one call: a deadline, and the environment seam. */
export type GitCallOptions = Omit<RunGitOptions, "cwd">;

async function git(pi: ExtensionAPI, args: string[], cwd: string, options: GitCallOptions = {}) {
	return createExecRunner(pi)(args, { cwd, ...options });
}

type GitOutcome = { ok: true; stdout: string } | { ok: false; code: number; error: string };

/** Run git and classify the outcome, deriving `error` from stderr/stdout. */
async function gitOutcome(pi: ExtensionAPI, args: string[], cwd: string): Promise<GitOutcome> {
	const result = await git(pi, args, cwd);
	if (result.code === 0) return { ok: true, stdout: result.stdout };
	return { ok: false, code: result.code, error: (result.stderr || result.stdout).trim() };
}

/**
 * A network fetch: terminal prompting is disabled through the runner's env seam,
 * so a credentials prompt fails fast instead of hanging until its timeout.
 */
const NO_TERMINAL_PROMPT: GitCallOptions = { env: { GIT_TERMINAL_PROMPT: "0" } };

/** Absolute path of the repository root containing `cwd`, or undefined when not a git repo. */
export async function repoRoot(pi: ExtensionAPI, cwd: string): Promise<string | undefined> {
	const root = await repoRootFor(pi, cwd);
	return root ? realPathOfNearest(root) : undefined;
}

/** Whether the repository has at least one commit (a worktree needs a commit to branch from). */
export async function hasCommits(pi: ExtensionAPI, repoRoot: string): Promise<boolean> {
	return sharedHasCommits(createExecRunner(pi), repoRoot);
}

/** The branch currently checked out in a worktree. */
export async function currentBranch(pi: ExtensionAPI, dir: string): Promise<string | undefined> {
	return sharedCurrentBranch(createExecRunner(pi), dir);
}

/**
 * Resolve the base ref to branch a new worktree from.
 *
 * "fresh": prefer the remote default branch (origin/HEAD). Refresh it when the
 * repository was not fetched recently, but never block on input; fall back to
 * whatever is cached, then to local HEAD.
 * "head": use local HEAD of the repository.
 */
export async function resolveBaseRef(
	pi: ExtensionAPI,
	repoRoot: string,
	config: WorktreeConfig,
): Promise<{ ref: string; mode: "fresh" | "head" }> {
	if (config.baseRef === "head") return { ref: "HEAD", mode: "head" };

	const branch = await sharedDefaultBranch(createExecRunner(pi), repoRoot);
	if (branch) {
		if (config.fetchRemote && (await fetchStale(pi, repoRoot))) {
			// Never block on credentials: treat an error or timeout as "keep using the cache".
			await git(pi, ["fetch", "--no-tags", "origin", branch], repoRoot, {
				...NO_TERMINAL_PROMPT,
				timeoutMs: config.fetchTimeoutMs,
			});
		}
		const remoteRef = `origin/${branch}`;
		if (await refExists(pi, repoRoot, remoteRef)) return { ref: remoteRef, mode: "fresh" };
	}
	return { ref: "HEAD", mode: "head" };
}

const FETCH_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Whether the repository has not been fetched in the last 24 hours. */
export async function fetchStale(pi: ExtensionAPI, repoRoot: string, maxAgeMs = FETCH_MAX_AGE_MS): Promise<boolean> {
	const common = await gitCommonDir(createExecRunner(pi), repoRoot);
	if (common === undefined) return true;
	const fetchHead = resolve(common, "FETCH_HEAD");
	try {
		return Date.now() - statSync(fetchHead).mtimeMs > maxAgeMs;
	} catch {
		return true;
	}
}

/** Hard-reset a worktree to a ref (used when reopening a clean, unused worktree). */
export async function resetHard(pi: ExtensionAPI, dir: string, ref: string): Promise<void> {
	await git(pi, ["reset", "--hard", ref], dir);
}

export interface PrReference {
	number: number;
	host: "github" | "gitlab" | "other";
}

/** Parse `#1234`, a GitHub pull request URL, or a GitLab merge request URL. */
export function parsePrReference(input: string): PrReference | undefined {
	const hash = input.match(/^#(\d+)$/);
	if (hash) return { number: Number.parseInt(hash[1], 10), host: "other" };
	try {
		const url = new URL(input);
		const pull = url.pathname.match(/\/pull\/(\d+)/);
		if (pull) return { number: Number.parseInt(pull[1], 10), host: url.hostname === "github.com" ? "github" : "other" };
		const merge = url.pathname.match(/\/merge_requests\/(\d+)/);
		if (merge)
			return { number: Number.parseInt(merge[1], 10), host: url.hostname === "gitlab.com" ? "gitlab" : "other" };
	} catch {
		// Not a URL.
	}
	return undefined;
}

/** Fetch a pull/merge request's head commit from origin. Never waits for credentials. */
export async function fetchPrRef(
	pi: ExtensionAPI,
	repoRoot: string,
	pr: PrReference,
	timeoutMs: number,
): Promise<{ ok: true } | { ok: false; error: string }> {
	const specs =
		pr.host === "gitlab"
			? [`merge-requests/${pr.number}/head`]
			: [`pull/${pr.number}/head`, `merge-requests/${pr.number}/head`];
	for (const spec of specs) {
		const result = await git(pi, ["fetch", "--no-tags", "origin", spec], repoRoot, {
			...NO_TERMINAL_PROMPT,
			timeoutMs,
		});
		if (result.code === 0) return { ok: true };
	}
	return { ok: false, error: `Failed to fetch PR/MR #${pr.number}` };
}

/** Path of a managed worktree directory from its name. */
export function worktreePath(repoRoot: string, config: WorktreeConfig, name: string): string {
	return realPathOfNearest(resolve(repoRoot, config.dir, name));
}

/** The `git worktree list` entry for the checkout rooted at `dir`, when `dir` is one. */
async function worktreeEntry(pi: ExtensionAPI, dir: string): Promise<WorktreeEntry | undefined> {
	const want = realPathOfNearest(dir);
	return (await worktrees(createExecRunner(pi), dir)).find((candidate) => realPathOfNearest(candidate.path) === want);
}

export async function worktreeExists(pi: ExtensionAPI, dir: string): Promise<boolean> {
	return (await worktreeEntry(pi, dir)) !== undefined;
}

/**
 * The lock on the worktree at `dir`: its reason, `""` when git recorded none, and
 * undefined when it is not locked. Enter reads this before it touches a checkout, so a
 * live session's lock is a claim the second session respects.
 */
export async function worktreeLock(pi: ExtensionAPI, dir: string): Promise<string | undefined> {
	return (await worktreeEntry(pi, dir))?.locked;
}

/**
 * `rev-list --count` over one or more ranges, e.g. `main..HEAD`; undefined when git
 * cannot answer.
 *
 * Every count below is this command with a different range, and a caller that reads a
 * count as "no work here" must not have a failed read look like zero work: a zero is an
 * answer git gave, and a refusal is not. Several ranges in one call count the commits
 * reachable from any of their tips, so two refs that may hold work are asked once.
 */
async function revListCount(pi: ExtensionAPI, dir: string, ranges: string[]): Promise<number | undefined> {
	const result = await git(pi, ["rev-list", "--count", ...ranges], dir);
	if (result.code !== 0) return undefined;
	const count = Number.parseInt(result.stdout.trim(), 10);
	return Number.isFinite(count) ? count : undefined;
}

/**
 * Count of commits on `branch` that `base` does not contain.
 *
 * Takes the branch by name rather than reading `HEAD`, because a handoff is read
 * after the worktree may already be gone while its branch refs outlive it.
 */
export async function commitsAheadOf(
	pi: ExtensionAPI,
	dir: string,
	branch: string,
	base: string,
): Promise<number | undefined> {
	return revListCount(pi, dir, [`${base}..${branch}`]);
}

/** Whether `ref` resolves here: a branch, a remote-tracking ref, or a tag. */
export async function refExists(pi: ExtensionAPI, dir: string, ref: string): Promise<boolean> {
	return (await revParse(createExecRunner(pi), dir, ref)) !== undefined;
}

/** Whether a local branch exists. */
export async function branchExists(pi: ExtensionAPI, repoRoot: string, branch: string): Promise<boolean> {
	const result = await git(pi, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`], repoRoot);
	return result.code === 0;
}

/**
 * Create a worktree. With `createBranch` (default) it adds a new branch from
 * `base`; otherwise it attaches an existing branch and `base` is ignored.
 * Returns an error message on failure.
 */
export async function worktreeAdd(
	pi: ExtensionAPI,
	repoRoot: string,
	dir: string,
	branch: string,
	base: string,
	createBranch = true,
): Promise<{ ok: true } | { ok: false; error: string }> {
	const args = createBranch ? ["worktree", "add", "-b", branch, dir, base] : ["worktree", "add", dir, branch];
	const outcome = await gitOutcome(pi, args, repoRoot);
	if (outcome.ok) return { ok: true };
	return { ok: false, error: outcome.error || `git worktree add exited with code ${outcome.code}` };
}

export async function worktreeRemove(
	pi: ExtensionAPI,
	repoRoot: string,
	dir: string,
	force: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
	const args = ["worktree", "remove"];
	if (force) args.push("--force");
	args.push(dir);
	const outcome = await gitOutcome(pi, args, repoRoot);
	if (outcome.ok) return { ok: true };
	return { ok: false, error: outcome.error || "git worktree remove failed" };
}

export async function deleteBranch(
	pi: ExtensionAPI,
	repoRoot: string,
	branch: string,
	force: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
	const outcome = await gitOutcome(pi, ["branch", force ? "-D" : "-d", branch], repoRoot);
	if (outcome.ok) return { ok: true };
	return { ok: false, error: outcome.error || `Could not delete branch ${branch}` };
}

/**
 * Ask `check-ignore` with literal pathspecs off. Git refuses the question outright — exit 128,
 * "pathspec magic not supported by this command" — when `GIT_LITERAL_PATHSPECS` is set, as it is
 * in a Pi tool shell, and a refusal is not an answer.
 */
const LITERAL_PATHS_OFF: GitCallOptions = { env: { GIT_LITERAL_PATHSPECS: "0" } };

/**
 * Whether git ignores `path` in `dir`. Asks git rather than matching ignore
 * text, so a directory covered by a wider rule also counts as ignored.
 *
 * `undefined` is git declining to answer, which the caller must not read as "not ignored":
 * offering on a guess is how the managed directory came to be appended again every session.
 */
export async function isIgnored(pi: ExtensionAPI, dir: string, path: string): Promise<boolean | undefined> {
	const result = await git(pi, ["check-ignore", "-q", "--", path], dir, LITERAL_PATHS_OFF);
	if (result.code === 0) return true;
	if (result.code === 1) return false;
	return undefined;
}

/**
 * Porcelain status lines for a working tree: empty when clean, and `undefined` when git refused to
 * answer. A refusal is not an empty answer — a caller that resets or removes on "clean" must not be
 * told a tree is clean because `git status` could not run (a held index, a permission, a submodule).
 */
export async function statusEntries(pi: ExtensionAPI, dir: string): Promise<string[] | undefined> {
	const result = await git(pi, ["status", "--porcelain"], dir);
	if (result.code !== 0) return undefined;
	return result.stdout.split("\n").filter((line) => line.trim().length > 0);
}

/** Count of commits reachable from HEAD but not from `base`; undefined when git cannot count them. */
export async function commitsAhead(pi: ExtensionAPI, dir: string, base: string): Promise<number | undefined> {
	return revListCount(pi, dir, [`${base}..HEAD`]);
}

/** Count of commits reachable from `base` but not from HEAD; undefined when git cannot count them. */
export async function commitsBehind(pi: ExtensionAPI, dir: string, base: string): Promise<number | undefined> {
	return revListCount(pi, dir, [`HEAD..${base}`]);
}

/** Whether `branch` is fully contained in `ref` (already merged). */
export async function isBranchMerged(pi: ExtensionAPI, dir: string, branch: string, ref: string): Promise<boolean> {
	const result = await git(pi, ["merge-base", "--is-ancestor", branch, ref], dir);
	return result.code === 0;
}

/** Merge base of `ref` and HEAD, used as the fork point of a reopened worktree. */
export async function mergeBase(pi: ExtensionAPI, dir: string, ref: string): Promise<string | undefined> {
	const result = await git(pi, ["merge-base", ref, "HEAD"], dir);
	return result.code === 0 ? result.stdout.trim() || undefined : undefined;
}

/** Why a checkout is unusable, as `checkCheckout` reports it. */
export type CheckoutRefusal = { ok: false; reason: "gone" | "unsafe" | "unverified"; detail: string };

/** The verdict on a recorded worktree: usable, or the refusal that says why not. */
export type CheckoutCheck = { ok: true } | CheckoutRefusal;

/**
 * Verify a directory is a usable, separate checkout before restoring it.
 * Mirrors Claude Code's refusal checks.
 */
export async function checkCheckout(pi: ExtensionAPI, dir: string, mainRoot: string): Promise<CheckoutCheck> {
	if (!existsSync(dir) || !statSync(dir).isDirectory()) {
		return { ok: false, reason: "gone", detail: `Worktree directory ${dir} no longer exists.` };
	}
	const top = await repoRoot(pi, dir);
	if (!top) {
		return { ok: false, reason: "unsafe", detail: `${dir} is not a git worktree.` };
	}
	if (realPathOfNearest(top) === realPathOfNearest(mainRoot)) {
		return {
			ok: false,
			reason: "unsafe",
			detail: `${dir} resolves its working tree to the main checkout ${mainRoot}.`,
		};
	}
	const commonDir = await gitCommonDir(createExecRunner(pi), dir);
	if (commonDir === undefined) {
		return { ok: false, reason: "unverified", detail: `Could not read git metadata for ${dir}.` };
	}
	return { ok: true };
}

/**
 * Inspect submodules recursively for uncommitted work. `known: false` means git
 * could not inspect them, so cleanup should not assume the worktree is clean.
 */
export async function submoduleChanges(pi: ExtensionAPI, dir: string): Promise<{ known: boolean; count: number }> {
	const list = await git(pi, ["submodule", "status", "--recursive"], dir);
	if (list.code !== 0) return { known: false, count: 0 };
	const modules = list.stdout.split("\n").filter((line) => line.trim().length > 0);
	if (modules.length === 0) return { known: true, count: 0 };

	const foreach = await git(pi, ["submodule", "foreach", "--recursive", "--quiet", "git status --porcelain"], dir);
	if (foreach.code !== 0) return { known: false, count: 0 };

	const count = foreach.stdout
		.split("\n")
		.filter((line) => line.trim().length > 0 && !line.startsWith("Entering ")).length;
	return { known: true, count };
}

export interface WorkInspection {
	/** Porcelain entries, or undefined when git refused to answer — which is not the same as clean. */
	dirty: string[] | undefined;
	/**
	 * Commits the checkout or `branch` holds that `base` does not, counted together so a
	 * detached HEAD cannot hide the branch's work or the other way around. Undefined when
	 * `base` was not recorded or git could not count them.
	 */
	ahead: number | undefined;
	sub: { known: boolean; count: number };
	/** Any uncommitted change, counted commit ahead of `base`, or submodule change. */
	hasWork: boolean;
	/** Something could not be inspected (status, submodules, or the commit count), so "clean" is unverified. */
	unverifiable: boolean;
}

/**
 * Inspect a worktree for work relative to `base`: commits `branch` or the checkout hold
 * that it does not, plus uncommitted and submodule changes.
 */
export async function inspectWork(
	pi: ExtensionAPI,
	dir: string,
	base?: string,
	branch?: string,
): Promise<WorkInspection> {
	const dirty = await statusEntries(pi, dir);
	const refs = [...new Set([branch ?? "HEAD", "HEAD"])];
	const ahead = base
		? await revListCount(
				pi,
				dir,
				refs.map((ref) => `${base}..${ref}`),
			)
		: undefined;
	const sub = await submoduleChanges(pi, dir);
	return {
		dirty,
		ahead,
		sub,
		unverifiable: dirty === undefined || !sub.known || (base !== undefined && ahead === undefined),
		hasWork: (dirty?.length ?? 0) > 0 || (ahead ?? 0) > 0 || sub.count > 0,
	};
}

export interface ManagedWorktree {
	/**
	 * Canonical path, resolved through symlinks by `listManagedWorktrees`. Every
	 * caller takes that as given: re-resolving it here would repeat a sync ancestor
	 * walk the listing already paid for, once per worktree per status read.
	 */
	path: string;
	branch?: string;
	head?: string;
	/** Lock reason when locked, empty string when locked without one. */
	locked?: string;
}

/** List managed worktrees under the configured directory. */
export async function listManagedWorktrees(
	pi: ExtensionAPI,
	repoRoot: string,
	config: WorktreeConfig,
	options: GitCallOptions = {},
): Promise<ManagedWorktree[]> {
	const managedRoot = realPathOfNearest(resolve(repoRoot, config.dir));
	const run = createExecRunner(pi);
	// One call carries the caller's deadline: `worktrees` runs `worktree list` once and nothing else.
	const list =
		options.timeoutMs === undefined ? run : (args: string[], call: RunGitOptions) => run(args, { ...call, ...options });
	const resolved = (await worktrees(list, repoRoot)).map(({ path, head, branch, locked }) => ({
		path: realPathOfNearest(path),
		head,
		branch,
		locked,
	}));
	return resolved.filter((entry) => isInside(managedRoot, entry.path));
}

/** Lock a worktree so a concurrent sweep does not remove it. */
export async function lockWorktree(
	pi: ExtensionAPI,
	repoRoot: string,
	dir: string,
	reason: string,
	options: GitCallOptions = {},
): Promise<boolean> {
	const result = await git(pi, ["worktree", "lock", "--reason", reason, dir], repoRoot, options);
	return result.code === 0;
}

/** Release a lock we hold. Failure is ignored (it may already be unlocked). */
export async function unlockWorktree(
	pi: ExtensionAPI,
	repoRoot: string,
	dir: string,
	options: GitCallOptions = {},
): Promise<void> {
	await git(pi, ["worktree", "unlock", dir], repoRoot, options);
}

/** A process and the session id it is running as: the pair a `pi:<pid>:<session>` reason carries. */
export interface LockSelf {
	pid: number;
	sessionId: string;
}

/** Owning pid from a `pi:<pid>:<session>` lock reason, when present. */
export function lockOwnerPid(reason: string): number | undefined {
	const match = reason.match(/^pi:(\d+):/);
	return match ? Number.parseInt(match[1], 10) : undefined;
}

/** The session id a `pi:<pid>:<session>` lock reason carries, when it carries one. */
export function lockOwnerSession(reason: string): string | undefined {
	return /^pi:\d+:(.+)$/.exec(reason)?.[1];
}

/**
 * The session id a lock was written for, when its pid is this process's and the id is not the one it
 * runs now: a `/new` re-mints the id and leaves every lock the process held naming the replaced one.
 *
 * `undefined` covers the other three cases — another process's pid, this process's current id, and a
 * reason with no id at all — because none of them is a lock this process may re-issue.
 */
export function replacedSessionOf(reason: string, self: LockSelf): string | undefined {
	if (lockOwnerPid(reason) !== self.pid) return undefined;
	const held = lockOwnerSession(reason);
	return held !== undefined && held !== self.sessionId ? held : undefined;
}

/**
 * Whether a lock may be taken over, in the three answers `enter` and `prune` both act on.
 *
 * A pid that is gone is stale. A pid that is this process's, carrying a session id it no longer
 * runs, is stale too — a `/new` replaces the id, and the process would otherwise be locked out of
 * its own tree by a reason only it could rewrite. Anything else is live and refuses: another pid, a
 * reason with no pid in it, or this process's own current lock.
 *
 * `self` is what tells the second answer from the third, so the two callers that decide pass
 * `lockSelfFor(ctx)`; the registry's display passes none and keeps the pid-only answer, which is a
 * lag it names rather than a licence. One pid is one process, so `pid === self.pid` can only ever be
 * this process — a dead owner whose pid a later process inherited is not `self` and still refuses,
 * which costs one hand `git worktree unlock` and never takes a working tree from a peer.
 */
export function isStaleLock(reason: string, self?: LockSelf): boolean {
	const pid = lockOwnerPid(reason);
	if (pid === undefined) return false;
	if (!isPidAlive(pid)) return true;
	return self !== undefined && replacedSessionOf(reason, self) !== undefined;
}

/** The reason a session writes on the worktrees it holds: `pi:<pid>:<session>`. */
export function sessionLockReason(self: LockSelf): string {
	return `pi:${self.pid}:${self.sessionId}`;
}

/** What one claim found, and what it did about it. */
export interface LockClaim {
	/** `held` this session's reason is on the tree, `refused` a live session holds it, `unheld` nothing was written. */
	status: "held" | "refused" | "unheld";
	/** The reason this session wrote, when one was written. */
	reason?: string;
	/** The reason found on the tree before the claim. */
	held?: string;
	/** The session id of this process's own earlier lock, when the claim took it back. */
	replaced?: string;
}

/** The one sentence a live lock gets, whichever verb asked: `enter` refuses on it, a restore clears on it. */
export function liveLockSentence(path: string, reason: string | undefined): string {
	return `${path} is locked by a live session (${reason || "no reason recorded"}), which may be working there.`;
}

/**
 * Claim a worktree for the session running now: read the lock, refuse a live one, take over a stale
 * one, write this session's reason.
 *
 * `whenUnlocked` is the whole difference between the callers. `enter` claims a tree it created or one
 * it took over, and leaves alone an unlocked checkout it was only pointed at by path; a restore and
 * the start's reconcile claim the tree the session was already standing in, so a peer's prune cannot
 * sweep it away. `held` is the reason a caller already read from a listing, so a start does not pay a
 * second git call for a fact it holds.
 */
export async function claimLock(
	pi: ExtensionAPI,
	root: string,
	path: string,
	self: LockSelf,
	options: { whenUnlocked?: "claim" | "leave"; git?: GitCallOptions; held?: string } = {},
): Promise<LockClaim> {
	const reason = sessionLockReason(self);
	const held = options.held ?? (await worktreeLock(pi, path));
	// A tree this session already holds needs no write: a second `worktree lock` over our own reason
	// would only rewrite the line that names us.
	if (held === reason) return { status: "held", reason, held };
	let replaced: string | undefined;
	if (held !== undefined) {
		if (!isStaleLock(held, self)) return { status: "refused", held };
		replaced = replacedSessionOf(held, self);
		await unlockWorktree(pi, root, path, options.git);
	} else if (options.whenUnlocked === "leave") {
		return { status: "unheld" };
	}
	const written = await lockWorktree(pi, root, path, reason, options.git);
	return written ? { status: "held", reason, held, replaced } : { status: "unheld", held, replaced };
}
