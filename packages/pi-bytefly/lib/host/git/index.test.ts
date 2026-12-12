/**
 * The shared git plumbing, driven through the `RunGit` seam: the execution
 * runner (timeout and temporary-environment handling), the read-only queries,
 * and the path canonicalization `repoRoot` applies to git's own output.
 *
 * No git process is started: the runner double answers by argument, and the
 * paths that must exist are temp directories from this suite.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { scratchDir, withEnv } from "../../../../../test/helpers/env.ts";
import { makeTempTracker, recordingRunner } from "../../../../../test/helpers/git.ts";
import { canCreateSymlinks } from "../../../../../test/helpers/platform.ts";
import {
	askGit,
	createExecRunner,
	currentBranch,
	defaultBranch,
	firstParentChain,
	gitDetail,
	gitCommonDir,
	gitDir,
	GitError,
	gitTranscript,
	headSha,
	type GitResult,
	type RunGit,
	hasCommits,
	remoteUrl,
	repoRoot,
	repoRootFor,
	revParse,
	revParseMany,
	rootCommit,
	runGitOrThrow,
} from "./index.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** A temp directory, removed at teardown. */
// --- The execution runner ---------------------------------------------------

/**
 * A `pi.exec` result for a double in this suite: `truncated` is required of the host's
 * result, and `createExecRunner` does not carry it on, so it is filled in here once
 * instead of at every double.
 */
function execResult(result: { stdout: string; stderr: string; code: number; killed: boolean }) {
	return { ...result, truncated: false };
}

describe("runGitOrThrow", () => {
	test("returns stdout on a clean exit", async () => {
		const { run } = recordingRunner(new Map([["status", { stdout: "clean\n" }]]));
		expect(await runGitOrThrow(run, ["status"], { cwd: "/repo" })).toBe("clean\n");
	});

	test("throws GitError with stderr detail on failure", async () => {
		const { run } = recordingRunner(new Map([["log", { code: 128, stderr: "not a git repository\n" }]]));
		const error = await runGitOrThrow(run, ["log"], { cwd: "/repo" }).catch((caught) => caught);
		expect(error).toBeInstanceOf(GitError);
		expect(error.message).toBe("not a git repository");
		expect(error.code).toBe(128);
	});

	test("falls back to stdout, then to a generic message", async () => {
		const stdoutOnly = recordingRunner(new Map([["a", { code: 1, stdout: "boom" }]]));
		expect(await runGitOrThrow(stdoutOnly.run, ["a"], { cwd: "/r" }).catch((caught) => caught.message)).toBe("boom");

		const empty = recordingRunner(new Map([["b", { code: 7 }]]));
		expect(await runGitOrThrow(empty.run, ["b"], { cwd: "/r" }).catch((caught) => caught.message)).toBe(
			"git b exited with code 7",
		);
	});
});

describe("askGit, and the two readings of its answer", () => {
	test("answers rather than throws: a clean exit, and a failed one with both streams", async () => {
		const clean = recordingRunner(new Map([["status", { stdout: "clean\n" }]]));
		expect(await askGit(clean.run, ["status"], { cwd: "/repo" })).toEqual({
			ok: true,
			stdout: "clean\n",
			stderr: "",
			code: 0,
		});

		const failed = recordingRunner(new Map([["log", { stdout: "out", stderr: "boom", code: 7 }]]));
		expect(await askGit(failed.run, ["log"], { cwd: "/repo" })).toEqual({
			ok: false,
			stdout: "out",
			stderr: "boom",
			code: 7,
		});
	});

	test("turns a runner that threw into an answer, which is what a caller prints", async () => {
		// The shape a landing's `callAt` caught by hand: a seam that broke is a failed call, never an
		// exception, so no caller needs a `try` of its own.
		const broken: RunGit = async () => {
			throw new Error("timed out");
		};
		expect(await askGit(broken, ["push"], { cwd: "/repo" })).toEqual({
			ok: false,
			stdout: "",
			stderr: "timed out",
			code: 1,
		});
	});

	test("gitDetail prefers stderr, then stdout, then the sentence the caller owns", () => {
		const answer = { ok: false, stdout: " out ", stderr: " err ", code: 2 };
		expect(gitDetail(answer, "git worktree add exited with code 2")).toBe("err");
		expect(gitDetail({ ...answer, stderr: "" }, "git worktree add exited with code 2")).toBe("out");
		expect(gitDetail({ ...answer, stderr: "", stdout: "" }, "git worktree add exited with code 2")).toBe(
			"git worktree add exited with code 2",
		);
	});

	test("gitTranscript is stdout then stderr, folded, which is what a landing quotes", () => {
		expect(gitTranscript({ ok: false, stdout: " first\n", stderr: "second \n", code: 1 })).toBe("first\nsecond");
		expect(gitTranscript({ ok: true, stdout: "\n", stderr: "", code: 0 })).toBe("");
	});
});

