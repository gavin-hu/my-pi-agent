/**
 * One isolated case's filesystem: a temp repository, a temp agent directory, and the real-git
 * exec seam an extension reaches through `pi.exec`.
 *
 * The agent directory is bound to `PI_CODING_AGENT_DIR` for the fixture's life and restored on
 * `close()`, so no case reads or writes the developer's own store. Every git helper runs against
 * the temp repository with the test's own identity and fixed dates, and nothing here reaches the
 * network.
 */

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ExecResult, ExecSeam } from "./host.ts";

/** The fixed author and committer date every temp commit carries. */
const FIXED_DATE = "2026-01-02T03:04:05Z";

export interface WorkspaceGitOptions {
	cwd?: string;
	env?: Record<string, string>;
}

export interface TuiWorkspace {
	readonly base: string;
	readonly repo: string;
	readonly agentDir: string;
	/** The `pi.exec` seam: git in the temp repository or a requested working directory. */
	exec: ExecSeam;
	/** Run one git command, throwing on a non-zero exit. */
	git(args: string[], options?: WorkspaceGitOptions): Promise<ExecResult>;
	/** Write one repository-relative file, creating its parent directories. */
	write(rel: string, content: string): void;
	/** Remove the temp tree and restore the environment the case found. */
	close(): void;
}

export interface WorkspaceOptions {
	/** Files committed in the initial commit. Omitted, a README is committed instead. */
	files?: Record<string, string>;
	/** Skip `git init` and its initial commit, for a fixture that needs no repository. */
	git?: boolean;
}

/** Create one temp workspace; `close()` is idempotent and restores tracked environment. */
export async function openTuiWorkspace(options: WorkspaceOptions = {}): Promise<TuiWorkspace> {
	const base = mkdtempSync(join(tmpdir(), "tui-e2e-"));
	mkdirSync(join(base, "repo"), { recursive: true });
	const repo = realpathSync.native(join(base, "repo"));
	const agentDir = join(base, "agent");
	mkdirSync(agentDir, { recursive: true });
	const tracked = ["PI_CODING_AGENT_DIR", "PI_WORKTREE_ROOT", "PI_WORKTREE_MAIN"] as const;
	const previousEnv = new Map<string, string | undefined>(tracked.map((key) => [key, process.env[key]]));
	process.env.PI_CODING_AGENT_DIR = agentDir;
	// A case's temp repository is the session's whole world: an inherited worktree root from the
	// developer's own Pi session would redirect every effective-cwd read back into that checkout.
	delete process.env.PI_WORKTREE_ROOT;
	delete process.env.PI_WORKTREE_MAIN;

	const run = (command: string, args: string[], cwd: string, extraEnv?: Record<string, string>): Promise<ExecResult> =>
		new Promise((resolve) => {
			const child = spawn(command, args, {
				cwd,
				env: {
					...process.env,
					GIT_AUTHOR_DATE: FIXED_DATE,
					GIT_COMMITTER_DATE: FIXED_DATE,
					GIT_TERMINAL_PROMPT: "0",
					...(extraEnv ?? {}),
				},
			});
			const out: Buffer[] = [];
			const err: Buffer[] = [];
			child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
			child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
			child.on("error", (error) =>
				resolve({
					stdout: Buffer.concat(out).toString("utf8"),
					stderr: Buffer.concat(err).toString("utf8") || error.message,
					code: 1,
				}),
			);
			child.on("close", (code) =>
				resolve({
					stdout: Buffer.concat(out).toString("utf8"),
					stderr: Buffer.concat(err).toString("utf8"),
					code: code ?? 1,
				}),
			);
		});

	const git = (args: string[], gitOptions: WorkspaceGitOptions = {}): Promise<ExecResult> =>
		run("git", args, gitOptions.cwd ?? repo, gitOptions.env);

	const gitOrThrow = async (args: string[], gitOptions: WorkspaceGitOptions = {}): Promise<ExecResult> => {
		const result = await git(args, gitOptions);
		if (result.code !== 0) {
			throw new Error(`git ${args.join(" ")} failed (${result.code}): ${result.stderr.trim()}`);
		}
		return result;
	};

	const write = (rel: string, content: string): void => {
		const target = join(repo, rel);
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, content);
	};

	if (options.git !== false) {
		await gitOrThrow(["init", "-q"]);
		await gitOrThrow(["symbolic-ref", "HEAD", "refs/heads/main"]);
		await gitOrThrow(["config", "user.email", "tui-e2e@example.test"]);
		await gitOrThrow(["config", "user.name", "TUI E2E"]);
		const files = options.files ?? { "README.md": "# tui e2e repository\n" };
		for (const [rel, content] of Object.entries(files)) write(rel, content);
		await gitOrThrow(["add", "--", "."]);
		await gitOrThrow(["commit", "-q", "-m", "initial commit"]);
	}

	let closed = false;
	return {
		base,
		repo,
		agentDir,
		exec: async (command, args, execOptions) => {
			if (command !== "git") return { stdout: "", stderr: `${command}: not found`, code: 127 };
			return run(command, args, execOptions?.cwd ?? repo);
		},
		git: gitOrThrow,
		write,
		close: () => {
			if (closed) return;
			closed = true;
			for (const [key, value] of previousEnv) {
				if (value === undefined) delete process.env[key];
				else process.env[key] = value;
			}
			rmSync(base, { recursive: true, force: true });
		},
	};
}
