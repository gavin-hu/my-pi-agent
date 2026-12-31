import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openJobLog, trimWindow } from "./logs.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "bytefly-job-logs-"));
	mkdirSync(dir, { recursive: true });
	roots.push(dir);
	return dir;
}

describe("job log trim and tail", () => {
	test("keeps half of the cap as the trim window", () => {
		expect(trimWindow(0)).toBe(0);
		expect(trimWindow(1)).toBe(0);
		expect(trimWindow(100)).toBe(50);
	});

	test("trims the live segment into log.1 and reads across both segments", async () => {
		const dir = tempDir();
		const log = openJobLog(dir, () => 20);
		try {
			writeSync(log.fd, "a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\n");
			expect(await log.tail(2)).toEqual({ lines: ["j", "k"], more: true });
			expect(await log.trim()).toBe(10);
			expect(log.trimmed()).toBe(true);
			expect(await log.trim()).toBe(0);
			expect(await log.tail(3)).toEqual({ lines: ["i", "j", "k"], more: true });

			writeSync(log.fd, "z\n");
			expect(await log.tail(2)).toEqual({ lines: ["k", "z"], more: true });
		} finally {
			log.close();
		}
	});
});
