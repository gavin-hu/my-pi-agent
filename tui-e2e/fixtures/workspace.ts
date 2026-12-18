/**
 * One isolated case's filesystem: a temp repository, a temp agent directory, and fixed-date git.
 *
 * The workspace lives outside any git checkout, so a fixture that says "no repository" has none:
 * `/tmp` on macOS rather than the long `/var/folders` path.
 */

import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const FIXED_DATE = "2026-01-02T03:04:05Z";

export const REPO_ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));

export const TEMPLATES = join(REPO_ROOT, "tui-e2e", "fixtures", "templates");

export interface GitResult {
	readonly stdout: string;
	readonly stderr: string;
	readonly code: number;
}

export interface WorkspaceOptions {
	/** Template directory copies into the repository before anything else. */
	template?: "plan" | "codebase" | "real-git";
	/** Extra repository-relative files written before git starts. */
	files?: Record<string, string>;
	/** Initialize a repository and commit every file already in it. */
	git?: boolean;
}

export interface Workspace {
	readonly base: string;
	readonly repo: string;
	readonly agentDir: string;
	readonly statePath: string;
	readonly specPath: string;
	/** Write one repository-relative file, creating its parent directories. */
	write(rel: string, content: string): void;
	/** Copy one template tree into the repository. */
	copyTemplate(name: "plan" | "codebase" | "real-git"): void;
	/** Write a shared `bytefly.json` document at the repository's `.pi/bytefly.json`. */
	writeConfig(sections: Record<string, unknown>): void;
	/** Write one JSON document under the agent directory. */
	writeAgentFile(rel: string, value: unknown): void;
	/** Run one git command in the repository. */
	git(args: string[], options?: { cwd?: string; env?: Record<string, string> }): Promise<GitResult>;
	/** Initialize the repository and commit every file in its tree. */
	initGit(message?: string): Promise<void>;
	close(): void;
}

function run(command: string, args: string[], cwd: string, env?: Record<string, string>): Promise<GitResult> {
	return new Promise((resolvePromise) => {
		const child = spawn(command, args, {
			cwd,
			env: {
				...process.env,
				GIT_AUTHOR_DATE: FIXED_DATE,
				GIT_COMMITTER_DATE: FIXED_DATE,
				GIT_TERMINAL_PROMPT: "0",
				...(env ?? {}),
			},
		});
		const out: Buffer[] = [];
		const err: Buffer[] = [];
		child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
		child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
		child.on("error", (error) =>
			resolvePromise({
				stdout: Buffer.concat(out).toString("utf8"),
				stderr: Buffer.concat(err).toString("utf8") || error.message,
				code: 1,
			}),
		);
		child.on("close", (code) =>
			resolvePromise({
				stdout: Buffer.concat(out).toString("utf8"),
				stderr: Buffer.concat(err).toString("utf8"),
				code: code ?? 1,
			}),
		);
	});
}

export function openWorkspace(options: WorkspaceOptions = {}): Workspace {
	// Outside any checkout, so a board fixture really has no repository around it; /tmp keeps the
	// short path macOS's os.tmpdir does not.
	const root = process.platform === "darwin" ? "/tmp" : tmpdir();
	const base = mkdtempSync(join(root, "tui-e2e-"));
	const repoPath = join(base, "repo");
	const agentDir = join(base, "agent");
	mkdirSync(repoPath, { recursive: true });
	mkdirSync(agentDir, { recursive: true });
	const repo = realpathSync.native(repoPath);

	const workspace: Workspace = {
		base,
		repo,
		agentDir,
		statePath: join(base, "state.json"),
		specPath: join(base, "spec.json"),
		write(rel, content) {
			const target = join(repo, rel);
			mkdirSync(dirname(target), { recursive: true });
			writeFileSync(target, content);
		},
		copyTemplate(name) {
			cpSync(join(TEMPLATES, name), repo, { recursive: true });
		},
		writeConfig(sections) {
			workspace.write(".pi/bytefly.json", JSON.stringify(sections, null, 2));
		},
		writeAgentFile(rel, value) {
			const target = join(agentDir, rel);
			mkdirSync(dirname(target), { recursive: true });
			writeFileSync(target, JSON.stringify(value, null, 2));
		},
		async git(args, gitOptions = {}) {
			return run("git", args, gitOptions.cwd ?? repo, gitOptions.env);
		},
		async initGit(message = "initial commit") {
			const steps: string[][] = [
				["init", "-q"],
				["symbolic-ref", "HEAD", "refs/heads/main"],
				["config", "user.email", "tui-e2e@example.test"],
				["config", "user.name", "TUI E2E"],
				["add", "--", "."],
				["commit", "-q", "-m", message],
			];
			for (const args of steps) {
				const result = await workspace.git(args);
				if (result.code !== 0) {
					throw new Error(`git ${args.join(" ")} failed (${result.code}): ${result.stderr.trim()}`);
				}
			}
		},
		close() {
			rmSync(base, { recursive: true, force: true });
		},
	};

	if (options.template !== undefined) workspace.copyTemplate(options.template);
	for (const [rel, content] of Object.entries(options.files ?? {})) workspace.write(rel, content);
	if (options.git === true) {
		void workspace.initGit();
	}
	return workspace;
}

/** A free loopback port, for the serve page tests that pin one. */
export function freePort(): Promise<number> {
	return import("node:net").then(
		(net) =>
			new Promise<number>((resolvePort, reject) => {
				const server = net.createServer();
				server.on("error", reject);
				server.listen(0, "127.0.0.1", () => {
					const address = server.address();
					if (address === null || typeof address === "string") {
						server.close(() => reject(new Error("no port assigned")));
						return;
					}
					const port = address.port;
					server.close(() => resolvePort(port));
				});
			}),
	);
}
