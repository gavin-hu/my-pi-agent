/**
 * The browser this package booted, written down so a later run can end it.
 *
 * A slot's record dies with the run that wrote it, and `attempt()` settles that run's browser — but
 * only when the slot index is leased again. An outside-lease browser never is: the run that booted
 * it holds no seat, so nothing names it, nothing revisits it, and it stands for ever (measured
 * 2026-12-11: 29 browser mains against a budget of eight). This is the reach the lease cannot have,
 * and the reason it is a record of its own rather than a field on the lease: it belongs to the
 * *boot*, not to a seat, so a run that holds no seat still writes one.
 *
 * What it may end is decided by two facts, never by a name. The owner's pid says the run is gone;
 * the browser's own pid **and** its argv say the process is ours — `--user-data-dir=<dir>` is the
 * directory this package created, so a pid the OS has since handed to somebody else fails the second
 * check and is left standing. `pkill Chrome` is the mistake anybody reaching for this problem makes
 * first, and it cannot tell our browser from the person's; a name match stays out of this file
 * entirely, with the one exception of the profile prefix, which names a directory inside a directory
 * we created rather than a process.
 */

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { isInside, normalizeTarget, posixPath } from "@gavin-hu/pi-bytefly/lib/base/path.ts";
import { PROFILE_PREFIX } from "../../../scripts/capture/profile.ts";
import { reapedLine } from "./lines.ts";

/** Where a boot's record lives, beside the slots rather than inside one. */
export const BROWSERS_DIR = "browsers";

/**
 * One boot: the run that made it, the process it made, and the directory both belong to.
 *
 * `dir` is the slot's own directory, or the out-of-lease directory a run that never got a seat
 * boots into — the one thing a reaper needs to find the profile after the process is gone.
 */
export interface BrowserRecord {
	/** The process that booted it — the test file. Its death is what makes the browser debris. */
	ownerPid: number;
	/** The Chrome itself, when the launch could name it. */
	browserPid?: number;
	/** The directory this package created for the boot. Profiles are swept inside it and nowhere else. */
	dir: string;
}

/** One browser the reaper ended, and the directory it swept with it. */
export interface Reaped {
	ownerPid: number;
	browserPid: number | undefined;
	dir: string;
}

/** Where one boot's record is written: named by the owner, because one run boots one browser at a time. */
export function browserRecordPath(root: string, ownerPid: number): string {
	return join(root, BROWSERS_DIR, `browser-${ownerPid}.json`);
}

/**
 * Write down a boot.
 *
 * Named by the owner rather than by the browser, so a second boot by the same file replaces the
 * first rather than leaving a record nothing will ever collect. A record that cannot be written is
 * not a reason to fail a suite: the browser still closes with its file, and only a killed run would
 * have needed the record.
 */
export function recordBrowser(root: string, record: BrowserRecord): void {
	const path = browserRecordPath(root, record.ownerPid);
	try {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, `${JSON.stringify(record)}\n`);
	} catch {
		// A machine that cannot be written to is not a red: this record is a safety net, not state.
	}
}

/** Forget a boot, once the browser it names has closed. A record left here is one a reaper may act on. */
export function forgetBrowser(root: string, ownerPid: number): void {
	try {
		rmSync(browserRecordPath(root, ownerPid), { force: true });
	} catch {
		// Already collected by another pane's reap, which is the same answer.
	}
}

/** What a record says, or nothing when the file is not one. */
function readBrowser(path: string): BrowserRecord | undefined {
	let text: string;
	try {
		text = readFileSync(path, "utf-8");
	} catch {
		return undefined;
	}
	const value = ((): unknown => {
		try {
			return JSON.parse(text);
		} catch {
			return undefined;
		}
	})();
	if (typeof value !== "object" || value === null) return undefined;
	const held = value as Partial<Record<keyof BrowserRecord, unknown>>;
	if (typeof held.ownerPid !== "number" || typeof held.dir !== "string") return undefined;
	return {
		ownerPid: held.ownerPid,
		dir: held.dir,
		...(typeof held.browserPid === "number" ? { browserPid: held.browserPid } : {}),
	};
}

/** Whether a process still runs, answered by the OS rather than by a name. */
function processAlive(pid: number): boolean {
	if (pid <= 0) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return error instanceof Error && (error as { code?: string }).code === "EPERM";
	}
}

/**
 * A process's own command line, which is how the second identity is read.
 *
 * `ps` answers on POSIX; Windows has no `ps`, so PowerShell's CIM reads the same field there. A caller
 * that cannot ask answers `undefined`, and an identity nobody could read is never a reason to kill.
 */
