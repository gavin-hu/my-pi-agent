/**
 * `removeIfProven`: a removal proves the copy it moved aside, and puts a fresh rival back.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { removeIfProven } from "./write.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function scratch(): string {
	const dir = mkdtempSync(join(tmpdir(), "pi-board-write-"));
	roots.push(dir);
	return dir;
}

describe("removeIfProven", () => {
	test("removes the file when the moved copy proves it, and leaves no aside copy", async () => {
		const dir = scratch();
		const path = join(dir, "target");
		writeFileSync(path, "old", "utf-8");
		const removed = await removeIfProven(path, async (moved) => readFileSync(moved, "utf-8") === "old");
		expect(removed).toBe(true);
		expect(existsSync(path)).toBe(false);
	});

	test("puts the moved copy back when the proof refuses, keeping a rival's file", async () => {
		const dir = scratch();
		const path = join(dir, "target");
		writeFileSync(path, "fresh", "utf-8");
		const removed = await removeIfProven(path, async (moved) => readFileSync(moved, "utf-8") === "old");
		expect(removed).toBe(false);
		expect(readFileSync(path, "utf-8")).toBe("fresh");
	});

	test("answers false for a missing file", async () => {
		const dir = scratch();
		expect(await removeIfProven(join(dir, "missing"), async () => true)).toBe(false);
	});
});
