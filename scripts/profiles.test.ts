/**
 * The profile a boot leaves, and the window that puts it where its owner says.
 *
 * Two facts, and a case can hold both without starting a browser: a temp-directory window is one
 * launch wide and puts the value back on the way out, and the sweep touches a name and an age and
 * nothing else — a person's Chrome and a `measure-*` experiment beside these survive it.
 */

import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import { slotDir, slotsRoot } from "../test/helpers/slots/dir.ts";
import { PROFILE_PREFIX, withTempDir } from "./capture/profile.ts";
import { STALE_AFTER_MS, reclaimLine, sweep } from "./sweep-profiles.ts";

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
});

describe("the line a gate prints", () => {
	test("says nothing when there was nothing to reclaim", () => {
		// The happy path of every gate: a quiet run adds no line to a transcript a person reads.
		expect(reclaimLine([])).toBeUndefined();
	});

	test("names the count and the bytes, and no candidate path", () => {
		const line = reclaimLine([
			{ path: "/tmp/playwright_chromiumdev_profile-a", bytes: 6_700_369 },
			{ path: "/tmp/playwright_chromiumdev_profile-b", bytes: 1_048_576 },
		]);
		expect(line).toBe("reclaimed 2 browser profile(s), 7.4 MB");
	});
});