describe("createExecRunner", () => {
	test("maps the git call to pi.exec and forwards the result", async () => {
		const calls: Array<{ command: string; args: string[]; options: unknown }> = [];
		const pi = {
			exec: async (command: string, args: string[], options: unknown) => {
				calls.push({ command, args, options });
				return execResult({ stdout: "out", stderr: "err", code: 3, killed: true });
			},
		};
		const result = await createExecRunner(pi)(["diff", "--stat"], { cwd: "/repo", timeoutMs: 500 });

		expect(calls).toEqual([{ command: "git", args: ["diff", "--stat"], options: { cwd: "/repo", timeout: 500 } }]);
		expect(result).toEqual({ stdout: "out", stderr: "err", code: 3, killed: true });
	});

	test("omits the timeout option when none is given", async () => {
		let seen: unknown;
		const pi = {
			exec: async (_command: string, _args: string[], options: unknown) => {
				seen = options;
				return execResult({ stdout: "", stderr: "", code: 0, killed: false });
			},
		};
		await createExecRunner(pi)(["status"], { cwd: "/repo" });
		expect(seen).toEqual({ cwd: "/repo" });
	});

	test("applies env for the call and restores it afterwards", async () => {
		const key = "PI_GIT_TEST_INDEX";
		await withEnv({ [key]: undefined }, async () => {
			let seen: string | undefined;
			const pi = {
				exec: async () => {
					seen = process.env[key];
					return execResult({ stdout: "", stderr: "", code: 0, killed: false });
				},
			};
			await createExecRunner(pi)(["write-tree"], { cwd: "/repo", env: { [key]: "/tmp/index" } });
			expect(seen).toBe("/tmp/index");
			expect(process.env[key]).toBeUndefined();
		});
	});

	test("restores env when the call throws", async () => {
		const key = "PI_GIT_TEST_INDEX";
		await withEnv({ [key]: "before" }, async () => {
			const pi = {
				exec: async () => {
					throw new Error("boom");
				},
			};
			await createExecRunner(pi)(["write-tree"], { cwd: "/repo", env: { [key]: "/tmp/index" } }).catch(() => undefined);
			expect(process.env[key]).toBe("before");
		});
	});
});

describe("repoRootFor", () => {
	test("caps each git call with the timeout it is given", async () => {
		const seen: unknown[] = [];
		const pi = {
			exec: async (_command: string, _args: string[], options: unknown) => {
				seen.push(options);
				return execResult({ stdout: "/repo\n", stderr: "", code: 0, killed: false });
			},
		};
		expect(await repoRootFor(pi, "/repo", 5000)).toBe("/repo");
		expect(seen).toEqual([{ cwd: "/repo", timeout: 5000 }]);
	});

	test("never throws: a failed or stuck git call is no repository", async () => {
		const failing = {
			exec: async () => {
				throw new Error("timed out");
			},
		};
		expect(await repoRootFor(failing, "/repo")).toBeUndefined();

		const absent = {
			exec: async () => execResult({ stdout: "", stderr: "", code: 128, killed: false }),
		};
		expect(await repoRootFor(absent, "/repo", 100)).toBeUndefined();
	});
});

