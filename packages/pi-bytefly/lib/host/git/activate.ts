/**
 * Repository activation: initialize a non-repo checkout on `main` with a private `.pi/` exclude,
 * and ensure an unborn repository has a baseline commit. Both run only git's own commands and write
 * only `.git/info/exclude`; neither stages or commits existing user files.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { insideRepository } from "./probe.ts";
import type { RunGit } from "./runner.ts";

/** The outcome of an activation attempt; an error names the git failure in one line. */
type ActivationAnswer = { ok: true; root: string; committed: boolean; ignored: boolean } | { ok: false; error: string };

function firstLine(...parts: Array<string | undefined>): string {
	for (const part of parts) {
		const line = (part ?? "").trim().split("\n")[0]?.trim();
		if (line !== undefined && line !== "") return line;
	}
	return "git failed";
}

async function rootOf(run: RunGit, cwd: string): Promise<string> {
	const answer = await run(["rev-parse", "--show-toplevel"], { cwd }).catch(() => undefined);
	const root = answer?.code === 0 ? answer.stdout.trim() : "";
	return root === "" ? cwd : root;
}

/** Keep `.pi/` out of `git status` through `.git/info/exclude`, without touching `.gitignore`. */
export async function excludePiDir(run: RunGit, cwd: string): Promise<boolean> {
	const asked = await run(["rev-parse", "--git-path", "info/exclude"], { cwd }).catch(() => undefined);
	const raw = asked?.code === 0 ? asked.stdout.trim() : "";
	const path = raw === "" ? join(cwd, ".git", "info", "exclude") : isAbsolute(raw) ? raw : resolve(cwd, raw);
	try {
		mkdirSync(dirname(path), { recursive: true });
		const current = existsSync(path) ? readFileSync(path, "utf8") : "";
		const lines = current.split(/\r?\n/);
		if (lines.some((line) => line.trim() === ".pi/")) return true;
		const prefix = current === "" || current.endsWith("\n") ? current : `${current}\n`;
		writeFileSync(path, `${prefix}.pi/\n`);
		return true;
	} catch {
		return false;
	}
}

/** Whether the repository already has a commit. */
async function hasAnyCommit(run: RunGit, cwd: string): Promise<boolean> {
	const answer = await run(["rev-parse", "--verify", "--quiet", "HEAD"], { cwd }).catch(() => undefined);
	return answer?.code === 0;
}

/** Make an empty baseline commit when HEAD names no commit yet; never stages untracked files. */
export async function ensureBaselineCommit(run: RunGit, cwd: string): Promise<ActivationAnswer> {
	const root = await rootOf(run, cwd);
	const ignored = await excludePiDir(run, cwd);
	if (await hasAnyCommit(run, cwd)) return { ok: true, root, committed: false, ignored };
	// `--only` with no paths makes the commit from the empty tree, leaving any user-staged files
	// staged rather than sweeping them into the baseline commit.
	const created = await run(["commit", "--allow-empty", "--only", "-m", "chore: initialize repository"], {
		cwd,
	}).catch(() => undefined);
	if (created === undefined || created.code !== 0) {
		return { ok: false, error: `could not create the baseline commit: ${firstLine(created?.stderr, created?.stdout)}` };
	}
	return { ok: true, root, committed: true, ignored };
}

/** Initialize a repository on `main`, ignore `.pi/` privately, and make its baseline commit. */
export async function initializeRepository(run: RunGit, cwd: string): Promise<ActivationAnswer> {
	if (insideRepository(cwd)) {
		return { ok: false, error: "already inside a git repository; nothing was initialized or changed" };
	}
	const init = await run(["init"], { cwd }).catch(() => undefined);
	if (init === undefined || init.code !== 0) {
		return { ok: false, error: `git init failed: ${firstLine(init?.stderr, init?.stdout)}` };
	}
	const branch = await run(["symbolic-ref", "HEAD", "refs/heads/main"], { cwd }).catch(() => undefined);
	if (branch === undefined || branch.code !== 0) {
		return { ok: false, error: `could not set branch main: ${firstLine(branch?.stderr, branch?.stdout)}` };
	}
	return ensureBaselineCommit(run, cwd);
}
