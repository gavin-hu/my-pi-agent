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
 * The walk is bounded by what can hold a profile rather than by how much debris the machine holds.
 * Two costs made it unbounded, and both are answered by a fact rather than a bigger cap: Playwright's
 * own `playwright-artifacts-*` directories never hold a profile, so the walk does not open them; and
 * the temp root's readdir — the one cost that grows with everything anything has ever written there —
 * is answered once a day from a record beside the gate's lock. Measured 2026-12-11, on a machine
 * whose temp root held 815,150 entries and whose slots held 57,000 artifact directories: 10.8 s of
 * every gate before, 30 ms after, with that root scan the once-a-day remainder.
 *
 * Dry run unless `--apply`, because a delete wants to be read first. Run it as
 * `bun scripts/sweep-profiles.ts`: a sweep is not one of the scripts surface's verbs, so it takes
 * a Layout row rather than a `bun run` name. The gate calls {@link sweep} directly before every
 * `check`, so the debt a day of gating leaves is reclaimed without anybody remembering this file;
 * {@link reclaimLine} is the one line it prints, and a quiet run prints nothing.
 */

import { type Dirent, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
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

/**
 * The prefix of the directory Playwright makes for a browser context's artifacts, beside the profile it
 * was handed.
 *
 * Not this package's to create, and Playwright removes it with the context — but it is the one name the
 * walk must not open. A profile never sits inside one, and the machine of 2026-12-11 held 57,000 of
 * them inside its slots, where opening every one of them cost the gate 8.5 s to find nothing.
 */
export const ARTIFACT_PREFIX = "playwright-artifacts-";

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

/**
 * How deep below a slot a profile may sit and still be one: a slot inside a slot, and no further.
 *
 * A profile belongs to a boot, and a boot names the directory under the root it was told — so the deepest a
 * real one can be is the root, a slot, a nested root, a slot, and the profile itself. The cap is the shape
 * of the bug that put one there (#1626), not a guess at how many tries someone gets.
 */
const MAX_NESTING = 4;

/**
 * Every profile directory under `dir`, to `depth` levels, found by name and never followed through one.
 *
 * A profile is a leaf as far as this file is concerned: once one is matched the walk stops there, so a
 * browser's own cache is never mistaken for another profile. Directories only — a symlink is not a
 * profile, and a walk that followed one could leave the root entirely.
 */
export function profilesBelow(dir: string, depth: number = MAX_NESTING): string[] {
	if (depth <= 0) return [];
	let entries: Dirent[];
	try {
		entries = readdirSync(dir, { withFileTypes: true });
	} catch {
		return [];
	}
	const found: string[] = [];
	for (const entry of entries) {
		if (!entry.isDirectory()) continue;
		if (entry.name.startsWith(ARTIFACT_PREFIX)) continue;
		const path = join(dir, entry.name);
		if (entry.name.startsWith(PROFILE_PREFIX)) found.push(path);
		else found.push(...profilesBelow(path, depth - 1));
	}
	return found;
}

/** Every profile directory the machine's slots hold, one `slot-<n>` at a time, at any depth below it. */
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
		// Descended rather than read one level: a boot that resolved the root inside a slot wrote its profile
		// under `slot-<n>/<root>/slot-<m>/`, and a one-level walk is exactly what let it outlive every gate.
		found.push(...profilesBelow(join(slots, name)));
	}
	// A run that never got a seat boots outside the slot indices, into a directory of the machine's
	// own (`browser.ts`'s `profileDirOf`). Its profile is as much debris as a slotted one, so the same
	// floor governs it — the difference is only which directory holds it.
	found.push(...profilesBelow(join(slots, "outside")));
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

/** What a sweep is asked, and the one record a caller may keep between two of them. */
export interface SweepOptions {
	root: string;
	now: number;
	olderThanMs?: number;
	apply?: boolean;
	/**
	 * Where the caller records when it last read the temp root itself, or `undefined` to read it every time.
	 *
	 * The root's own readdir is the sweep's one unbounded cost — 815,150 entries and 2.4 s on the machine
	 * measured 2026-12-11, because a temp directory collects everything, not only browsers — and what it
	 * buys is the profile a run before #1622 left loose in it, which by now is older than the floor. A scan
	 * that found nothing cannot be owed another before the floor passes: a profile that was not stale at
	 * `T` is not stale at `T + 24 h - 1`, so a caller with a record reads the root once a day instead of
	 * once a run. Absent, every sweep reads it — the CLI, and a case that wants the whole answer.
	 */
	seenPath?: string;
}

/**
 * Whether the root is owed a read now, recording the answer when it is.
 *
 * The record is the caller's, so a dry run and a real one agree about it; a record that cannot be read
 * or written costs the next run a read and nothing else, which is the safe direction — the other one
 * would be a gate that stopped collecting on the day its cache became unwritable.
 */
function rootOwed(options: SweepOptions): boolean {
	const seen = options.seenPath;
	if (seen === undefined) return true;
	try {
		if (options.now - Number(readFileSync(seen, "utf8")) < STALE_AFTER_MS) return false;
	} catch {
		// No record yet, or one a person edited: a read is the answer that cannot be wrong.
	}
	try {
		writeFileSync(seen, String(options.now));
	} catch {
		// Written before the walk, so a run that dies mid-scan still leaves the record behind it.
	}
	return true;
}

/**
 * What a sweep would remove, and — with `apply` — what it did.
 *
 * One answer for both audiences: the caller prints it, so a dry run and a real one name the same
 * directories, and the bytes are read before anything goes.
 */
export function sweep(options: SweepOptions): Candidate[] {
	const dirs = [...(rootOwed(options) ? profileDirs(options.root) : []), ...slottedProfileDirs(options.root)];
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