// --- The read helpers -------------------------------------------------------

describe("repoRoot", () => {
	test("returns the repository root, trimmed", async () => {
		const base = scratchDir(temps, "pi-git-root-");
		const { run } = recordingRunner(
			() =>
				({
					stdout: `${base}\n`,
				}) as Partial<GitResult>,
		);
		expect(await repoRoot(run, base)).toBe(realpathSync.native(base));
	});

	test("is undefined for a non-repository or a blank answer", async () => {
		const missing = recordingRunner(new Map([["rev-parse --show-toplevel", { code: 128 }]]));
		expect(await repoRoot(missing.run, "/repo")).toBeUndefined();

		const blank = recordingRunner(new Map([["rev-parse --show-toplevel", { stdout: "\n" }]]));
		expect(await repoRoot(blank.run, "/repo")).toBeUndefined();
	});

	test("falls back to git's own string when the path cannot be resolved", async () => {
		const gone = join(scratchDir(temps, "pi-git-root-"), "gone");
		const { run } = recordingRunner(() => ({ stdout: gone }) as Partial<GitResult>);
		expect(await repoRoot(run, "/repo")).toBe(gone);
	});

	// Windows requires Developer Mode/admin to create symlinks; skip rather than
	// fail when the privilege is unavailable.
	const symlinkTest = (canCreateSymlinks() ? test : test.skip) as typeof test;

	symlinkTest("canonicalizes a path that reaches the repository through a symlink", async () => {
		const base = scratchDir(temps, "pi-git-link-");
		const target = join(base, "repo");
		mkdirSync(target);
		const link = join(base, "link");
		symlinkSync(target, link);

		const { run } = recordingRunner(() => ({ stdout: link }) as Partial<GitResult>);
		expect(await repoRoot(run, link)).toBe(realpathSync.native(target));
	});
});

describe("gitDir and gitCommonDir", () => {
	test("gitDir returns the git directory or undefined", async () => {
		const found = recordingRunner(new Map([["rev-parse --absolute-git-dir", { stdout: "/repo/.git\n" }]]));
		expect(await gitDir(found.run, "/repo")).toBe("/repo/.git");

		const missing = recordingRunner(new Map([["rev-parse --absolute-git-dir", { code: 1 }]]));
		expect(await gitDir(missing.run, "/repo")).toBeUndefined();
	});

	test("gitCommonDir follows the shared directory or reports absence", async () => {
		const key = "rev-parse --path-format=absolute --git-common-dir";
		const found = recordingRunner(new Map([[key, { stdout: "/repo/.git\n" }]]));
		expect(await gitCommonDir(found.run, "/repo/.git/worktrees/one")).toBe("/repo/.git");

		const missing = recordingRunner(new Map([[key, { code: 128 }]]));
		expect(await gitCommonDir(missing.run, "/repo")).toBeUndefined();
	});
});

