/** The one replicated-record write protocol: lock outcomes, publishing and the rival window. */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import { publishRecord, underBoardLock } from "./record-write.ts";

const ROOT = mkdtempSync(join(tmpdir(), "pi-record-write-"));
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

const NOW = 1_000_000;

describe("under the board's lock", () => {
	test("answers busy without a real wait when the lock stays taken", async () => {
		const locked = await underBoardLock(
			{ dir: join(ROOT, "busy"), lockDir: join(ROOT, "busy-lock") },
			async () => "unused",
			{
				now: () => NOW,
				waitMs: 0,
				create: async () => {
					throw Object.assign(new Error("taken"), { code: "EEXIST" });
				},
			},
		);
		expect(locked).toEqual({ kind: "busy" });
	});

	test("answers failed with the lock's reason", async () => {
		const locked = await underBoardLock(
			{ dir: join(ROOT, "failed"), lockDir: join(ROOT, "failed-lock") },
			async () => "unused",
			{
				now: () => NOW,
				waitMs: 0,
				create: async () => {
					throw Object.assign(new Error("denied"), { code: "EACCES" });
				},
			},
		);
		expect(locked).toEqual({ kind: "failed", why: "denied" });
	});
});

describe("publishing one record", () => {
	test("writes the bytes and proves the landed copy", async () => {
		const target = join(ROOT, "record.json");
		expect(await publishRecord(target, "first\n")).toEqual({ kind: "written" });
		expect(readFileSync(target, "utf-8")).toBe("first\n");
	});

	test("answers conflict when a rival writes over the name before the read back", async () => {
		const target = join(ROOT, "rival.json");
		const outcome = await publishRecord(target, "mine\n", {
			afterWrite: async (path) => {
				writeFileSync(path, "theirs\n");
			},
		});
		expect(outcome).toEqual({ kind: "conflict" });
		expect(readFileSync(target, "utf-8")).toBe("theirs\n");
	});

	test("answers failed when the temp write cannot happen", async () => {
		const outcome = await publishRecord(join(ROOT, "missing-dir", "record.json"), "text\n");
		expect(outcome.kind).toBe("failed");
	});
});
