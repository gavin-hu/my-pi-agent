import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseNoteLines, STORE_HEADER } from "./record.ts";
import {
	appendMemoryNote,
	applyAdd,
	applyClear,
	applyForget,
	applyMerge,
	applyUpdate,
	MAX_READ_BYTES,
	MAX_STORE_BYTES,
	mutateMemoryFile,
	readMemoryFile,
} from "./store.ts";
import type { MemoryNote } from "./types.ts";

let dir = "";

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "pi-memory-store-"));
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

const STAMP = { by: "jack", at: "2026-12-04T12:00:00.000Z" };
const LATER = { by: "gavin", at: "2026-12-05T12:00:00.000Z" };

function firstNote(content: string): MemoryNote | undefined {
	return parseNoteLines(content)[0]?.note;
}

describe("status expiry", () => {
	test("a new status uses its ttl, else the configured default", () => {
		const configured = applyAdd("", { text: "live", kind: "status", statusTtlDays: 30 }, STAMP).content;
		expect(firstNote(configured)?.expires).toBe("2027-01-03T12:00:00.000Z");

		const explicit = applyAdd("", { text: "live", kind: "status", ttlDays: 7, statusTtlDays: 30 }, STAMP).content;
		expect(firstNote(explicit)?.expires).toBe("2026-12-11T12:00:00.000Z");
	});

	test("a non-status note never carries an expiry", () => {
		const content = applyAdd("", { text: "fact", kind: "fact", ttlDays: 7 }, STAMP).content;
		expect(firstNote(content)?.expires).toBeUndefined();
	});

	test("updating a status's text keeps its existing expiry unless a ttl renews it", () => {
		const status = applyAdd("", { text: "s", kind: "status", ttlDays: 90, statusTtlDays: 30 }, STAMP).content;
		const expiry = firstNote(status)?.expires;
		expect(expiry).toBe("2027-03-04T12:00:00.000Z");

		const kept = applyUpdate(status, "s", { to: "s moved" }, LATER).content;
		expect(firstNote(kept)?.expires).toBe(expiry);

		const renewed = applyUpdate(status, "s", { to: "s moved", ttlDays: 5 }, LATER).content;
		expect(firstNote(renewed)?.expires).toBe("2026-12-10T12:00:00.000Z");
	});

	test("a status that becomes a fact drops its expiry and a fact that becomes status gets one", () => {
		const status = applyAdd("", { text: "s", kind: "status", statusTtlDays: 30 }, STAMP).content;
		expect(firstNote(applyUpdate(status, "s", { to: "s", kind: "fact" }, LATER).content)?.expires).toBeUndefined();

		const fact = applyAdd("", { text: "f", kind: "fact" }, STAMP).content;
		const promoted = firstNote(applyUpdate(fact, "f", { to: "f", kind: "status", statusTtlDays: 30 }, LATER).content);
		expect(promoted?.expires).toBe("2027-01-04T12:00:00.000Z");
	});

	test("a keyed supersede of a status keeps its expiry unless a ttl renews it", () => {
		const status = applyAdd("", { text: "s", key: "k", kind: "status", ttlDays: 90, statusTtlDays: 30 }, STAMP).content;
		const expiry = firstNote(status)?.expires;
		expect(firstNote(applyAdd(status, { text: "s moved", key: "k" }, LATER).content)?.expires).toBe(expiry);
		expect(firstNote(applyAdd(status, { text: "s moved", key: "k", ttlDays: 5 }, LATER).content)?.expires).toBe(
			"2026-12-10T12:00:00.000Z",
		);
	});
});