describe("remoteUrl and rootCommit", () => {
	test("the remote comes back in git's own spelling, and absence is undefined", async () => {
		const found = recordingRunner(
			new Map([["config --get remote.origin.url", { stdout: "git@github.com:me/x.git\n" }]]),
		);
		expect(await remoteUrl(found.run, "/repo")).toBe("git@github.com:me/x.git");

		// A repository with no remote exits 1 and prints nothing: absence, not a failure.
		const none = recordingRunner(new Map([["config --get remote.origin.url", { code: 1 }]]));
		expect(await remoteUrl(none.run, "/repo")).toBeUndefined();

		const blank = recordingRunner(new Map([["config --get remote.origin.url", { stdout: "\n" }]]));
		expect(await remoteUrl(blank.run, "/repo")).toBeUndefined();
	});

	test("the root commit is the first root, and an unborn history is undefined", async () => {
		const found = recordingRunner(new Map([["rev-list --max-parents=0 HEAD", { stdout: "abc123def456\n" }]]));
		expect(await rootCommit(found.run, "/repo")).toBe("abc123def456");

		// Two independent beginnings: one line of a stable order, not a claim to be the only root.
		const several = recordingRunner(new Map([["rev-list --max-parents=0 HEAD", { stdout: "abc\ndef\n" }]]));
		expect(await rootCommit(several.run, "/repo")).toBe("abc");

		// No commits: git exits 128 and prints nothing.
		const unborn = recordingRunner(new Map([["rev-list --max-parents=0 HEAD", { code: 128 }]]));
		expect(await rootCommit(unborn.run, "/repo")).toBeUndefined();
	});
});

describe("revParse", () => {
	test("resolves an id or reports absence", async () => {
		const found = recordingRunner((args) => (args.at(-1) === "HEAD" ? { stdout: "abc123\n" } : {}));
		expect(await revParse(found.run, "/repo", "HEAD")).toBe("abc123");

		const missing = recordingRunner(new Map([["rev-parse --verify --quiet HEAD", { code: 1 }]]));
		expect(await revParse(missing.run, "/repo", "HEAD")).toBeUndefined();
	});
});

describe("revParseMany", () => {
	test("resolves every revision in one call, in order", async () => {
		const { run, calls } = recordingRunner(new Map([["rev-parse HEAD HEAD^{tree}", { stdout: "abc123\ndef456\n" }]]));
		expect(await revParseMany(run, "/repo", ["HEAD", "HEAD^{tree}"])).toEqual(["abc123", "def456"]);
		expect(calls.map((call) => call.args)).toEqual([["rev-parse", "HEAD", "HEAD^{tree}"]]);
	});

	test("answers nothing rather than a short list", async () => {
		const failed = recordingRunner(new Map([["rev-parse HEAD nope", { code: 128 }]]));
		expect(await revParseMany(failed.run, "/repo", ["HEAD", "nope"])).toEqual([]);

		const short = recordingRunner(new Map([["rev-parse HEAD HEAD^{tree}", { stdout: "abc123\n" }]]));
		expect(await revParseMany(short.run, "/repo", ["HEAD", "HEAD^{tree}"])).toEqual([]);
	});

	test("asks git nothing when there is nothing to resolve", async () => {
		const { run, calls } = recordingRunner(new Map());
		expect(await revParseMany(run, "/repo", [])).toEqual([]);
		expect(calls).toEqual([]);
	});
});

describe("headSha", () => {
	test("is the commit HEAD is on, trimmed, and absence is not a failure", async () => {
		const found = recordingRunner(new Map([["rev-parse HEAD", { stdout: " abc123 \n" }]]));
		expect(await headSha(found.run, "/repo")).toBe("abc123");

		// Outside a repository or on an unborn branch: git exits non-zero, and the read is absent.
		const failed = recordingRunner(new Map([["rev-parse HEAD", { code: 128, stderr: "unknown revision\n" }]]));
		expect(await headSha(failed.run, "/repo")).toBeUndefined();

		// A zero exit with nothing on stdout is still no answer, the way `revParse` treats it.
		const blank = recordingRunner(new Map([["rev-parse HEAD", { stdout: "\n" }]]));
		expect(await headSha(blank.run, "/repo")).toBeUndefined();
	});
});

describe("hasCommits", () => {
	test("follows whether HEAD resolves", async () => {
		const withCommit = recordingRunner(new Map([["rev-parse --verify --quiet HEAD", { stdout: "abc\n" }]]));
		expect(await hasCommits(withCommit.run, "/repo")).toBe(true);

		const empty = recordingRunner(new Map([["rev-parse --verify --quiet HEAD", { code: 128 }]]));
		expect(await hasCommits(empty.run, "/repo")).toBe(false);
	});
});

