/**
 * The process seam shared by the extensions that run a shell command.
 *
 * `job` and `watch` both start a command in its own process group, stream or
 * discard its output, and kill the whole tree — a signal to the POSIX group, or
 * `taskkill /T` on Windows. Only the policy on top differs (durable jobs, a
 * tailed watcher), so the seam lives here.
 *
 * IO is split from the decision: {@link spawnOptions} and {@link killPlan} are
 * pure and testable on every platform, while {@link defaultSpawn} and
 * {@link defaultKillTree} execute them. The liveness pair — {@link isPidAlive}
 * and {@link startTokenOf} — is here too, because asking whether a process is
 * still the one a record named is the same question as killing it: `job` guards
 * a reattached pid with it, and so does the session roster. Value-only, like
 * every `lib/` module: no module state, and each caller keeps its own children.
 */

import { execFileSync, spawn as nodeSpawn } from "node:child_process";
import type { Readable } from "node:stream";

/**
 * The writable end of a child's stdin pipe.
 *
 * Only the operations a caller needs, so tests can hand the runtime a recording
 * double instead of a real socket.
 */
export interface StdinSink {
	write(chunk: string): boolean;
	end(): void;
	destroy?(): void;
	on(event: "error" | "close", listener: (error?: Error) => void): unknown;
}

