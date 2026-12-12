import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tempDir } from "../../../../test/helpers/env.ts";
import { STORE_HEADER } from "./record.ts";
import {
	applyAdd,
	applyClear,
	applyForget,
	applyMerge,
	applyUpdate,
	appendMemoryNote,
	legacyProjectMemoryPath,
	MAX_READ_BYTES,
	MAX_STORE_BYTES,
	mutateMemoryFile,
	readMemoryFile,
} from "./store.ts";

/** Whether this host can create symlinks (unprivileged Windows cannot). */
function probeSymlinks(): boolean {
	const probe = mkdtempSync(join(tmpdir(), "pi-memory-link-"));
	try {
		symlinkSync(join(probe, "target"), join(probe, "link"));
		return true;
	} catch {
		return false;
	} finally {
		rmSync(probe, { recursive: true, force: true });
	}
}

const SYMLINKS = probeSymlinks();

/** A temp directory a file case owns, removed when the case ends. */
function caseDir(): { dir: string; done: () => void } {
	const dir = tempDir("pi-memory-store-");
	return { dir, done: () => rmSync(dir, { recursive: true, force: true }) };
}

describe("store files", () => {
	let dir = "";
	let done = (): void => {};

	beforeEach(() => {
		({ dir, done } = caseDir());
	});

	afterEach(() => {
		done();
	});

	test("readMemoryFile returns empty for a missing file", () => {
		expect(readMemoryFile(join(dir, "memory.md"))).toBe("");
	});

	test("readMemoryFile refuses a file past the read ceiling", () => {
		const path = join(dir, "memory.md");
		writeFileSync(path, Buffer.alloc(MAX_READ_BYTES + 1, "a"));
		expect(() => readMemoryFile(path)).toThrow(/larger than/);
	});

	test.skipIf(!SYMLINKS)("readMemoryFile refuses a symlinked path", () => {
		const target = join(dir, "real.md");
		writeFileSync(target, "- one\n");
		const link = join(dir, "memory.md");
		symlinkSync(target, link);
		expect(() => readMemoryFile(link)).toThrow(/symlinked/);
	});

	test("mutateMemoryFile writes the store and returns the parsed notes", async () => {
		const path = join(dir, "nested", "memory.md");
		const result = await mutateMemoryFile(path, (content) => applyAdd(content, { text: "one" }));
		expect(result.changed).toBe(true);
		expect(result.entries).toEqual([{ text: "one", id: expect.any(String), kind: "fact" }]);
		expect(readFileSync(path, "utf-8")).toContain("- one");
	});

	test("legacyProjectMemoryPath names the store an older build left in the checkout", () => {
		expect(legacyProjectMemoryPath("/work/tree", "/work/repo")).toBe(join("/work/repo", ".pi", "memory.md"));
		expect(legacyProjectMemoryPath("/work/tree")).toBe(join("/work/tree", ".pi", "memory.md"));
	});
});