describe("currentBranch", () => {
	test("returns the branch, and hides a detached HEAD", async () => {
		const attached = recordingRunner(new Map([["rev-parse --abbrev-ref HEAD", { stdout: "main\n" }]]));
		expect(await currentBranch(attached.run, "/repo")).toBe("main");

		const detached = recordingRunner(new Map([["rev-parse --abbrev-ref HEAD", { stdout: "HEAD\n" }]]));
		expect(await currentBranch(detached.run, "/repo")).toBeUndefined();
	});

	test("is undefined when the query fails", async () => {
		const failed = recordingRunner(new Map([["rev-parse --abbrev-ref HEAD", { code: 128 }]]));
		expect(await currentBranch(failed.run, "/repo")).toBeUndefined();
	});
});

describe("defaultBranch", () => {
	test("takes the name origin/HEAD points at", async () => {
		const remote = recordingRunner(
			new Map([["symbolic-ref --quiet --short refs/remotes/origin/HEAD", { stdout: "origin/trunk\n" }]]),
		);
		expect(await defaultBranch(remote.run, "/repo")).toBe("trunk");
	});

	test("falls back to the local main, then master, when no remote names a default", async () => {
		const main = recordingRunner(
			new Map([
				["symbolic-ref --quiet --short refs/remotes/origin/HEAD", { code: 128 }],
				["rev-parse --verify --quiet refs/heads/main", { stdout: "abc\n" }],
			]),
		);
		expect(await defaultBranch(main.run, "/repo", { fallback: true })).toBe("main");

		const master = recordingRunner(
			new Map([
				["symbolic-ref --quiet --short refs/remotes/origin/HEAD", { code: 128 }],
				["rev-parse --verify --quiet refs/heads/main", { code: 128 }],
				["rev-parse --verify --quiet refs/heads/master", { stdout: "abc\n" }],
			]),
		);
		expect(await defaultBranch(master.run, "/repo", { fallback: true })).toBe("master");
	});

	test("is undefined without a remote or the fallback, so a caller that needs one asks", async () => {
		const none = recordingRunner(
			new Map([
				["symbolic-ref --quiet --short refs/remotes/origin/HEAD", { code: 128 }],
				["rev-parse --verify --quiet refs/heads/main", { stdout: "abc\n" }],
			]),
		);
		expect(await defaultBranch(none.run, "/repo")).toBeUndefined();
	});
});

/**
 * The chain's own line format: `sha seconds parents` then a NUL, then the subject (#440).
 *
 * The parser had no case of its own before the subject arrived: it was only ever exercised through a
 * real repository, which cannot show that a subject containing spaces is not read as more parents.
 */
describe("firstParentChain", () => {
	test("reads the subject apart from the parents, spaces and all", async () => {
		const { run, calls } = recordingRunner(() => ({
			stdout:
				[
					`${"a".repeat(40)} 1700000000 ${"b".repeat(40)}\u0000chore(repo): the base`,
					`${"c".repeat(40)} 1700003600 ${"d".repeat(40)} ${"e".repeat(40)}\u0000merge(work): 左栏搜索的出口（#12）`,
				].join("\n") + "\n",
		}));
		const chain = await firstParentChain(run, "/repo", "main");

		expect(chain).toHaveLength(2);
		expect(chain[1]).toEqual({
			sha: "c".repeat(40),
			at: 1_700_003_600_000,
			parents: ["d".repeat(40), "e".repeat(40)],
			subject: "merge(work): 左栏搜索的出口（#12）",
		});
		// Oldest first, and one call: the walk, the moment and the subject come from the same log.
		expect(calls).toHaveLength(1);
		expect(calls[0]?.args.join(" ")).toContain("--format=%H %ct %P%x00%s");
	});
});
