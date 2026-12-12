/**
 * Shared git test helpers.
 *
 * `execP` is a promise wrapper around `execFile` that resolves with the exit
 * code instead of rejecting, so tests can run real git commands. It rejects only
 * when a call stops settling at all, which the watchdog turns into a named
 * failure. `makeRepo` builds a temp repository with one commit; `cleanup`
 * removes the temp dirs.
 *
 * Extracted from the worktree suite so the rewind suite can share it.
 */

import { execFile } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GitResult, RunGit } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import { SPAWN_WATCHDOG_MS } from "./budget.ts";
import { CONTENTION_HINT } from "./wait-site.ts";

export interface ExecResult {
	stdout: string;
	stderr: string;
	code: number;
	killed: boolean;
}

/**
 * Applied to every git command the helpers and tests run: a fixed committer
 * identity, so no repo-local `git config` is needed (including the direct
 * `execP("git", ["commit", …])` sites), and `core.autocrlf=false`, so a global
 * `core.autocrlf=true` cannot rewrite LF blobs to CRLF on checkout and break
 * byte-exact assertions. A per-call `env` still overrides these.
 */
const BASE_GIT_ENV: Record<string, string> = {
	GIT_AUTHOR_NAME: "Test",
	GIT_AUTHOR_EMAIL: "test@example.com",
	GIT_COMMITTER_NAME: "Test",
	GIT_COMMITTER_EMAIL: "test@example.com",
	GIT_CONFIG_COUNT: "1",
	GIT_CONFIG_KEY_0: "core.autocrlf",
	GIT_CONFIG_VALUE_0: "false",
};

/** Promise wrapper around execFile that resolves with the exit code instead of rejecting. */
export function execP(
	command: string,
	args: string[],
	options?: { cwd?: string; timeout?: number; env?: Record<string, string | undefined> },
): Promise<ExecResult> {
	return new Promise((resolve, reject) => {
		let settled = false;
		let watchdog: ReturnType<typeof setTimeout> | undefined;
		const child = execFile(
			command,
			args,
			{
				cwd: options?.cwd,
				timeout: options?.timeout,
				maxBuffer: 16 * 1024 * 1024,
				env: { ...process.env, ...BASE_GIT_ENV, ...(options?.env ?? {}) },
			},
			(error, stdout, stderr) => {
				if (settled) return;
				settled = true;
				if (watchdog !== undefined) clearTimeout(watchdog);
				const code = error
					? typeof (error as { code?: unknown }).code === "number"
						? (error as { code: number }).code
						: 1
					: 0;
				resolve({ stdout: stdout ?? "", stderr: stderr ?? "", code, killed: Boolean(child.killed) });
			},
		);
		// Backstop for a lost subprocess exit notification: bun's `test --parallel`
		// workers can drop the one-shot exit watch (oven-sh/bun#41024, #39709), which
		// leaves the callback above unreached forever. Settle from here instead, so the
		// failure names the command and says whether the child had already exited,
		// rather than burning the whole case's budget. The deadline is the case's own
		// budget less its reporting margin (`./budget.ts`), so it always speaks first.
		watchdog = setTimeout(() => {
			if (settled) return;
			settled = true;
			const exited = child.exitCode !== null || child.signalCode !== null;
			child.kill("SIGKILL");
			reject(
				new Error(
					`${command} ${args.join(" ")} did not settle within ${SPAWN_WATCHDOG_MS}ms ` +
						`(childExited=${exited}${exited ? ", the exit notification was lost" : ""}) — ${CONTENTION_HINT}`,
				),
			);
		}, SPAWN_WATCHDOG_MS);
	});
}

async function git(args: string[], cwd: string): Promise<ExecResult> {
	return execP("git", args, { cwd });
}

/** The production `RunGit` seam, over the suite's own git process. */
export const runGit: RunGit = (args, options) => execP("git", args, { cwd: options.cwd, env: options.env });

/**
 * One git call a case's setup cannot afford to lose: the failed command throws with git's words.
 *
 * A setup step that silently did nothing is a case that lies, so the assertion that follows would
 * report the wrong cause — the one shape every suite that builds history keeps re-declaring.
 */
export async function gitOk(args: string[], cwd: string): Promise<string> {
	const result = await git(args, cwd);
	if (result.code !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
	return result.stdout.trim();
}

/** Create a temp git repo with one commit. */
export async function makeRepo(prefix = "pi-test-"): Promise<string> {
	const dir = mkdtempSync(join(tmpdir(), prefix));
	await git(["init", "-q", "-b", "main"], dir);
	writeFileSync(join(dir, "README.md"), "hello\n");
	await git(["add", "."], dir);
	await git(["commit", "-qm", "init"], dir);
	// The identity and `core.autocrlf=false` come from {@link BASE_GIT_ENV}.
	// Return the long-form path so assertions and command strings match git's
	// expanded output on Windows (os.tmpdir() may use 8.3 short names).
	return realpathSync.native(dir);
}

/** Create a temp repo with an origin remote, pushed main, and origin/HEAD set. */
export async function makeRepoWithRemote(prefix = "pi-test-remote-"): Promise<{ repo: string; remote: string }> {
	const repo = await makeRepo(prefix);
	const remote = realpathSync.native(mkdtempSync(join(tmpdir(), "pi-test-bare-")));
	await git(["init", "--bare", "-q"], remote);
	await git(["remote", "add", "origin", remote], repo);
	await git(["push", "-q", "-u", "origin", "HEAD:main"], repo);
	await git(["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"], repo);
	return { repo, remote };
}

/** Remove temp directories, ignoring missing ones. */
export function cleanup(...dirs: Array<string | undefined>): void {
	for (const dir of dirs) {
		// Windows holds handles briefly after git exits, so retry EBUSY/EPERM
		// removals instead of failing teardown.
		if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
	}
}

/**
 * Track temp dirs so a suite can clean them in one teardown instead of
 * `try/finally` around every test. Value-only: each call returns an
 * independent tracker owned by one test file.
 */
export interface TempTracker {
	/** Register a temp dir for cleanup and return it unchanged. */
	track<T extends string | undefined>(dir: T): T;
	/** Remove every tracked dir. Call once from `afterAll`. */
	flush(): void;
}

/** Build a suite-scoped temp-dir tracker. */
export function makeTempTracker(): TempTracker {
	const dirs: string[] = [];
	return {
		track: (dir) => {
			if (dir) dirs.push(dir);
			return dir;
		},
		flush: () => cleanup(...dirs.splice(0)),
	};
}

/**
 * A `RunGit` that answers from a map or a function, and records every call.
 *
 * The read helpers start no process, so a suite names the argv it expects and reads back what
 * was asked; two suites need the same double, which is why it lives here rather than in one of
 * them.
 */
export function recordingRunner(responses: Map<string, Partial<GitResult>> | ((args: string[]) => Partial<GitResult>)) {
	const calls: Array<{ args: string[]; options: { cwd: string; timeoutMs?: number; env?: Record<string, string> } }> =
		[];
	const run: RunGit = async (args, options) => {
		calls.push({ args, options });
		const partial = typeof responses === "function" ? responses(args) : (responses.get(args.join(" ")) ?? {});
		return { stdout: "", stderr: "", code: 0, ...partial };
	};
	return { run, calls };
}
