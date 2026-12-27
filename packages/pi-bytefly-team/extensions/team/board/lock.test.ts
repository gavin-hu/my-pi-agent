/**
 * The board's one write lock: exclusive create, token release, stale takeover and the prove-then-remove
 * race. Every case runs against a real temp directory, because the property is the filesystem's.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { lockBoard, lockPathFor, RECORD_LOCK_NAME } from "./lock.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function scratch(): string {
	const dir = mkdtempSync(join(tmpdir(), "pi-board-lock-"));
	roots.push(dir);
	return dir;
}

function tokenAt(path: string): string | undefined {
	try {
		const parsed = JSON.parse(readFileSync(path, "utf-8")) as { token?: unknown };
		return typeof parsed.token === "string" ? parsed.token : undefined;
	} catch {
		return undefined;
	}
}

describe("the board write lock", () => {
	test("is one name in the lock directory, created exclusively", async () => {
		const dir = scratch();
		expect(lockPathFor(dir)).toBe(join(dir, RECORD_LOCK_NAME));
		const first = await lockBoard(dir, { waitMs: 0 });
		expect(first).toBeDefined();
		expect(existsSync(lockPathFor(dir))).toBe(true);
		// A second live writer gets nothing when the wait is spent, and writes no second file.
		const second = await lockBoard(dir, { waitMs: 0 });
		expect(second).toBeUndefined();
		await first?.release();
		expect(existsSync(lockPathFor(dir))).toBe(false);
	});

	test("releasing with a stale token leaves a rival's fresh lock in place", async () => {
		const dir = scratch();
		const path = lockPathFor(dir);
		const first = await lockBoard(dir, { waitMs: 0 });
		expect(first).toBeDefined();
		// Make the first lock look abandoned, so the next acquisition takes it over.
		utimesSync(path, new Date(0), new Date(0));
		const second = await lockBoard(dir, { waitMs: 0, now: () => 1_000_000 });
		expect(second).toBeDefined();
		const heldToken = tokenAt(path);
		expect(heldToken).toBeDefined();
		await first?.release();
		// The old holder's release must not remove the file the rival now owns.
		expect(tokenAt(path)).toBe(heldToken);
		await second?.release();
		expect(existsSync(path)).toBe(false);
	});

	test("waits with backoff until a holder releases, then acquires", async () => {
		const dir = scratch();
		let held = true;
		const delays: number[] = [];
		let clock = 1_000;
		const lock = await lockBoard(dir, {
			waitMs: 100,
			now: () => clock,
			create: async (path, text) => {
				if (held) throw Object.assign(new Error("busy"), { code: "EEXIST" });
				await writeFile(path, text, { encoding: "utf-8", flag: "wx", mode: 0o600 });
			},
			sleep: async (ms) => {
				delays.push(ms);
				clock += ms;
				held = false;
			},
		});
		expect(lock).toBeDefined();
		expect(delays).toEqual([2]);
		await lock?.release();
	});

	test("backs off 2, 4, 8 ms while a rival holds the name, and treats EPERM as contention", async () => {
		const dir = scratch();
		const delays: number[] = [];
		let clock = 1_000;
		let attempts = 0;
		const lock = await lockBoard(dir, {
			waitMs: 100,
			now: () => clock,
			create: async (path, text) => {
				attempts += 1;
				if (attempts <= 3) throw Object.assign(new Error("busy"), { code: "EPERM" });
				await writeFile(path, text, { encoding: "utf-8", flag: "wx", mode: 0o600 });
			},
			sleep: async (ms) => {
				delays.push(ms);
				clock += ms;
			},
		});
		expect(lock).toBeDefined();
		expect(delays).toEqual([2, 4, 8]);
		await lock?.release();
	});

	test("takes over an abandoned lock and leaves it alone when the moved copy proves fresh", async () => {
		const dir = scratch();
		const path = lockPathFor(dir);
		const acquired = await lockBoard(dir, { waitMs: 0, now: () => 1_000_000 });
		expect(acquired).toBeDefined();
		await acquired?.release();
		// Write an old-looking lock, then let a rival replace it between the stat and the removal.
		const stale = JSON.stringify({ pid: 1, token: "stale" });
		writeFileSync(path, stale, "utf-8");
		utimesSync(path, new Date(0), new Date(0));
		const rival = JSON.stringify({ pid: 2, token: "rival" });
		const result = await lockBoard(path ? dir : dir, {
			waitMs: 0,
			now: () => 1_000_000,
			beforeTakeOver: async (target) => {
				writeFileSync(target, rival, "utf-8");
			},
		});
		// The fresh rival is restored, and the acquisition gives up at its spent wait.
		expect(result).toBeUndefined();
		expect(readFileSync(path, "utf-8")).toBe(rival);
	});
});
