/**
 * The profile a boot leaves, and the window that puts it where its owner says.
 *
 * Two facts, and a case can hold both without starting a browser: a temp-directory window is one
 * launch wide and puts the value back on the way out, and the sweep touches a name and an age and
 * nothing else — a person's Chrome and a `measure-*` experiment beside these survive it.
 */

import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import { PROFILE_PREFIX, withTempDir } from "./capture/profile.ts";
import { STALE_AFTER_MS, sweep } from "./sweep-profiles.ts";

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
			seen.push(tmpdir());
			await gate;
			seen.push(tmpdir());
		});
		const two = withTempDir(second, async () => {
			seen.push(tmpdir());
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
	/** A temp root holding two profiles of different ages, a person's Chrome and an experiment. */
	function machine(): { root: string; old: string; fresh: string } {
		const root = scratch("sweep");
		const old = join(root, `${PROFILE_PREFIX}old`);
		const fresh = join(root, `${PROFILE_PREFIX}fresh`);
		for (const path of [old, fresh, join(root, "chromium-profile"), join(root, "measure-run")]) {
			mkdirSync(path, { recursive: true });
			writeFileSync(join(path, "file"), "x".repeat(10));
		}
		const at = new Date(Date.now() - STALE_AFTER_MS - 60_000);
		utimesSync(old, at, at);
		return { root, old, fresh };
	}

	test("selects by the profile name and by age, and by nothing else", () => {
		const { root, old } = machine();
		const found = sweep({ root, now: Date.now() });
		expect(found.map((candidate) => candidate.path)).toEqual([old]);
		// The bytes are read before anything goes, so a dry run states what a delete would reclaim.
		expect(found[0]?.bytes).toBeGreaterThan(0);
	});

	test("removes only what it selected: the person's Chrome and the experiment survive", () => {
		const { root, fresh } = machine();
		const removed = sweep({ root, now: Date.now(), apply: true });
		expect(removed).toHaveLength(1);
		expect(readdirSync(root).sort()).toEqual(["chromium-profile", "measure-run", `${PROFILE_PREFIX}fresh`]);
		expect(readdirSync(fresh)).toContain("file");
	});
});