describe("applyAdd", () => {
	test("creates the v2 header on the first write, then appends", () => {
		const first = applyAdd("", { text: "one" });
		expect(first.changed).toBe(true);
		expect(first.content.startsWith(STORE_HEADER)).toBe(true);
		expect(first.note?.id).toMatch(/^[0-9a-f]{6}$/);
		expect(first.note?.kind).toBe("fact");

		const second = applyAdd(first.content, { text: "two" });
		expect(second.content).toContain("- one");
		expect(second.content).toContain("- two");
	});

	test("preserves prose and is a no-op for a duplicate note", () => {
		const content = "# Notes\nkeep me\n\n- one\n";
		const added = applyAdd(content, { text: "two" });
		expect(added.content).toContain("keep me");

		const duplicate = applyAdd(added.content, { text: "one" });
		expect(duplicate.changed).toBe(false);
		expect(duplicate.content).toBe(added.content);
		expect(duplicate.existing).toBe("one");
	});

	test("is a no-op for a near-duplicate and reports the stored note", () => {
		const content = "- Use tabs\n";
		for (const variant of ["use tabs", "Use tabs.", "USE TABS!!"]) {
			const result = applyAdd(content, { text: variant });
			expect(result.changed).toBe(false);
			expect(result.content).toBe(content);
			expect(result.existing).toBe("Use tabs");
		}
	});

	test("appends a note that merely shares a prefix or stem", () => {
		const content = "- Use tabs\n";
		expect(applyAdd(content, { text: "Use tabs before committing" }).changed).toBe(true);
		expect(applyAdd(content, { text: "Tab width is four" }).changed).toBe(true);
	});

	test("a key that is live supersedes in place, keeping the line and the handle", () => {
		const content =
			"intro\n- trim 2 lines <!-- id: a1b2c3 key: bar-margin kind: fact at: 2026-11-01T00:00:00.000Z -->\n- other\n";
		const result = applyAdd(
			content,
			{ text: "measure at the tip", key: "bar-margin" },
			{ by: "jack", at: "2026-12-04T00:00:00.000Z" },
		);

		expect(result.changed).toBe(true);
		expect(result.superseded).toEqual({ id: "a1b2c3", key: "bar-margin", text: "trim 2 lines" });
		expect(result.note?.id).toBe("a1b2c3");
		expect(result.content).toContain(
			"- measure at the tip <!-- id: a1b2c3 key: bar-margin kind: fact by: jack @ 2026-12-04T00:00:00.000Z -->",
		);
		// Where it stood: a correction does not move, because recall orders by time.
		expect(result.content.split("\n")[1]).toContain("measure at the tip");
	});

	test("superseding an identical value with no new assertion changes nothing", () => {
		const content = "- same <!-- id: a1b2c3 key: k kind: fact -->\n";
		const result = applyAdd(content, { text: "same", key: "k" });
		expect(result.changed).toBe(false);
		expect(result.existing).toBe("same");
		expect(result.superseded).toEqual({ id: "a1b2c3", key: "k", text: "same" });
	});

	test("a status keeps its expiry on a plain supersede, and takes a new one when given", () => {
		const content = "- live <!-- id: a1b2c3 key: s kind: status expires: 2026-12-20T00:00:00.000Z -->\n";
		const kept = applyAdd(content, { text: "live", key: "s", kind: "status" });
		expect(kept.changed).toBe(false);
		const renewed = applyAdd(content, {
			text: "live",
			key: "s",
			kind: "status",
			expires: "2027-01-20T00:00:00.000Z",
		});
		expect(renewed.content).toContain("expires: 2027-01-20T00:00:00.000Z");
	});

	test("a key no note holds creates a keyed record", () => {
		const result = applyAdd("", { text: "bun", key: "test-command", kind: "fact" });
		expect(result.note?.key).toBe("test-command");
		expect(result.content).toContain("key: test-command");
	});
});

describe("applyForget", () => {
	test("removes every exact match and keeps prose", () => {
		const result = applyForget("intro\n- one\n- two\n- one\n", "one");
		expect(result.changed).toBe(true);
		expect(result.content).toContain("intro");
		expect(result.content).toContain("- two");
		expect(result.content).not.toContain("- one");
	});

	test("names a note by its handle or its belief", () => {
		const content = "- keyed <!-- id: a1b2c3 key: bar-margin -->\n- plain\n";
		expect(applyForget(content, "a1b2c3").content).toBe("- plain\n");
		expect(applyForget(content, "bar-margin").content).toBe("- plain\n");
	});

	test("reports no change when nothing matches", () => {
		const content = "- one\n";
		expect(applyForget(content, "missing")).toEqual({ content, changed: false });
	});
});