describe("merge and clear", () => {
	test("merge folds two notes into the first and removes the second", () => {
		const content = "- one <!-- id: a1b2c3 -->\n- two <!-- id: d4e5f6 -->\n";
		const result = applyMerge(content, "a1b2c3", "d4e5f6", "one and two", STAMP);
		expect(result.changed).toBe(true);
		expect(parseNoteLines(result.content).map((entry) => entry.note.text)).toEqual(["one and two"]);
	});

	test("merge naming one note by two selectors leaves it in place", () => {
		const content = "- one <!-- id: a1b2c3 key: k -->\n- two <!-- id: d4e5f6 -->\n";
		const result = applyMerge(content, "a1b2c3", "k", "merged", STAMP);
		expect(result.changed).toBe(false);
		expect(result.content).toBe(content);
		expect(parseNoteLines(result.content).map((entry) => entry.note.text)).toEqual(["one", "two"]);
	});

	test("clear removes note bullets and keeps non-bullet prose and headings with prose", () => {
		const content = "# Notes\nintro\n- one\n## Empty\n- two\n## Keep\nkept prose\n";
		const result = applyClear(content);
		expect(result.changed).toBe(true);
		expect(result.content).toBe("# Notes\nintro\n## Keep\nkept prose\n");
	});
});

describe("store files", () => {
	test("append keeps the inode and a duplicate leaves the file alone", async () => {
		const path = join(dir, "nested", "memory.md");
		const first = await appendMemoryNote(path, { text: "one" }, STAMP);
		expect(first.entries.map((note) => note.text)).toEqual(["one"]);
		const before = readFileSync(path, "utf-8");
		const inode = statSync(path).ino;

		const duplicate = await appendMemoryNote(path, { text: "one" }, STAMP);
		expect(duplicate.changed).toBe(false);
		expect(duplicate.entries.map((note) => note.text)).toEqual(["one"]);
		expect(readFileSync(path, "utf-8")).toBe(before);

		const added = await appendMemoryNote(path, { text: "two" }, STAMP);
		expect(added.entries.map((note) => note.text)).toEqual(["one", "two"]);
		if (process.platform !== "win32") expect(statSync(path).ino).toBe(inode);
	});

	test("a rewrite returns the post-write view and forget removes matching notes", async () => {
		const path = join(dir, "memory.md");
		await appendMemoryNote(path, { text: "one" }, STAMP);
		await appendMemoryNote(path, { text: "two" }, STAMP);
		const result = await mutateMemoryFile(path, (content) => applyForget(content, "one"));
		expect(result.changed).toBe(true);
		expect(result.entries.map((note) => note.text)).toEqual(["two"]);
	});

	test("a newer store version is refused before either write path", async () => {
		const path = join(dir, "memory.md");
		const content = "<!-- Pi memory v3: future -->\n- one\n";
		writeFileSync(path, content, "utf-8");
		await expect(appendMemoryNote(path, { text: "two" }, STAMP)).rejects.toThrow(/version 3/);
		await expect(mutateMemoryFile(path, (current) => applyForget(current, "one"))).rejects.toThrow(/version 3/);
		expect(readFileSync(path, "utf-8")).toBe(content);
	});

	test("growth past the write cap is refused while a shrink lands", async () => {
		const path = join(dir, "memory.md");
		const lines = Array.from({ length: 650 }, (_, index) => `- note ${index} ${"x".repeat(400)}`);
		const large = `${lines.join("\n")}\n`;
		expect(Buffer.byteLength(large, "utf-8")).toBeGreaterThan(MAX_STORE_BYTES);
		writeFileSync(path, large, "utf-8");

		await expect(appendMemoryNote(path, { text: "new" }, STAMP)).rejects.toThrow(/past the/);
		const cleared = await mutateMemoryFile(path, applyClear);
		expect(cleared.changed).toBe(true);
		expect(readFileSync(path, "utf-8")).toBe(`${STORE_HEADER}\n`);
	});

	test("a file past the read cap is refused", () => {
		const path = join(dir, "memory.md");
		writeFileSync(path, "x".repeat(MAX_READ_BYTES + 1), "utf-8");
		expect(() => readMemoryFile(path)).toThrow(/larger than/);
	});

	test.skipIf(process.platform === "win32")("a symlinked store is refused for reads and writes", async () => {
		const target = join(dir, "target.md");
		const path = join(dir, "memory.md");
		writeFileSync(target, "- one\n", "utf-8");
		symlinkSync(target, path);
		expect(() => readMemoryFile(path)).toThrow(/symlinked/);
		await expect(mutateMemoryFile(path, applyClear)).rejects.toThrow(/symlinked/);
	});
});
