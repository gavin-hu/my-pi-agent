/**
 * The git execution seam.
 *
 * Extensions that shell out to git differ in *what* they ask git to do, but all
 * of them need the same seam: a runner that returns `{ stdout, stderr, code }`,
 * an optional timeout, and extra environment (for a temporary index). Keeping
 * the runner here means worktree, rewind, and plan share one definition.
 *
 * `RunGit` is the seam tests replace with a fake; `createExecRunner` and `createProcessRunner`
 * share one call/result core over `pi.exec` and `node:child_process`.
 */

import { execFile } from "node:child_process";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { messageOf } from "../../base/errors.ts";
import { withProcessEnv } from "../environment.ts";

export interface GitResult {
	stdout: string;
	stderr: string;
	code: number;
	killed?: boolean;
	/** Output exceeded the call's `maxBuffer`; stdout and stderr are incomplete. */
	truncated?: boolean;
}

export interface RunGitOptions {
	cwd: string;
	timeoutMs?: number;
	/**
	 * Combined stdout/stderr byte limit; exceeding it terminates git and reports `truncated`.
	 * Omitted leaves the host's default in place.
	 */
	maxBuffer?: number;
	/**
	 * The turn's abort: a call that outlives the turn is stopped with it. `pi.exec` takes it, so a
	 * caller through this seam keeps the abort the direct call had.
	 */
	signal?: AbortSignal;
	/**
	 * Extra environment for this call (used for `GIT_INDEX_FILE`). `pi.exec` has no env option, so
	 * the runner overlays `process.env` only while `pi.exec` starts its child and restores it in the
	 * same turn: the child reads the overlay at spawn, and no other task can observe it.
	 */
	env?: Record<string, string>;
}

export type RunGit = (args: string[], options: RunGitOptions) => Promise<GitResult>;

/** The environment one call adds, as `RunGitOptions`' own `env` type spells it. */
export type GitEnv = NonNullable<RunGitOptions["env"]>;

/**
 * A network call must never wait on a credential prompt: a session has no terminal to answer one, so the
 * prompt would hang until the timeout and report as a timeout rather than as "no credentials".
 */
export const NO_TERMINAL_PROMPT: GitEnv = { GIT_TERMINAL_PROMPT: "0" };

/**
 * A pathspec must stay a pathspec. A Pi tool shell sets `GIT_LITERAL_PATHSPECS`, and `check-ignore` then
 * refuses the question outright with "pathspec magic not supported by this command" — a refusal that is
 * not an answer, which is why the callers that ask it turn the variable back off.
 */
export const LITERAL_PATHSPECS: GitEnv = { GIT_LITERAL_PATHSPECS: "0" };

/** A failed git call with a model-readable message. */
export class GitError extends Error {
	constructor(
		message: string,
		readonly code: number,
	) {
		super(message);
		this.name = "GitError";
	}
}

/**
 * What a runner may be built with: a default cap for every call it makes.
 *
 * A default rather than a fixed cap, because a call's own `timeoutMs` must still win — a caller
 * that knows one command is slower says so at the call. Absent means absent: the key is left off
 * `pi.exec`'s options entirely, which is what a runner with no cap has always done.
 */
export interface ExecRunnerOptions {
	/** The timeout every call starts with, in ms. */
	readonly timeoutMs?: number;
}

/**
 * Start one `pi.exec` call with a per-call environment overlay.
 *
 * `pi.exec` has no env option, and keeping the overlay on `process.env` across the awaited call
 * would make it visible to every sibling `bash`, extension hook or rewind snapshot spawned in that
 * window. Pi's `exec` starts the child synchronously before returning its promise, and Node copies
 * the environment at spawn, so the overlay only needs to live across the call itself: set it,
 * invoke `pi.exec`, and restore it before the promise settles. No `await` sits in between, so no
 * other task can observe another call's `GIT_INDEX_FILE` or `GIT_TERMINAL_PROMPT`.
 */
function execGit(
	pi: Pick<ExtensionAPI, "exec">,
	args: string[],
	options: { cwd: string; timeout?: number; signal?: AbortSignal; maxBuffer?: number },
	env: GitEnv | undefined,
): ReturnType<ExtensionAPI["exec"]> {
	if (env === undefined) return pi.exec("git", args, options);
	return withProcessEnv(env, () => pi.exec("git", args, options));
}

/** Text from a child process's callback stream, decoded when the runtime hands back a buffer. */
function textOf(chunk: string | Buffer | undefined): string {
	if (chunk === undefined) return "";
	return typeof chunk === "string" ? chunk : chunk.toString("utf8");
}

/**
 * Run git in a child process of its own, with no Pi host involved.
 *
 * A workspace page can outlive the Pi session that opened it, so its git reads cannot go through
 * that session's `pi.exec`; this is the same seam over `node:child_process`, with the per-call
 * environment, timeout, abort signal and output cap the read-only providers already pass.
 */
/** One normalized call shared by both git backends. */
interface GitCall {
	args: string[];
	cwd: string;
	timeout?: number;
	signal?: AbortSignal;
	maxBuffer?: number;
	env?: GitEnv;
}

/** The raw answer a backend produces before the shared result normalization. */
interface RawGitResult {
	stdout: string | Buffer | undefined;
	stderr: string | Buffer | undefined;
	code: number | string | null | undefined;
	killed?: boolean;
	truncated?: boolean;
}

type GitBackend = (call: GitCall) => Promise<RawGitResult>;