describe("applyUpdate", () => {
	test("replaces the note where it stands, keeping its marker and handle", () => {
		const content = "intro\n  * old note <!-- id: a1b2c3 -->\n- other\n";
		const result = applyUpdate(content, "old note", { to: "new note" });
		expect(result.content).toBe("intro\n  * new note <!-- id: a1b2c3 -->\n- other\n");
		expect(result.note?.id).toBe("a1b2c3");
	});

	test("a correction refreshes the assertion and keeps the belief", () => {
		const content = "- one <!-- id: a1b2c3 key: k at: 2026-11-01T00:00:00.000Z -->\n";
		const result = applyUpdate(
			content,
			"a1b2c3",
			{ to: "one, corrected" },
			{ by: "jack", at: "2026-12-04T00:00:00.000Z" },
		);
		expect(result.changed).toBe(true);
		expect(result.content).toContain("- one, corrected <!-- id: a1b2c3 key: k by: jack @ 2026-12-04T00:00:00.000Z -->");
	});

	test("reads back a key-led trailer, which a hand-written line rewritten keeps", () => {
		// A line nobody's tool wrote has no handle, so the rewrite writes `key:` first: a trailer led
		// by any field the grammar writes has to be metadata, not the tail of the note.
		const content = "- bar margin <!-- key: bar-margin -->\n";
		const result = applyUpdate(content, "bar-margin", { to: "bar margin is 12%" });

		expect(result.changed).toBe(true);
		expect(result.note?.key).toBe("bar-margin");
		expect(result.content).toBe("- bar margin is 12% <!-- key: bar-margin -->\n");
	});

	test("an update that says the same thing leaves the store alone", () => {
		const content = "- one <!-- id: a1b2c3 -->\n";
		const result = applyUpdate(content, "a1b2c3", { to: "one" });
		expect(result.changed).toBe(false);
		expect(result.content).toBe(content);
	});

	test("a record that stops being a status drops its expiry; one that becomes one takes it", () => {
		const status = "- x <!-- id: a1b2c3 kind: status expires: 2026-12-20T00:00:00.000Z -->\n";
		expect(applyUpdate(status, "a1b2c3", { to: "x", kind: "fact" }).content).not.toContain("expires:");
		const fact = "- x <!-- id: a1b2c3 kind: fact -->\n";
		expect(
			applyUpdate(fact, "a1b2c3", { to: "x", kind: "status", expires: "2027-01-01T00:00:00.000Z" }).content,
		).toContain("expires: 2027-01-01T00:00:00.000Z");
	});

	test("reports no change when nothing matches or the note is unchanged", () => {
		const content = "- one\n";
		expect(applyUpdate(content, "missing", { to: "two" })).toEqual({ content, changed: false });
		expect(applyUpdate(content, "one", { to: "one" }).changed).toBe(false);
	});
});

describe("applyMerge", () => {
	const stored = ["<!-- header -->", "", "- one <!-- id: a1b2c3 key: k -->", "- two", "- three", ""].join("\n");

	test("replaces the first note in place and drops the second", () => {
		const result = applyMerge(stored, "one", "two", "one and two");
		expect(result.changed).toBe(true);
		expect(result.content).toContain("- one and two <!-- id: a1b2c3 key: k -->\n");
		expect(result.content).not.toContain("- two\n");
		expect(result.note?.id).toBe("a1b2c3");
	});

	test("leaves the header, prose, and every other note untouched", () => {
		const result = applyMerge(stored, "two", "three", "two and three");
		expect(result.content.startsWith("<!-- header -->\n\n- one")).toBe(true);
		expect(result.content).toContain("- two and three");
	});

	test("changes nothing when either note is absent, or both names are one note", () => {
		expect(applyMerge(stored, "one", "missing", "merged")).toEqual({ content: stored, changed: false });
		expect(applyMerge(stored, "missing", "one", "merged").changed).toBe(false);
		expect(applyMerge(stored, "one", "one", "merged")).toEqual({ content: stored, changed: false });
	});
});

