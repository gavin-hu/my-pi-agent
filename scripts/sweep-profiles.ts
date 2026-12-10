/**
 * Reclaim the browser profiles earlier runs left in the machine's temp directory.
 *
 * Playwright removes a profile for a browser it closed; a SIGKILL, a reaped pool entry or a
 * timed-out hook leaves it, and nothing swept them — 3,111 directories holding 9.3 GB on one
 * machine, measured 2026-12-06. A boot now writes its profile inside the slot that owns it
 * (`capture/profile.ts`), so these come from two places: a profile loose in the temp root, left by
 * a run before the slot held it, and one inside `<tmpdir>/pi-<uid>-slots-v<n>/slot-<n>/`, left by a
 * run after.
 *
 * A dead slot's profile settles with its record (`slots/lease.ts`), which is a stronger fact than
 * an mtime — but a cleanly released slot leaves no record, and the next run boots a fresh browser
 * into that directory without ever judging the old one, so the age is the only evidence left. It is
 * a fair one, and the size of the floor is measured rather than assumed: a headless browser writes
 * its profile as it boots and works, but an idle one wrote nothing for ten seconds of sampling, so
 * a floor in hours would rest on a claim the machine does not support. The floor stays at a day.
 *
 * What it may touch is a name and an age, and nothing else: a directory called
 * `playwright_chromiumdev_profile-*` under the temp root or inside one of the machine's slots, old
 * enough that no live browser is writing it. Never a process and never a `chrom*` glob — a person's
 * own Chrome, and the deliberate `measure-*` instances beside these, are not this script's to end.
 *
 * Dry run unless `--apply`, because a delete wants to be read first. Run it as
 * `bun scripts/sweep-profiles.ts`: a sweep is not one of the scripts surface's verbs, so it takes
 * a Layout row rather than a `bun run` name. The gate calls {@link sweep} directly before every
 * `check`, so the debt a day of gating leaves is reclaimed without anybody remembering this file;
 * {@link reclaimLine} is the one line it prints, and a quiet run prints nothing.
 */

import { readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SLOT_PREFIX, slotsRoot } from "../test/helpers/slots/dir.ts";
import { PROFILE_PREFIX } from "./capture/profile.ts";

/**
 * The age a profile must reach before it is debris.
 *
 * Measured 2026-12-06: a booting browser wrote its profile within the first seconds, then an idle one
 * wrote nothing for the next ten, so "a live browser touches it every second" is not a fact the
 * machine supports and an hours-long floor would not be safe. A day is the conservative floor that
 * keeps a live browser's files out of reach while still bounding a machine that stopped gating.
 */
export const STALE_AFTER_MS = 24 * 60 * 60_000;

/** One profile directory the sweep would remove, and the bytes it holds. */
export interface Candidate {
	path: string;
	bytes: number;
}

/** Every profile directory directly under `root`, by name only. */
export function profileDirs(root: string): string[] {
	let names: string[];
	try {
		names = readdirSync(root);
	} catch {
		return [];
	}
	const found: string[] = [];
	for (const name of names) {
		if (!name.startsWith(PROFILE_PREFIX)) continue;
		const path = join(root, name);
		try {
			if (statSync(path).isDirectory()) found.push(path);
		} catch {
			// A directory that went between the read and the stat was somebody else's sweep.
		}
	}
	return found;
}

/** Every profile directory the machine's slots hold, one `slot-<n>` at a time. */
export function slottedProfileDirs(root: string): string[] {
	const slots = slotsRoot(root);
	let names: string[];
	try {
		names = readdirSync(slots);
	} catch {
		return [];
	}
	const found: string[] = [];
	for (const name of names) {
		if (!name.startsWith(SLOT_PREFIX)) continue;
		found.push(...profileDirs(join(slots, name)));
	}
	// A run that never got a seat boots outside the slot indices, into a directory of the machine's
	// own (`browser.ts`'s `profileDirOf`). Its profile is as much debris as a slotted one, so the same
	// floor governs it — the difference is only which directory holds it.
	found.push(...profileDirs(join(slots, "outside")));
	return found;
}

/** The directories in `dirs` whose own mtime is older than `olderThanMs`, as a case can state the clock. */
export function stale(dirs: readonly string[], options: { now: number; olderThanMs?: number }): string[] {
	const olderThanMs = options.olderThanMs ?? STALE_AFTER_MS;
	const kept: string[] = [];
	for (const path of dirs) {
		let at: number;
		try {
			at = statSync(path).mtimeMs;
		} catch {
			continue;
		}
		if (options.now - at > olderThanMs) kept.push(path);
	}
	return kept;
}

/** The bytes one directory holds, walked rather than asked of a shell. */
export function sizeOf(path: string): number {
	let bytes = 0;
	let entries: string[];
	try {
		entries = readdirSync(path);
	} catch {
		return bytes;
	}
	for (const name of entries) {
		const entry = join(path, name);
		let info: ReturnType<typeof statSync>;
		try {
			info = statSync(entry);
		} catch {
			continue;
		}
		if (info.isDirectory()) bytes += sizeOf(entry);
		else bytes += info.size;
	}
	return bytes;
}

/**
 * What a sweep would remove, and — with `apply` — what it did.
 *
 * One answer for both audiences: the caller prints it, so a dry run and a real one name the same
 * directories, and the bytes are read before anything goes.
 */
export function sweep(options: { root: string; now: number; olderThanMs?: number; apply?: boolean }): Candidate[] {
	const dirs = [...profileDirs(options.root), ...slottedProfileDirs(options.root)];
	const candidates = stale(dirs, options).map((path) => ({ path, bytes: sizeOf(path) }));
	if (options.apply !== true) return candidates;
	const removed: Candidate[] = [];
	for (const candidate of candidates) {
		try {
			rmSync(candidate.path, { recursive: true, force: true });
			removed.push(candidate);
		} catch {
			// A directory something else already ended is not this sweep's failure to report.
		}
	}
	return removed;
}

/** The megabytes one reading states, so a report and a person's `du` read the same way. */
export function megabytes(bytes: number): string {
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * The one line a gate prints when the sweep reclaimed something, and `undefined` on a quiet run.
 *
 * A count and the bytes, never the candidate paths: `main` lists paths for a person who asked, and a
 * gate runs before every change, so a listing there would be noise nobody learns to scan.
 */
export function reclaimLine(found: readonly Candidate[]): string | undefined {
	if (found.length === 0) return undefined;
	const bytes = found.reduce((sum, candidate) => sum + candidate.bytes, 0);
	return `reclaimed ${found.length} browser profile(s), ${megabytes(bytes)}`;
}

/** The command: a dry run by default, `--apply` to delete, `--root` to sweep a directory of one's own. */
function main(argv: readonly string[]): void {
	const apply = argv.includes("--apply");
	const at = argv.indexOf("--root");
	const root = at >= 0 ? (argv[at + 1] ?? tmpdir()) : tmpdir();
	const found = sweep({ root, now: Date.now(), apply });
	const bytes = found.reduce((sum, candidate) => sum + candidate.bytes, 0);
	const verb = apply ? "removed" : "would remove";
	const lines = found.map((candidate) => `  ${candidate.path} (${megabytes(candidate.bytes)})`);
	process.stdout.write(
		[`${root}: ${verb} ${found.length} browser profile(s), ${megabytes(bytes)}`, ...lines].join("\n") +
			(apply ? "\n" : "\nnothing was removed: pass --apply to reclaim it\n"),
	);
}

if (import.meta.main) main(process.argv.slice(2));
