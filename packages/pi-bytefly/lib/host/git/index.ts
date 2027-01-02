/**
 * Shared git plumbing: the execution seam ({@link ./runner.ts}), the zero-spawn probes
 * ({@link ./probe.ts}) and the read-only queries ({@link ./read.ts}).
 *
 * This is the explicit door extensions (and the store key that resolves through it) import: the
 * names below are the shared surface, so a dead export does not leak through a star re-export and
 * a new query is added once.
 */

export {
	gitOnPath,
	hasGitPointerFile,
	insideRepository,
	probeLocalRepository,
	repositoryMarkerAt,
	type LocalRepositoryFacts,
	type LocalRepositoryProbe,
	type RepositoryMarker,
} from "./probe.ts";
export type { RepoHint } from "./read.ts";
export {
	currentBranch,
	defaultBranch,
	gitCommonDir,
	gitDir,
	hasCommits,
	headSha,
	repoRoot,
	repoStateFor,
	remoteUrl,
	rootCommit,
	revParse,
	revParseMany,
	type RepoState,
	worktrees,
	type WorktreeEntry,
} from "./read.ts";
export {
	askGit,
	createExecRunner,
	createProcessRunner,
	GitError,
	gitDetail,
	LITERAL_PATHSPECS,
	NO_TERMINAL_PROMPT,
	runGitOrThrow,
	type RunGit,
	type RunGitOptions,
} from "./runner.ts";