describe("applyClear", () => {
	test("removes notes but keeps the header", () => {
		const result = applyClear("<!-- keep -->\n\n- one\n- two\n");
		expect(result.changed).toBe(true);
		expect(result.content).toContain("<!-- keep -->");
		expect(result.content).not.toContain("- one");
	});

	test("drops a heading whose whole body it removed", () => {
		const result = applyClear("# Notes\n\n- one\n- two\n\n# Other\n\nprose stays\n");
		expect(result.content).not.toContain("# Notes");
		expect(result.content).toContain("# Other");
		expect(result.content).toContain("prose stays");
	});

	test("reports no change for a store with no notes", () => {
		const content = "<!-- keep -->\n";
		expect(applyClear(content)).toEqual({ content, changed: false });
	});
});

describe("appendMemoryNote", () => {
	let dir = "";
	let done = (): void => {};

	beforeEach(() => {
		({ dir, done } = caseDir());
	});

	afterEach(() => {
		done();
	});

	test("appends one line to an existing store, leaving the bytes before it alone", async () => {
		const path = join(dir, "memory.md");
		const before = `${STORE_HEADER}\n\n- one\n\n\n`;
		writeFileSync(path, before);

		await appendMemoryNote(path, { text: "two" });

		const after = readFileSync(path, "utf-8");
		// Everything that was there is still there, byte for byte, blank lines included.
		expect(after.startsWith(before)).toBe(true);
		expect(after.trimEnd().split("\n").at(-1)).toMatch(/^- two <!-- id: [0-9a-f]{6} kind: fact -->$/);
	});

	test("creates the store with its header on the first write", async () => {
		const path = join(dir, "nested", "memory.md");
		const result = await appendMemoryNote(path, { text: "one" });
		expect(result.entries.map((note) => note.text)).toEqual(["one"]);
		expect(readFileSync(path, "utf-8").startsWith(STORE_HEADER)).toBe(true);
	});

	test("a keyed supersede rewrites the line instead of appending a second one", async () => {
		const path = join(dir, "memory.md");
		await appendMemoryNote(path, { text: "trim 2 lines", key: "bar-margin" });
		const result = await appendMemoryNote(path, { text: "measure at the tip", key: "bar-margin" });

		const lines = readFileSync(path, "utf-8")
			.trimEnd()
			.split("\n")
			.filter((line) => line.startsWith("- "));
		expect(lines).toHaveLength(1);
		expect(lines[0]).toContain("measure at the tip");
		expect(result.superseded?.text).toBe("trim 2 lines");
	});

	test("refuses a store a newer build wrote, before writing anything", async () => {
		const path = join(dir, "memory.md");
		const v3 = "<!-- Pi memory v3: later -->\n- one <!-- id: a1b2c3 -->\n";
		writeFileSync(path, v3);

		await expect(appendMemoryNote(path, { text: "two" })).rejects.toThrow(/version 3/);
		await expect(mutateMemoryFile(path, (content) => applyForget(content, "a1b2c3"))).rejects.toThrow(/version 3/);
		expect(readFileSync(path, "utf-8")).toBe(v3);
	});

	test("refuses a write that would grow the store past its cap", async () => {
		const path = join(dir, "memory.md");
		writeFileSync(path, `${STORE_HEADER}\n\n${"- x\n".repeat(MAX_STORE_BYTES / 4)}`);

		await expect(appendMemoryNote(path, { text: "past the cap" })).rejects.toThrow(/past the/);
	});

	test("upgrades a v1 header when the store is rewritten", async () => {
		const path = join(dir, "memory.md");
		writeFileSync(path, "<!-- Pi memory: one note per bullet; written by the memory tool and /memory -->\n\n- old\n");

		await mutateMemoryFile(path, (content) => applyForget(content, "old"));

		expect(readFileSync(path, "utf-8").startsWith(STORE_HEADER)).toBe(true);
	});
});
