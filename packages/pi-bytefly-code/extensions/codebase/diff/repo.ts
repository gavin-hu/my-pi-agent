/**
 * Read-only git context for the browse pages.
 *
 * The header shows the checked-out branch (or the detached head); uncommitted
 * changes are the changes chip's concern. Queries go through the shared
 * `lib/git` seams so the read-only
 * plumbing lives in one place. State (the TTL cache) lives in the factory
 * closure, never in `lib/`.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	createExecRunner,
	currentBranch,
	hasCommits,
	insideRepository,
	repoRoot,
	revParse,
	type RepoHint,
	type RunGit,
} from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import { diffArgs, type DiffMode } from "./modes.ts";
import type { GitDiffProvider, GitStatus, GitStatusProvider } from "./provider.ts";
import { type ChangedFile, inMode, parseStatusZ } from "./status.ts";
import { createTtlMemo } from "../ttl.ts";

export type { DiffList, GitDiffProvider, GitStatus, GitStatusProvider } from "./provider.ts";

/** What both read-only git providers need: repository presence, a cache window, a timeout and a clock. */
export interface GitReaderOptions {
	/** Test seam: skip git outside a repository or when a suite says so. */
	repo?: RepoHint;
	/** How long a result is reused, in ms (default 2000). */
	ttlMs?: number;
	/** Per-call git timeout in ms (default 4000). */
	timeoutMs?: number;
	/** Wall-clock seam; defaults to the real clock. */
	now?: () => number;
}

export type GitStatusOptions = GitReaderOptions;
export type GitDiffOptions = GitReaderOptions;

/** Whether `root` is inside a repository this reader may query. */
function repoGuard(run: RunGit, root: string, options: GitReaderOptions): () => Promise<boolean> {
	return async () => {
		if (options.repo?.fromGit === false || !insideRepository(root)) return false;
		return (await repoRoot(run, root)) !== undefined;
	};
}

/** The one git runner both read-only providers use. */
function gitRunner(pi: Pick<ExtensionAPI, "exec">, options: GitReaderOptions): RunGit {
	return createExecRunner(pi, { timeoutMs: options.timeoutMs ?? 4000 });
}

/** What a cached git read uses: the default cache window and the injected clock. */
function memoOptions(options: GitReaderOptions): { ttlMs: number; now: () => number } {
	return { ttlMs: options.ttlMs ?? 2000, now: options.now ?? (() => Date.now()) };
}
/**
 * Build a provider for `root` that caches its result for `ttlMs`. It never
 * throws: a non-repository, a failed git call, or a timeout yields `undefined`,
 * and the page simply omits the chip.
 */
export function createGitStatus(
	pi: Pick<ExtensionAPI, "exec">,
	root: string,
	options: GitStatusOptions = {},
): GitStatusProvider {
	const runGit = gitRunner(pi, options);
	const present = repoGuard(runGit, root, options);

	async function read(): Promise<GitStatus | undefined> {
		if (!(await present())) return undefined;
		const branch = await currentBranch(runGit, root);
		const head = branch ? undefined : (await revParse(runGit, root, "HEAD"))?.slice(0, 7);
		if (!branch && !head) return undefined;
		return { branch, head };
	}

	// A failed git call answers `undefined`, which the memo caches for the window like a value.
	return createTtlMemo(() => read().catch(() => undefined), memoOptions(options));
}

interface RepoState {
	files: ChangedFile[];
	hasCommits: boolean;
}

const INSERTIONS = /(\d+) insertions?\(\+\)/;
const DELETIONS = /(\d+) deletions?\(-\)/;

/** A count from a diffstat summary line, or `0` when the line does not carry it. */
function summaryCount(text: string, pattern: RegExp): number {
	const match = pattern.exec(text);
	return match ? Number(match[1]) : 0;
}

/** Build a read-only diff provider for `root`, with a TTL-cached status list. */
export function createGitDiff(
	pi: Pick<ExtensionAPI, "exec">,
	root: string,
	options: GitDiffOptions = {},
): GitDiffProvider {
	const run = gitRunner(pi, options);
	const present = repoGuard(run, root, options);

	async function read(): Promise<RepoState | undefined> {
		if (!(await present())) return undefined;
		// A browse read must not refresh the user's index or leave a lock behind.
		const status = await run(["--no-optional-locks", "status", "--porcelain=v1", "-z", "--untracked-files=all"], {
			cwd: root,
		});
		if (status.code !== 0) return undefined;
		return { files: parseStatusZ(status.stdout), hasCommits: await hasCommits(run, root) };
	}

	/** The cached repository state, or `undefined` outside a repository. */
	const state = createTtlMemo(() => read().catch(() => undefined), memoOptions(options));

	/**
	 * The comparison a request is really taken in, one ladder and no second idea about a fresh
	 * repository: `head` needs a commit, then the index when anything is staged, then the working
	 * tree — the first of those that holds what the reader has. Its numbers and the page that links
	 * to them come from the value this returns.
	 */
	const effectiveMode = (mode: DiffMode, current: RepoState): DiffMode => {
		if (mode !== "head" || current.hasCommits) return mode;
		return current.files.some((file) => inMode(file, "staged")) ? "staged" : "worktree";
	};

	return {
		async list(mode) {
			const current = await state();
			if (!current) return undefined;
			const taken = effectiveMode(mode, current);
			const args = diffArgs(taken);
			const stat = await run(["diff", "--no-color", "--stat", ...args, "--"], { cwd: root });
			const output = stat.code === 0 ? stat.stdout : "";
			const trimmed = output.trimEnd();
			const summary = trimmed.slice(trimmed.lastIndexOf("\n") + 1);
			return {
				mode: taken,
				// The paths are the ones the mode *asked for* names, not the comparison's: `head` is
				// every changed path, and a marker must not vanish from an untracked file the reader
				// can still change before the first commit.
				files: current.files.filter((file) => inMode(file, mode)),
				stat: output.trim(),
				insertions: summaryCount(summary, INSERTIONS),
				deletions: summaryCount(summary, DELETIONS),
			};
		},
	};
}
