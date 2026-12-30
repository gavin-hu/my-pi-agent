/**
 * The host's platform facts and the choices built on them, in one module.
 *
 * Every extension that asks "what is this machine" reads the answer here instead of carrying its own
 * `platform === "win32"` branch: WSL detection, path case folding, system and temp roots, which
 * shell a tool's command runs in, whether file modes are enforced, how a pid's start time is probed,
 * and the command each platform uses to open a URL or a path. The queries take `platform`, `env` and
 * `wsl` as parameters (each defaulting to this process), so a suite covers every host without
 * running on it. Value-only: no module state, no Pi.
 */

import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { findExecutable } from "./executable.ts";

/** The shell grammar a command is written in. */
export type ShellFlavor = "posix" | "powershell" | "cmd";

/** Whether a native handler opens the target itself or reveals it in the file manager. */
export type OpenMode = "open" | "reveal";

/** What this host is: the platform word, and whether it is Windows Subsystem for Linux. */
export interface HostPlatform {
	platform: NodeJS.Platform;
	wsl: boolean;
}

/** Inputs a platform query reads; every field defaults to this process. */
export interface HostPlatformOptions {
	platform?: NodeJS.Platform;
	env?: NodeJS.ProcessEnv;
	/** Override the WSL answer, for a suite that must not read `/proc/version`. */
	wsl?: boolean;
	/** The `/proc/version` reader the WSL fallback uses; injectable for a suite. */
	procVersion?: () => string | undefined;
}

/** A program and its arguments, ready to spawn without a shell. */
export interface OpenCommand {
	command: string;
	args: string[];
	/** Whether a non-zero exit means the target was not opened. */
	exitMeansFailure: boolean;
}

/** One candidate command that prints a pid's OS start time. */
export interface StartTokenCommand {
	file: string;
	args: string[];
}

/** Reads `/proc/version` on this machine, or undefined where the file is absent. */
function readProcVersion(): string | undefined {
	try {
		return readFileSync("/proc/version", "utf8");
	} catch {
		return undefined;
	}
}

/**
 * Whether this Linux host is WSL.
 *
 * The environment markers answer without a read; when neither is set, `/proc/version` names the
 * Microsoft kernel. A non-Linux host is never WSL.
 */
export function isWsl(
	env: NodeJS.ProcessEnv,
	platform: NodeJS.Platform,
	procVersion: () => string | undefined = readProcVersion,
): boolean {
	if (platform !== "linux") return false;
	if (env.WSL_DISTRO_NAME || env.WSL_INTEROP) return true;
	const version = procVersion()?.toLowerCase();
	return version !== undefined && (version.includes("microsoft") || version.includes("wsl"));
}

/** The host's platform word and WSL answer. */
export function hostPlatform(options: HostPlatformOptions = {}): HostPlatform {
	const platform = options.platform ?? process.platform;
	const env = options.env ?? process.env;
	const wsl = options.wsl ?? isWsl(env, platform, options.procVersion);
	return { platform, wsl };
}

/** Case folding for path comparison: Windows paths are case-insensitive, POSIX paths are not. */
export function pathFold(platform: NodeJS.Platform): (value: string) => string {
	return (value) => (platform === "win32" ? value.toLowerCase() : value);
}

/** Roots that belong to the machine rather than a session: readable, not a workspace write. */
export function systemRoots(platform: NodeJS.Platform): string[] {
	if (platform === "win32") return ["C:\\Windows", "C:\\Program Files", "C:\\Program Files (x86)"];
	return ["/usr", "/bin", "/sbin", "/lib", "/lib64", "/opt", "/etc", "/System", "/Library"];
}

/** Temp candidates on this platform: the OS temp directory, and POSIX `/tmp` off Windows. */
export function tempCandidates(platform: NodeJS.Platform, tmp: string): string[] {
	return platform === "win32" || tmp === "/tmp" ? [tmp] : [tmp, "/tmp"];
}

/**
 * The shell a `job start` command actually runs in.
 *
 * `spawnOptions` leaves Node's shell default on (`shell: true`), which is `cmd.exe` on Windows and
 * the POSIX shell elsewhere; capability classifies the command with the same fact.
 */