function commandLine(pid: number): string | undefined {
	try {
		const run =
			process.platform === "win32"
				? spawnSync(
						"powershell",
						[
							"-NoProfile",
							"-NonInteractive",
							"-Command",
							`(Get-CimInstance Win32_Process -Filter "ProcessId = ${pid}").CommandLine`,
						],
						{ encoding: "utf-8", windowsHide: true },
					)
				: spawnSync("ps", ["-o", "args=", "-p", String(pid)], { encoding: "utf-8", windowsHide: true });
		const text = run.stdout?.trim();
		return text === undefined || text === "" ? undefined : text;
	} catch {
		return undefined;
	}
}

/** One token of a command line, keeping its quotes so a path can carry a space. */
function commandTokens(args: string): string[] {
	const tokens: string[] = [];
	let current = "";
	let quote: string | undefined;
	for (const char of args) {
		if (quote !== undefined) {
			if (char === quote) quote = undefined;
			current += char;
		} else if (char === '"' || char === "'") {
			quote = char;
			current += char;
		} else if (/\s/.test(char)) {
			if (current !== "") {
				tokens.push(current);
				current = "";
			}
		} else {
			current += char;
		}
	}
	if (current !== "") tokens.push(current);
	return tokens;
}

/** The `--user-data-dir` value an argv carries, in the POSIX spelling this package compares in. */
function userDataDir(args: string): string | undefined {
	const marker = "--user-data-dir=";
	for (const token of commandTokens(args)) {
		const unwrapped = normalizeTarget(token);
		if (!unwrapped.startsWith(marker)) continue;
		return posixPath(normalizeTarget(unwrapped.slice(marker.length)));
	}
	return undefined;
}

/**
 * Whether a live process is the browser the record names, rather than a pid the OS has since reused.
 *
 * The argv must carry the directory this package created, which a stranger's process cannot: the
 * name is `<tmpdir>/pi-<uid>-slots-v<n>/…`, so the check is stronger than "some Chrome" and inert
 * when the pid came back as somebody else's.
 */
function isOurs(pid: number, dir: string, argsOf: (pid: number) => string | undefined): boolean {
	const args = argsOf(pid);
	if (args === undefined) return false;
	const found = userDataDir(args);
	return found !== undefined && found === posixPath(normalizeTarget(dir));
}

/** The profile directories directly inside `dir`: the one file a boot leaves behind. */
function profilesIn(dir: string): string[] {
	let names: string[];
	try {
		names = readdirSync(dir);
	} catch {
		return [];
	}
	return names.filter((name) => name.startsWith(PROFILE_PREFIX)).map((name) => join(dir, name));
}

/** Where a reap reads its liveness, its identity, its kill and its report from. */
export interface ReapSeams {
	/** Whether a pid is still running. */
	alive?: (pid: number) => boolean;
	/** A pid's own command line, for the identity check. */
	argsOf?: (pid: number) => string | undefined;
	/** End a process. SIGKILL by default: a browser asked to leave takes four seconds. */
	kill?: (pid: number) => void;
	/** One line per browser ended. */
	log?: (line: string) => void;
}

/**
 * End every browser a dead run left, and sweep the directory it wrote into.
 *
 * Kill first, sweep second: a profile removed under a running browser is a directory that browser
 * keeps writing, and the next boot in it inherits the wreckage. A live owner is never touched — the
 * record is named by its owner, so a live owner's file is that owner's to remove.
 *
 * Two panes reaping at once is ordinary: the kill is idempotent, the sweep skips a directory that
 * went, and the record is unlinked last, so the loser finds it gone rather than acting twice.
 */
export function reapBrowsers(root: string, seams: ReapSeams = {}): Reaped[] {
	const alive = seams.alive ?? processAlive;
	const argsOf = seams.argsOf ?? commandLine;
	const kill = seams.kill ?? ((pid: number) => process.kill(pid, "SIGKILL"));
	const found: Reaped[] = [];
	let names: string[];
	try {
		names = readdirSync(join(root, BROWSERS_DIR));
	} catch {
		return found;
	}
	for (const name of names) {
		const path = join(root, BROWSERS_DIR, name);
		const record = readBrowser(path);
		if (record === undefined) continue;
		if (alive(record.ownerPid)) continue;
		// The identity comes before the kill, and only a process wearing our own directory may be ended.
		if (record.browserPid !== undefined && alive(record.browserPid) && isOurs(record.browserPid, record.dir, argsOf)) {
			try {
				kill(record.browserPid);
			} catch {
				// A browser that went between the read and the signal is the ordinary case.
			}
		}
		if (isInside(root, record.dir)) {
			for (const profile of profilesIn(record.dir)) rmSync(profile, { recursive: true, force: true });
		}
		try {
			rmSync(path, { force: true });
		} catch {
			// Another pane's reap won the unlink; nothing is left to collect.
		}
		found.push({ ownerPid: record.ownerPid, browserPid: record.browserPid, dir: record.dir });
		seams.log?.(reapedLine(record.ownerPid, record.browserPid, record.dir));
	}
	return found;
}
