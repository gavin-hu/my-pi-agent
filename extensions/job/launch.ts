/**
 * How the job daemon is started: the interpreter that can run its script, or the sentence saying why
 * none can.
 *
 * The daemon is a Bun program — it binds a socket, holds children and writes the store — so a session
 * needs a runtime for it. Reusing the interpreter Pi is already running on costs nothing when that is
 * Bun; otherwise a `bun` on PATH is found and named in full. There is no third answer on purpose: an
 * in-process supervisor is the second code path this design exists to delete, so a session with no
 * runtime refuses in one sentence that says what to install.
 *
 * The world it reads is a seam — the interpreter, the PATH directories, the platform — so a suite
 * covers all three answers without installing anything.
 */

import { spawn } from "node:child_process";
import { accessSync, constants, existsSync, readFileSync } from "node:fs";
import { delimiter, join } from "node:path";

/** A command line that runs the daemon's script. */
export interface LaunchPlan {
	command: string;
	args: string[];
}

/** The sentence a session says instead of starting a daemon it cannot run. */
export interface LaunchRefusal {
	refusal: string;
}

export type Launch = LaunchPlan | LaunchRefusal;

/** What the launcher may read about the world it starts in. */
export interface LaunchRuntime {
	/** `process.execPath` when this process runs on Bun, else undefined. */
	interpreter: string | undefined;
	/** The directories a bare `bun` is looked for in. */
	path: readonly string[];
	/** The platform, for the executable's suffix and its permission bit. */
	platform: NodeJS.Platform;
}

/** The running process as a runtime: Bun when its own versions say so, and the PATH it has. */
export function defaultLaunchRuntime(env: NodeJS.ProcessEnv = process.env): LaunchRuntime {
	return {
		interpreter: process.versions.bun === undefined ? undefined : process.execPath,
		path: (env.PATH ?? "").split(delimiter).filter((entry) => entry !== ""),
		platform: process.platform,
	};
}

/** Whether a file at `path` is one this platform would run. */
function runnable(path: string, platform: NodeJS.Platform): boolean {
	if (!existsSync(path)) return false;
	if (platform === "win32") return true;
	try {
		accessSync(path, constants.X_OK);
		return true;
	} catch {
		return false;
	}
}

/** The `bun` an entry of PATH names, or undefined: first match wins, as a shell would. */
export function bunOnPath(runtime: LaunchRuntime): string | undefined {
	const names = runtime.platform === "win32" ? ["bun.exe", "bun"] : ["bun"];
	for (const dir of runtime.path) {
		for (const name of names) {
			const candidate = join(dir, name);
			if (runnable(candidate, runtime.platform)) return candidate;
		}
	}
	return undefined;
}

/** The one command line that runs `scriptPath`: this interpreter, `bun` on PATH, or a refusal. */
export function daemonLaunch(scriptPath: string, runtime: LaunchRuntime = defaultLaunchRuntime()): Launch {
	if (runtime.interpreter !== undefined) return { command: runtime.interpreter, args: [scriptPath] };
	const bun = bunOnPath(runtime);
	if (bun !== undefined) return { command: bun, args: [scriptPath] };
	return {
		refusal:
			`The job daemon cannot start: Pi is not running on Bun, and no \`bun\` is on PATH to run ${scriptPath}. ` +
			"Install Bun from https://bun.sh, or start Pi with `bun`.",
	};
}

/** A started process as the client holds it: something to detach, and the error a failed start reports. */
export interface DaemonChild {
	unref?(): void;
	on(event: "error", listener: (error: Error) => void): unknown;
}

/** What starts the daemon's process: the command line, the directory it runs in, and its environment. */
export type DaemonSpawn = (
	command: string,
	args: string[],
	options: { cwd: string; env: NodeJS.ProcessEnv },
) => DaemonChild;

/**
 * The real start: detached and silent, so the daemon outlives the session that asked for it.
 *
 * Its cwd must be there before it is called — a spawn into a missing directory fails at the
 * syscall — which is why the client makes the store first. A suite stands in through
 * `JobsClientOptions.spawnDaemon`.
 */
export const spawnDaemon: DaemonSpawn = (command, args, options) =>
	spawn(command, args, { ...options, detached: true, stdio: "ignore" });

/**
 * The pid a daemon wrote for itself, or undefined when the file is gone or unusable.
 *
 * The client reads it to replace a daemon that speaks another protocol version: a pid it cannot
 * read is the same state as one already gone, because the address is cleared either way.
 */
export function readPidFile(path: string): number | undefined {
	try {
		const parsed: unknown = JSON.parse(readFileSync(path, "utf-8"));
		if (typeof parsed !== "object" || parsed === null || !("pid" in parsed)) return undefined;
		const pid = (parsed as { pid?: unknown }).pid;
		return typeof pid === "number" && Number.isInteger(pid) ? pid : undefined;
	} catch {
		return undefined;
	}
}