function normalizeCall(args: string[], options: RunGitOptions, runner: ExecRunnerOptions): GitCall {
	const timeout = options.timeoutMs ?? runner.timeoutMs;
	return {
		args,
		cwd: options.cwd,
		...(timeout === undefined ? {} : { timeout }),
		...(options.signal === undefined ? {} : { signal: options.signal }),
		...(options.maxBuffer === undefined ? {} : { maxBuffer: options.maxBuffer }),
		...(options.env === undefined ? {} : { env: options.env }),
	};
}

function normalizeResult(raw: RawGitResult): GitResult {
	const truncated = raw.truncated === true || raw.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER";
	return {
		stdout: textOf(raw.stdout),
		stderr: textOf(raw.stderr),
		code: typeof raw.code === "number" ? raw.code : 1,
		killed: raw.killed === true,
		...(truncated ? { truncated: true } : {}),
	};
}

function runGitWith(backend: GitBackend, runner: ExecRunnerOptions): RunGit {
	return async (args, options) => {
		const call = normalizeCall(args, options, runner);
		return normalizeResult(await backend(call));
	};
}

/** Run `pi.exec` with the per-call environment overlay; the overlay lives only across the spawn. */
function execBackend(pi: Pick<ExtensionAPI, "exec">): GitBackend {
	return async (call) => {
		const options = {
			cwd: call.cwd,
			...(call.timeout === undefined ? {} : { timeout: call.timeout }),
			...(call.signal === undefined ? {} : { signal: call.signal }),
			...(call.maxBuffer === undefined ? {} : { maxBuffer: call.maxBuffer }),
		};
		const result = await execGit(pi, call.args, options, call.env);
		return {
			stdout: result.stdout,
			stderr: result.stderr,
			code: result.code,
			killed: result.killed,
			...(result.truncated === true ? { truncated: true } : {}),
		};
	};
}

/** Run `node:child_process.execFile`, with the same normalized call and result contract. */
function processBackend(): GitBackend {
	return (call) =>
		new Promise<RawGitResult>((resolve) => {
			execFile(
				"git",
				call.args,
				{
					cwd: call.cwd,
					env: call.env === undefined ? process.env : { ...process.env, ...call.env },
					windowsHide: true,
					...(call.timeout === undefined ? {} : { timeout: call.timeout }),
					...(call.signal === undefined ? {} : { signal: call.signal }),
					...(call.maxBuffer === undefined ? {} : { maxBuffer: call.maxBuffer }),
				},
				(error, stdout, stderr) => {
					const failure = error as (NodeJS.ErrnoException & { killed?: boolean }) | null;
					resolve({
						stdout,
						stderr,
						code: failure === null ? 0 : failure.code,
						killed: failure?.killed === true,
						truncated: failure?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER",
					});
				},
			);
		});
}

/**
 * Run git in a child process of its own, with no Pi host involved.
 *
 * A workspace page can outlive the Pi session that opened it, so its git reads cannot go through
 * that session's `pi.exec`; this and {@link createExecRunner} share the call normalization and
 * result contract, so timeout, abort, environment and truncation cannot drift between backends.
 */
export function createProcessRunner(runner: ExecRunnerOptions = {}): RunGit {
	return runGitWith(processBackend(), runner);
}

/** Run git through `pi.exec`, mapping `timeoutMs` to Pi's `timeout` option. */
export function createExecRunner(pi: Pick<ExtensionAPI, "exec">, runner: ExecRunnerOptions = {}): RunGit {
	return runGitWith(execBackend(pi), runner);
}

/**
 * One git call's answer: the exit, both streams as the host gave them, and the one derived fact a caller
 * branches on.
 *
 * `killed` is deliberately not carried. A call that was killed reports a non-zero exit anyway, which is
 * the answer every caller already handles, and nothing outside a landing's own type reads the flag.
 */
export interface GitAnswer {
	ok: boolean;
	stdout: string;
	stderr: string;
	code: number;
}

/**
 * Ask git once, and answer rather than throw.
 *
 * Three callers used to fold this differently — one threw, one returned a union and re-derived the fallback
 * at every call site, one caught the throw into a string — so this is the one seam they read. A runner that
 * throws is an answer too: the host's failure is `ok: false` with its message in `stderr`, which is what a
 * caller quoting "what went wrong" prints.
 */
export async function askGit(runGit: RunGit, args: string[], options: RunGitOptions): Promise<GitAnswer> {
	try {
		const result = await runGit(args, options);
		return { ok: result.code === 0, stdout: result.stdout, stderr: result.stderr, code: result.code };
	} catch (error) {
		return { ok: false, stdout: "", stderr: messageOf(error), code: 1 };
	}
}

/**
 * What went wrong, in the words a caller prints: stderr, then stdout, then the sentence the caller owns.
 *
 * The fallback is an argument rather than invented here, because it names the verb the caller ran — and
 * because the sentence a throw has always used ("git add exited with code 2" for a `git worktree add` that
 * failed past its first word) is a quirk this seam keeps until a card of its own changes it.
 */
export function gitDetail(answer: GitAnswer, fallback: string): string {
	return (answer.stderr || answer.stdout).trim() || fallback;
}

/** Everything git said, folded: stdout then stderr, trimmed — which is what a landing quotes. */
export function gitTranscript(answer: GitAnswer): string {
	return `${answer.stdout}${answer.stderr}`.trim();
}

/** Run git and throw {@link GitError} on a non-zero exit. */
export async function runGitOrThrow(runGit: RunGit, args: string[], options: RunGitOptions): Promise<string> {
	const answer = await askGit(runGit, args, options);
	if (!answer.ok) {
		throw new GitError(gitDetail(answer, `git ${args[0]} exited with code ${answer.code}`), answer.code);
	}
	return answer.stdout;
}