export function spawnShell(platform: NodeJS.Platform): ShellFlavor {
	return platform === "win32" ? "cmd" : "posix";
}

/** The shell `/capability explain` reads when the caller names none. */
export function preferredShell(platform: NodeJS.Platform): ShellFlavor {
	return platform === "win32" ? "powershell" : "posix";
}

/**
 * Whether this platform enforces the owner-only file modes (`0600`/`0700`) the stores ask for.
 *
 * POSIX does; Windows has no mode bits — a file there inherits the profile directory's ACLs, which
 * the stores do not narrow.
 */
export function fileModesEnforced(platform: NodeJS.Platform): boolean {
	return platform !== "win32";
}

/**
 * The commands that print a pid's OS start time, in the order to try.
 *
 * POSIX asks `ps`; Windows asks PowerShell's `Get-Process` (with `pwsh` as the fallback for a host
 * without Windows PowerShell). The caller accepts the first non-empty answer.
 */
export function startTokenCommands(pid: number, platform: NodeJS.Platform = process.platform): StartTokenCommand[] {
	if (platform === "win32") {
		const script = `(Get-Process -Id ${pid}).StartTime.ToUniversalTime().ToString('o')`;
		const args = ["-NoProfile", "-NonInteractive", "-Command", script];
		return [
			{ file: "powershell.exe", args },
			{ file: "pwsh", args },
		];
	}
	return [{ file: "ps", args: ["-p", String(pid), "-o", "lstart="] }];
}

/** Finds an executable on PATH; injectable so a suite can answer without touching the disk. */
export type ExecutableFinder = (
	name: string,
	search: { env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform },
) => string | undefined;

/**
 * The PowerShell executable a Windows toast runs through: Windows PowerShell when it is on PATH,
 * then `pwsh`, then the bare name as the last best effort.
 */
export function windowsPowerShell(env: NodeJS.ProcessEnv, find: ExecutableFinder = findExecutable): string {
	return find("powershell", { env, platform: "win32" }) ?? find("pwsh", { env, platform: "win32" }) ?? "powershell.exe";
}

/**
 * The command that opens `url` in the default browser.
 *
 * `$BROWSER` wins everywhere: a person who sets it means it. Windows hands the URL to `explorer`
 * rather than `cmd /c start`, because nothing here runs through a shell and `cmd` would split a
 * URL at its `&`. WSL gets `wslview`, because `xdg-open` there usually exists and opens nothing.
 */
export function urlOpener(
	url: string,
	facts: HostPlatform = hostPlatform(),
	env: NodeJS.ProcessEnv = process.env,
): OpenCommand {
	const named = env.BROWSER?.trim();
	if (named) {
		const [command, ...args] = named.split(/\s+/);
		if (command) return { command, args: [...args, url], exitMeansFailure: true };
	}
	if (facts.platform === "win32") return { command: "explorer", args: [url], exitMeansFailure: false };
	if (facts.platform === "darwin") return { command: "open", args: [url], exitMeansFailure: true };
	if (facts.wsl) return { command: "wslview", args: [url], exitMeansFailure: true };
	return { command: "xdg-open", args: [url], exitMeansFailure: true };
}

/**
 * The command that opens or reveals `target` in the OS-native handler.
 *
 * Windows hands the path to `explorer` rather than `cmd`, which would expand `%NAME%` inside it,
 * and `explorer` can exit non-zero after a successful open, so its exit is not a failure signal.
 * Linux and WSL have no "select" verb, so reveal opens the parent folder.
 */
export function fileOpener(mode: OpenMode, target: string, facts: HostPlatform): OpenCommand {
	if (facts.platform === "darwin") {
		return mode === "reveal"
			? { command: "open", args: ["-R", target], exitMeansFailure: true }
			: { command: "open", args: [target], exitMeansFailure: true };
	}
	if (facts.platform === "win32") {
		return mode === "reveal"
			? { command: "explorer", args: [`/select,${target}`], exitMeansFailure: false }
			: { command: "explorer", args: [target], exitMeansFailure: false };
	}
	const command = facts.wsl ? "wslview" : "xdg-open";
	return {
		command,
		args: [mode === "reveal" ? dirname(target) : target],
		exitMeansFailure: true,
	};
}
