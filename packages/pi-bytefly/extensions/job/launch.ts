/**
 * How the job daemon is started: the interpreter that can run its script, or the sentence saying why
 * none can.
 *
 * The daemon is a TypeScript program — it binds a socket, holds children and writes the store — so a
 * session needs a runtime for it. Reusing the interpreter Pi is already running on costs nothing:
 * Bun runs the script directly, and a Node that supports type transformation (22.7+) runs it with
 * `--experimental-transform-types`. Otherwise a `bun` on PATH is found and named in full. There is
 * no in-process supervisor on purpose; a session with no runtime refuses in one sentence that says
 * what to install.
 *
 * The world it reads is a seam — the interpreter, the PATH directories, the platform — so a suite
 * covers every answer without installing anything.
 */

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { findExecutable, pathDirs } from "@gavin-hu/pi-bytefly/lib/host/executable.ts";
import { detachedSpawnOptions } from "@gavin-hu/pi-bytefly/lib/host/spawn.ts";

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
	/** The interpreter that can run the daemon script, or undefined when one must be searched for. */
	interpreter: string | undefined;
	/** Flags the interpreter needs before the script path, e.g. Node's type transform flag. */
	interpreterArgs?: readonly string[];
	/** The directories a bare `bun` is looked for in. */
	path: readonly string[];
	/** The platform, for the executable's suffix and its permission bit. */
	platform: NodeJS.Platform;
}

/** Whether a Node version can run the daemon's TypeScript through `--experimental-transform-types`. */
export function nodeRunsTypeScript(version: string | undefined): version is string {
	if (version === undefined) return false;
	const [majorText, minorText] = version.split(".");
	const major = Number(majorText);
	const minor = Number(minorText);
	if (!Number.isInteger(major) || !Number.isInteger(minor)) return false;
	return major >= 23 || (major === 22 && minor >= 7);
}

/** The running process as a runtime: Bun, a Node that transforms types, or the PATH to search. */
export function defaultLaunchRuntime(env: NodeJS.ProcessEnv = process.env): LaunchRuntime {
	const path = pathDirs(env);
	const platform = process.platform;
	if (process.versions.bun !== undefined) return { interpreter: process.execPath, interpreterArgs: [], path, platform };
	if (nodeRunsTypeScript(process.versions.node)) {
		return {
			interpreter: process.execPath,
			interpreterArgs: ["--experimental-transform-types"],
			path,
			platform,
		};
	}
	return { interpreter: undefined, path, platform };
}

/** The `bun` an entry of PATH names, or undefined: first match wins, as a shell would. */
export function bunOnPath(runtime: LaunchRuntime): string | undefined {
	return findExecutable("bun", {
		path: runtime.path,
		platform: runtime.platform,
		names: runtime.platform === "win32" ? ["bun.exe", "bun"] : ["bun"],
	});
}

/** The one command line that runs `scriptPath`: this interpreter, `bun` on PATH, or a refusal. */
export function daemonLaunch(scriptPath: string, runtime: LaunchRuntime = defaultLaunchRuntime()): Launch {
	if (runtime.interpreter !== undefined) {
		return { command: runtime.interpreter, args: [...(runtime.interpreterArgs ?? []), scriptPath] };
	}
	const bun = bunOnPath(runtime);
	if (bun !== undefined) return { command: bun, args: [scriptPath] };
	return {
		refusal:
			`The job daemon cannot start: this Node runtime cannot run TypeScript programs, and no \`bun\` is on PATH to run ${scriptPath}. ` +
			"Use Node 22.7 or newer, install Bun from https://bun.sh, or start Pi with `bun`.",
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
	spawn(command, args, { ...options, ...detachedSpawnOptions() });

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