/** The subset of a spawned child the extensions use. */
export interface SpawnedProcess {
	pid?: number;
	stdout: Readable | null;
	stderr: Readable | null;
	/** Present only when the child was spawned with `stdin: true`. */
	stdin?: StdinSink | null;
	on(event: "close", listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
	on(event: "error", listener: (error: Error) => void): unknown;
	kill(signal?: NodeJS.Signals): boolean;
	/** Detach from the parent's event loop, so a child cannot hold Pi open. */
	unref?(): void;
}

export interface SpawnOptions {
	cwd: string;
	env?: NodeJS.ProcessEnv;
	/** Run the command through a shell (the default); off for a binary handed its own argv. */
	shell?: boolean;
	/** Give the child a stdin pipe instead of a closed stdin (no immediate EOF). */
	stdin?: boolean;
	/** The command writes its own output to a log; keep no parent pipe. */
	detachOutput?: boolean;
	/**
	 * A descriptor the child inherits as both stdout and stderr, in place of a parent pipe.
	 *
	 * The caller opens it, so the same file keeps receiving output after this process is gone
	 * and a reader can still trim it by descriptor rather than by a second name. It wins over
	 * `detachOutput`, which says only that there is no parent pipe to keep.
	 */
	logFd?: number;
}

export type SpawnFn = (command: string, options: SpawnOptions) => SpawnedProcess;

/** Send `signal` to a pid's process tree, escalating to SIGKILL when `force`. */
export type KillTreeFn = (pid: number, signal: NodeJS.Signals, force?: boolean) => void;

/** The `stdio` triple a spawn needs: stdin, stdout, stderr. Output may be an inherited descriptor. */
export type SpawnStdio = ["pipe" | "ignore", "pipe" | "ignore" | number, "pipe" | "ignore" | number];

/** The `child_process.spawn` options this seam produces. */
export interface NodeSpawnOptions {
	cwd: string;
	shell: boolean;
	detached: boolean;
	stdio: SpawnStdio;
	env?: NodeJS.ProcessEnv;
}

/**
 * The spawn options for one command, in its own process group so a signal can
 * reach it and its descendants together.
 *
 * `shell` goes through a shell by default and is turned off for a binary that is
 * handed its own argv. Stdin stays closed unless asked for, because a closed
 * stdin gives the child EOF — a `read` exits instead of blocking forever.
 * `detachOutput` keeps no parent pipe, for a child that writes its own log file,
 * and `logFd` names the file the child inherits instead.
 */
export function spawnOptions(options: SpawnOptions, platform: NodeJS.Platform = process.platform): NodeSpawnOptions {
	const output = options.logFd ?? (options.detachOutput ? "ignore" : "pipe");
	return {
		cwd: options.cwd,
		shell: options.shell ?? true,
		detached: platform !== "win32",
		stdio: [options.stdin ? "pipe" : "ignore", output, output],
		env: options.env,
	};
}

/** What killing a pid's tree means on this platform. */
export interface KillPlan {
	/** A program to run instead of signalling (Windows has no process group). */
	command?: { file: string; args: string[] };
	/**
	 * Pids to signal in order: the process group first, then the pid itself for a
	 * child that is not a group leader (a reattached pid, for example).
	 */
	targets: number[];
}

/** The kill plan for `pid`: `taskkill /T` on Windows, group-then-pid otherwise. */
export function killPlan(pid: number, force: boolean, platform: NodeJS.Platform = process.platform): KillPlan {
	if (platform === "win32") {
		const args = ["/pid", String(pid), "/T", ...(force ? ["/F"] : [])];
		return { command: { file: "taskkill", args }, targets: [] };
	}
	return { targets: [-pid, pid] };
}

/** A signal-0 probe; injectable so the EPERM branch is testable. */
export type KillProbe = (pid: number, signal: number) => unknown;

/** Whether a pid is alive on this host. EPERM means it exists but is not ours. */
export function isPidAlive(pid: number, probe: KillProbe = process.kill): boolean {
	if (!Number.isFinite(pid) || pid <= 0) return false;
	try {
		probe(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
}

/** Whether a pid is still alive. */
export type LivenessFn = (pid: number) => boolean;

/**
 * Best-effort OS start-time token for a pid, used to detect pid reuse.
 *
 * Returns undefined when the platform cannot provide one (for example Windows, or a
 * process that is already gone), in which case callers fall back to liveness alone.
 */
export type StartTokenFn = (pid: number) => string | undefined;

/**
 * Default start-time token via `ps`. Undefined where `ps` is unavailable.
 *
 * It spawns a process, so a caller asks for it only where liveness alone cannot
 * decide: a pid that is alive may be a different program than the one a record
 * named, and nothing cheaper than the start time can tell them apart.
 */
export const startTokenOf: StartTokenFn = (pid) => {
	try {
		const out = execFileSync("ps", ["-p", String(pid), "-o", "lstart="], {
			stdio: ["ignore", "pipe", "ignore"],
			timeout: 2000,
		});
		const text = out.toString().trim();
		return text || undefined;
	} catch {
		return undefined;
	}
};

/** The host seams {@link applyKillPlan} runs through. */
export interface KillSeams {
	/** Signal one pid; throws when the pid is gone or not ours. */
	kill(pid: number, signal: NodeJS.Signals): unknown;
	/** Run a program (the Windows `taskkill`). */
	run(file: string, args: string[]): unknown;
}

/**
 * Execute a {@link KillPlan}: run the command, or signal each target in order.
 *
 * The group attempt may answer `ESRCH` for a pid that is not a group leader, and
 * the final attempt is the fallback, so its failure means "already gone" — a
 * kill of a dead process is not an error a caller can act on.
 */
export function applyKillPlan(plan: KillPlan, signal: NodeJS.Signals, seams: KillSeams): void {
	if (plan.command) {
		seams.run(plan.command.file, plan.command.args);
		return;
	}
	for (const [index, target] of plan.targets.entries()) {
		const isFallback = index === plan.targets.length - 1;
		try {
			seams.kill(target, signal);
			return;
		} catch (error) {
			if (!isFallback && (error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
		}
	}
}

/** The real seams, so a caller needs no adapter. */
const processSeams: KillSeams = {
	kill: (pid, signal) => process.kill(pid, signal),
	run: (file, args) => {
		const child = nodeSpawn(file, args, { stdio: "ignore" });
		// `taskkill` may be missing; an unhandled error event would crash the session for a kill
		// that already had nothing to signal.
		child.on("error", () => undefined);
		child.unref();
		return child;
	},
};

/** Default spawn: a shell command in its own process group, output piped. */
export const defaultSpawn: SpawnFn = (command, options) => nodeSpawn(command, spawnOptions(options));

/** Default tree kill: process group on POSIX, `taskkill /T` on Windows. */
export const defaultKillTree: KillTreeFn = (pid, signal, force = false) => {
	applyKillPlan(killPlan(pid, force), signal, processSeams);
};

/** What a tree kill needs of a spawned child: its pid, and a direct kill without one. */
export interface TreeChild {
	pid?: number;
	kill(signal?: NodeJS.Signals): boolean;
}

/**
 * Send `signal` to a spawned child's whole process tree.
 *
 * A child from {@link spawnOptions} leads its own group off Windows, so the group
 * signal reaches whatever it started. A child with no pid — a spawn that failed
 * before one was assigned, or a scripted child in a test — can only be signalled
 * directly. SIGKILL is sent forced, which is the `/F` Windows needs to end a
 * process it cannot close gracefully.
 */
export function killChildTree(child: TreeChild, signal: NodeJS.Signals, killTree: KillTreeFn = defaultKillTree): void {
	if (child.pid !== undefined) killTree(child.pid, signal, signal === "SIGKILL");
	else child.kill(signal);
}
