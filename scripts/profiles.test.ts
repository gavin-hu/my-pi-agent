/**
 * The profile and the artifact directory a boot leaves, and the window that puts them where their owner
 * says.
 *
 * Three facts, and a case can hold them without starting a browser: a temp-directory window is one
 * launch wide and puts the value back on the way out, the sweep touches two names and an age and
 * nothing else — a person's Chrome and a `measure-*` experiment beside these survive it — and a slot
 * whose record still names a holder is not swept at all, whatever its debris' age.
 */

import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import { RECORD_NAME, slotDir, slotsRoot } from "../test/helpers/slots/dir.ts";
import { DEFAULT_BUDGET, heldRecord } from "../test/helpers/slots/lease.ts";
import { PROFILE_PREFIX, withTempDir } from "./capture/profile.ts";
import { ARTIFACT_PREFIX, STALE_AFTER_MS, reclaimLine, sweep } from "./sweep-profiles.ts";

const dirs: string[] = [];
afterAll(() => {
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** A directory of the case's own, cleaned up once the file is done. */
function scratch(name: string): string {
	const dir = mkdtempSync(join(tmpdir(), `pi-${name}-`));
	dirs.push(dir);
	return dir;
}

/**
 * The temp root a body sees.
 *
 * The window's promise is the variable a library resolves — `TMPDIR` — so that is the value a case
 * reads. `os.tmpdir()` is asked as well wherever the platform derives it from that variable, because
 * that is where the end-to-end claim is observable; Bun answers a cached root on Windows, so there the
 * variable is the whole of what moves and this case holds the queue rather than the resolution.
 */
function bodyTempDir(): string {
	return process.platform === "win32" ? (process.env.TMPDIR ?? "") : tmpdir();
}

describe("the temp-directory window", () => {
	test("two windows never see each other's directory", async () => {
		const first = scratch("window-a");
		const second = scratch("window-b");
		const seen: string[] = [];
		let open = (): void => {};
		const gate = new Promise<void>((done) => {
			open = done;
		});
		const one = withTempDir(first, async () => {
			seen.push(bodyTempDir());
			await gate;
			seen.push(bodyTempDir());
		});
		const two = withTempDir(second, async () => {
			seen.push(bodyTempDir());
		});
		await Promise.resolve();
		open();
		await Promise.all([one, two]);
		// The second window waits for the first to close, so neither body reads the other's value:
		// a boot that took the queue while a launch was mid-flight would write into the first slot.
		expect(seen).toEqual([first, first, second]);
	});

	test("puts the temp directory back when the body throws", async () => {
		const saved = process.env.TMPDIR;
		const dir = scratch("window-throw");
		await expect(
			withTempDir(dir, async () => {
				throw new Error("boom");
			}),
		).rejects.toThrow("boom");
		expect(process.env.TMPDIR).toBe(saved);
	});
});

describe("the sweep", () => {
	/**
	 * A temp root holding stale and fresh profiles both loose and inside the machine's slots, a
	 * person's Chrome and an experiment.
	 *
	 * The `outside/` pair is a run that never got a seat: its profile is as much debris as a slotted
	 * one, so the same floor governs it and only its directory differs.
	 */
	function machine(): { root: string; slots: string; old: string[]; fresh: string[] } {
		const root = scratch("sweep");
		const slots = slotsRoot(root);
		const looseOld = join(root, `${PROFILE_PREFIX}old`);
		const looseFresh = join(root, `${PROFILE_PREFIX}fresh`);
		const slottedOld = join(slotDir(slots, 0), `${PROFILE_PREFIX}old`);
		const slottedFresh = join(slotDir(slots, 1), `${PROFILE_PREFIX}fresh`);
		const outsideOld = join(slots, "outside", `${PROFILE_PREFIX}old`);
		const outsideFresh = join(slots, "outside", `${PROFILE_PREFIX}fresh`);
		const paths = [
			looseOld,
			looseFresh,
			slottedOld,
			slottedFresh,
			outsideOld,
			outsideFresh,
			join(root, "chromium-profile"),
			join(root, "measure-run"),
		];
		for (const path of paths) {
			mkdirSync(path, { recursive: true });
			writeFileSync(join(path, "file"), "x".repeat(10));
		}
		const at = new Date(Date.now() - STALE_AFTER_MS - 60_000);
		for (const path of [looseOld, slottedOld, outsideOld]) utimesSync(path, at, at);
		return { root, slots, old: [looseOld, slottedOld, outsideOld], fresh: [looseFresh, slottedFresh, outsideFresh] };
	}

	test("selects by the profile name and by age, loose or inside a slot, and by nothing else", () => {
		const { root, old } = machine();
		const found = sweep({ root, now: Date.now() });
		expect(found.map((candidate) => candidate.path).sort()).toEqual([...old].sort());
		// The bytes are read before anything goes, so a dry run states what a delete would reclaim.
		for (const candidate of found) expect(candidate.bytes).toBeGreaterThan(0);
	});

	test("collects a profile a nested root put inside a slot, and leaves what a person made beside it", () => {
		// The shape #1626 found on the machine: `slot-1/<root>/slot-0/playwright_…`, written when a boot
		// resolved the root inside another launch's window. A one-level walk never saw it, which is how it
		// outlived every gate; the walk descends and the same name-and-age rule collects it.
		const root = scratch("sweep-nested");
		const slots = slotsRoot(root);
		const nested = join(slotDir(slots, 1), basename(slots), "slot-0", `${PROFILE_PREFIX}old`);
		const fresh = join(slotDir(slots, 2), basename(slots), "slot-0", `${PROFILE_PREFIX}fresh`);
		const person = join(slotDir(slots, 2), "chromium-profile");
		for (const path of [nested, fresh, person]) mkdirSync(path, { recursive: true });
		const at = new Date(Date.now() - STALE_AFTER_MS - 60_000);
		utimesSync(nested, at, at);

		const found = sweep({ root, now: Date.now() });

		expect(found.map((candidate) => candidate.path)).toEqual([nested]);
		sweep({ root, now: Date.now(), apply: true });
		expect(readdirSync(join(slotDir(slots, 2), basename(slots), "slot-0"))).toEqual([basename(fresh)]);
		expect(readdirSync(slotDir(slots, 2))).toContain("chromium-profile");
	});

	test("removes only what it selected: the person's Chrome, the experiment and the fresh profiles survive", () => {
		const { root, slots, fresh } = machine();
		const removed = sweep({ root, now: Date.now(), apply: true });
		expect(removed).toHaveLength(3);
		expect(readdirSync(root).sort()).toEqual(
			[basename(slots), "chromium-profile", "measure-run", `${PROFILE_PREFIX}fresh`].sort(),
		);
		for (const path of fresh) expect(readdirSync(path)).toContain("file");
	});

	test("reclaims an artifact directory by the same name and age, loose, slotted and outside", () => {
		// The second name Playwright leaves beside a profile: one directory per launch, removed with the
		// context and left behind by a SIGKILL. 57,604 of them on the machine of 2026-12-11, which is what
		// made `ls` over a slot take seconds (#1627).
		const root = scratch("sweep-artifact-dirs");
		const slots = slotsRoot(root);
		const looseOld = join(root, `${ARTIFACT_PREFIX}old`);
		const looseFresh = join(root, `${ARTIFACT_PREFIX}fresh`);
		const slottedOld = join(slotDir(slots, 0), `${ARTIFACT_PREFIX}old`);
		const slottedFresh = join(slotDir(slots, 1), `${ARTIFACT_PREFIX}fresh`);
		const outsideOld = join(slots, "outside", `${ARTIFACT_PREFIX}old`);
		const fresh = [looseFresh, slottedFresh];
		for (const path of [looseOld, looseFresh, slottedOld, slottedFresh, outsideOld]) {
			mkdirSync(path, { recursive: true });
			writeFileSync(join(path, "file"), "x".repeat(10));
		}
		const at = new Date(Date.now() - STALE_AFTER_MS - 60_000);
		for (const path of [looseOld, slottedOld, outsideOld]) utimesSync(path, at, at);

		const found = sweep({ root, now: Date.now() });

		expect(found.map((candidate) => candidate.path).sort()).toEqual([looseOld, slottedOld, outsideOld].sort());
		expect(found.every((candidate) => candidate.kind === "artifacts")).toBe(true);
		// The bytes are read before anything goes, so a dry run states what a delete would reclaim.
		for (const candidate of found) expect(candidate.bytes).toBeGreaterThan(0);
		sweep({ root, now: Date.now(), apply: true });
		for (const path of fresh) expect(readdirSync(path)).toContain("file");
		expect(readdirSync(slots)).toContain("outside");
	});

	test("records an artifact directory without opening it, so a profile inside one is never seen", () => {
		// The directory is judged by its own name and age and removed whole; what it holds is never
		// inspected, because opening each of the 57,000 the machine held was 8.5 s of every gate, and a
		// profile inside one is not a profile this walk is for.
		const root = scratch("sweep-artifacts-nested");
		const stale = join(root, `${ARTIFACT_PREFIX}abc123`);
		const inside = join(stale, `${PROFILE_PREFIX}old`);
		mkdirSync(inside, { recursive: true });
		const at = new Date(Date.now() - STALE_AFTER_MS - 60_000);
		utimesSync(inside, at, at);
		utimesSync(stale, at, at);

		const found = sweep({ root, now: Date.now() });

		expect(found.map((candidate) => candidate.path)).toEqual([stale]);
		expect(found[0]?.kind).toBe("artifacts");
	});

	test("passes over a slot a live record holds, whatever its debris' age, and reclaims a dead one's", () => {
		// The record outranks the floor, and this is the only combination where the two disagree: a slot
		// still held past the day floor, whose files belong to a run that is writing them. A record that
		// outlived its lease is debris, which is the other half.
		const root = scratch("sweep-held");
		const slots = slotsRoot(root);
		const now = Date.now();
		const held = slotDir(slots, 0);
		const dead = slotDir(slots, 1);
		const heldProfile = join(held, `${PROFILE_PREFIX}old`);
		const heldArtifacts = join(held, `${ARTIFACT_PREFIX}old`);
		const deadProfile = join(dead, `${PROFILE_PREFIX}old`);
		const deadArtifacts = join(dead, `${ARTIFACT_PREFIX}old`);
		for (const path of [heldProfile, heldArtifacts, deadProfile, deadArtifacts]) {
			mkdirSync(path, { recursive: true });
			writeFileSync(join(path, "file"), "x");
		}
		const at = new Date(now - STALE_AFTER_MS - 60_000);
		for (const path of [heldProfile, heldArtifacts, deadProfile, deadArtifacts]) utimesSync(path, at, at);
		const record = (fence: string, tookAt: number): string =>
			`${JSON.stringify({ fence, pid: process.pid, purpose: "browser", tookAt })}\n`;
		writeFileSync(join(held, RECORD_NAME), record("held", now));
		writeFileSync(join(dead, RECORD_NAME), record("dead", now - 24 * 60 * 60_000));

		const found = sweep({ root, now });

		expect(found.map((candidate) => candidate.path).sort()).toEqual([deadArtifacts, deadProfile].sort());
	});

	test("a record's held answer is the death policy read the other way", () => {
		// What the sweep asks the lease, in one place: `deathOf` owns the three reasons and this is the
		// same judgment stated positively, so a second debris kind cannot re-derive liveness its own way.
		const record = { fence: "f", pid: process.pid, purpose: "spawn" as const, tookAt: 1_000 };
		expect(heldRecord(record, { now: 1_000 })).toBe(true);
		expect(heldRecord(record, { now: 1_000 + DEFAULT_BUDGET.leaseTtlMs + 1 })).toBe(false);
	});

	test("reads the temp root once a day rather than once a run, and the record says when", () => {
		// The walk below a slot is bounded; the read of the root itself is not, because a temp directory
		// collects everything. What that read buys is the profile a run before #1622 left loose, which by
		// definition is older than the floor — so a read that found nothing is not owed another until the
		// floor passes, and the caller's record is what makes the next run skip it.
		const { root } = machine();
		const record = join(scratch("sweep-record"), "root-scan.json");
		const now = Date.now();

		expect(sweep({ root, now, seenPath: record })).toHaveLength(3);
		expect(readFileSync(record, "utf8")).toBe(String(now));
		// An hour later the record answers, so only the slotted and `outside/` profiles are found: the
		// loose one sits at the root, and that read is the one skipped.
		expect(sweep({ root, now: now + 60_000, seenPath: record })).toHaveLength(2);
		// Once the floor since that read has passed, the root is owed another and the loose profile is back.
		writeFileSync(record, String(now - STALE_AFTER_MS - 1));
		expect(sweep({ root, now, seenPath: record })).toHaveLength(3);
	});
});

describe("the line a gate prints", () => {
	test("says nothing when there was nothing to reclaim", () => {
		// The happy path of every gate: a quiet run adds no line to a transcript a person reads.
		expect(reclaimLine([])).toBeUndefined();
	});

	test("names the count and the bytes, and no candidate path", () => {
		const line = reclaimLine([
			{ path: "/tmp/playwright_chromiumdev_profile-a", bytes: 6_700_369, kind: "profiles" },
			{ path: "/tmp/playwright_chromiumdev_profile-b", bytes: 1_048_576, kind: "profiles" },
		]);
		expect(line).toBe("reclaimed 2 browser profile(s), 7.4 MB");
	});

	test("counts each kind the sweep reclaimed, and leaves one out when it reclaimed none", () => {
		// A gate's line is read, not parsed: an artifact directory is not a profile and must not be
		// counted as one, and a run that reclaimed only artifacts says only that.
		const profile = { path: "/tmp/playwright_chromiumdev_profile-a", bytes: 524_288, kind: "profiles" as const };
		const artifacts = { path: "/tmp/playwright-artifacts-b", bytes: 524_288, kind: "artifacts" as const };
		expect(reclaimLine([artifacts])).toBe("reclaimed 1 artifact dir(s), 0.5 MB");
		expect(reclaimLine([profile, artifacts])).toBe("reclaimed 1 browser profile(s) and 1 artifact dir(s), 1.0 MB");
	});
});
