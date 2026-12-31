import { describe, expect, test } from "bun:test";
import {
	ageOf,
	STORE_HEADER,
	daysUntil,
	duplicateKey,
	expiresAt,
	findNote,
	idsOf,
	isExpired,
	isNoteLine,
	mintId,
	newerStoreError,
	noteHandle,
	noteIsNamed,
	noteLine,
	noteProblems,
	parseNote,
	parseNoteLines,
	readVersion,
} from "./record.ts";
import {
	MAX_ENTRY_CHARS,
	MAX_KEY_CHARS,
	MAX_TTL_DAYS,
	normalizeKey,
	normalizeKind,
	normalizeTtl,
	slugKey,
} from "./schema.ts";
import type { MemoryNote } from "./types.ts";

/** A moment every age and expiry case reads against. */
const NOW = Date.parse("2026-12-04T12:00:00.000Z");

const v1Header = "<!-- Pi memory: one note per bullet; written by the memory tool and /memory -->";

function notesOf(content: string): MemoryNote[] {
	return parseNoteLines(content).map((entry) => entry.note);
}

describe("parseNote", () => {
	test("reads a bullet as its text and ignores every other line", () => {
		expect(parseNote("- first")).toEqual({ text: "first" });
		expect(parseNote("  * second")).toEqual({ text: "second" });
		expect(parseNote("# Notes")).toBeUndefined();
		expect(parseNote("some prose")).toBeUndefined();
		expect(parseNote("-   ")).toBeUndefined();
	});

	test("sanitizes control characters out of the text", () => {
		expect(parseNote("- a\u001b[31mred")?.text).toBe("a [31mred");
	});

	test("reads the fields a trailer carries", () => {
		const line =
			"- Run tests with bun <!-- id: a1b2c3 key: test-command kind: policy expires: 2026-12-20T00:00:00.000Z by: jack @ 2026-11-18T05:12:00.000Z -->";
		expect(parseNote(line)).toEqual({
			text: "Run tests with bun",
			id: "a1b2c3",
			key: "test-command",
			kind: "policy",
			expires: "2026-12-20T00:00:00.000Z",
			by: "jack",
			at: "2026-11-18T05:12:00.000Z",
		});
	});

	test("reads a line an older build wrote: a by/at trailer and nothing else", () => {
		expect(parseNote("- old fact <!-- by: jack @ 2026-11-18T05:12:00.000Z -->")).toEqual({
			text: "old fact",
			by: "jack",
			at: "2026-11-18T05:12:00.000Z",
		});
		// A v1 note has no handle, no belief and no kind: it reads as a fact when recall asks.
		expect(parseNote("- bare")?.id).toBeUndefined();
	});

	test("reads the trailer behind a run of unclosed openers the note itself quotes", () => {
		// The store's own line: a note about the plan ledger's openers, written at 423 characters and
		// read as 506 with id, key, kind and at dropped until the trailer was found from the right.
		const prose =
			'A plan\'s ledger frame has two openers since #1298: the writer emits `<!-- __PLAN_LEDGER__` (the hole shape a body may not spell), and the reader still accepts the legacy `<!-- plan-ledger: …` opener every stored plan carries. The legacy one nests its JSON inside a second `<!--`, so a slice from the opener must skip that one fixed nested opener — the brace hunt (`lastIndexOf("{")`) is gone, not replaced by a quieter one.';
		const line = `- ${prose} <!-- id: 0b5de3 key: plan-ledger-frame kind: fact at: 2026-12-04T15:21:46.692Z -->`;
		const note = parseNote(line);

		expect(note).toEqual({
			text: prose,
			id: "0b5de3",
			key: "plan-ledger-frame",
			kind: "fact",
			at: "2026-12-04T15:21:46.692Z",
		});
		// The line a writer produced is the line a reader reproduces: no migration, no rewrite.
		expect(noteLine(note!)).toBe(line);
		expect(note!.text.length).toBe(423);
	});

	test("keeps a comment that is prose, and a by: trailer with no label, as text", () => {
		expect(parseNote("- a note <!-- not a trailer -->")?.text).toBe("a note <!-- not a trailer -->");
		expect(parseNote("- a note <!-- by: @ 2026-11-18T05:12:00.000Z -->")?.text).toBe(
			"a note <!-- by: @ 2026-11-18T05:12:00.000Z -->",
		);
	});
});

describe("notation", () => {
	test("noteLine writes the fields it has, in one trailer", () => {
		const note: MemoryNote = {
			text: "Run tests with bun",
			id: "a1b2c3",
			key: "test-command",
			kind: "status",
			expires: "2026-12-20T00:00:00.000Z",
			by: "jack",
			at: "2026-11-18T05:12:00.000Z",
		};
		expect(noteLine(note)).toBe(
			"- Run tests with bun <!-- id: a1b2c3 key: test-command kind: status expires: 2026-12-20T00:00:00.000Z by: jack @ 2026-11-18T05:12:00.000Z -->",
		);
	});

	test("a note with no fields is a bare bullet, and a marker is kept", () => {
		expect(noteLine({ text: "bare" })).toBe("- bare");
		expect(noteLine({ text: "kept", id: "a1b2c3" }, "  * ")).toBe("  * kept <!-- id: a1b2c3 -->");
	});

	test("writes an unattributed note's moment alone", () => {
		expect(noteLine({ text: "mine", at: "2026-11-18T05:12:00.000Z" })).toBe(
			"- mine <!-- at: 2026-11-18T05:12:00.000Z -->",
		);
	});

	test("round-trips every field it writes", () => {
		const note: MemoryNote = {
			text: "x",
			id: "a1b2c3",
			key: "k",
			kind: "fact",
			by: "jack",
			at: "2026-11-18T05:12:00.000Z",
		};
		expect(parseNote(noteLine(note))).toEqual(note);
	});

	test("noteHandle brackets a handle and leaves a bare note alone", () => {
		expect(noteHandle({ text: "x", id: "a1b2c3" })).toBe("[a1b2c3] x");
		expect(noteHandle({ text: "x" })).toBe("x");
	});

	test("isNoteLine answers for a bullet, whatever lists it", () => {
		expect(isNoteLine("- one")).toBe(true);
		expect(isNoteLine("\t* two")).toBe(true);
		expect(isNoteLine("# heading")).toBe(false);
	});
});

describe("naming", () => {
	const store = notesOf(["- plain", "- keyed <!-- id: a1b2c3 key: bar-margin -->", "- bar-margin"].join("\n"));

	test("findNote takes the handle, then the belief, then the text", () => {
		expect(findNote(store, "a1b2c3")?.text).toBe("keyed");
		expect(findNote(store, "bar-margin")?.id).toBe("a1b2c3");
		expect(findNote(store, "plain")?.text).toBe("plain");
		expect(findNote(store, "missing")).toBeUndefined();
	});

	test("noteIsNamed answers for the label a reader sees too", () => {
		expect(noteIsNamed({ text: "x", by: "jack" }, "[jack] x")).toBe(true);
		expect(noteIsNamed({ text: "x", by: "jack" }, "x")).toBe(true);
		expect(noteIsNamed({ text: "x", key: "k" }, "k")).toBe(true);
	});
});

describe("identity", () => {
	test("mintId is six lower-case hex and never repeats a taken one", () => {
		const id = mintId(new Set());
		expect(id).toMatch(/^[0-9a-f]{6}$/);
		const taken = new Set(Array.from({ length: 8 }, () => mintId(new Set())));
		expect(mintId(taken)).not.toBe([...taken][0]);
	});

	test("idsOf collects the handles a store already uses", () => {
		expect([...idsOf(notesOf("- a <!-- id: a1b2c3 -->\n- b"))]).toEqual(["a1b2c3"]);
	});

	test("a key is slugged, and one that holds nothing is refused", () => {
		expect(slugKey("Test Command")).toBe("test-command");
		expect(slugKey("  --landing  gate-- ")).toBe("landing-gate");
		expect(slugKey("!!!")).toBeUndefined();
		expect(slugKey("x".repeat(MAX_KEY_CHARS + 10))?.length).toBe(MAX_KEY_CHARS);
	});

	test("normalizeKey slugs, refuses an over-long or empty key", () => {
		expect(normalizeKey("Test  Command")).toBe("test-command");
		expect(normalizeKey(undefined)).toBeUndefined();
		expect(() => normalizeKey("x".repeat(MAX_KEY_CHARS + 1))).toThrow(/key is/);
		expect(() => normalizeKey("!!!")).toThrow(/at least one letter/);
	});

	test("normalizeKind accepts the three and refuses anything else", () => {
		expect(normalizeKind(" POLICY ")).toBe("policy");
		expect(normalizeKind(undefined)).toBeUndefined();
		expect(() => normalizeKind("status-ish")).toThrow(/kind must be one of/);
	});

	test("normalizeTtl takes whole days inside the range", () => {
		expect(normalizeTtl(7)).toBe(7);
		expect(normalizeTtl(undefined)).toBeUndefined();
		expect(() => normalizeTtl(0)).toThrow(/between 1 and/);
		expect(() => normalizeTtl(MAX_TTL_DAYS + 1)).toThrow(/between 1 and/);
		expect(() => normalizeTtl(1.5)).toThrow(/whole number/);
	});
});

describe("duplicateKey", () => {
	test("folds case, whitespace, and trailing punctuation only", () => {
		expect(duplicateKey("Use  Tabs.")).toBe(duplicateKey("use tabs"));
		expect(duplicateKey("one, two")).not.toBe(duplicateKey("one two"));
	});
});

describe("problems", () => {
	test("names an over-cap note with the line it sits on", () => {
		const content = ["# Notes", "- short", `- ${"x".repeat(MAX_ENTRY_CHARS + 1)}`].join("\n");
		const found = noteProblems(parseNoteLines(content), MAX_ENTRY_CHARS);
		expect(found).toHaveLength(1);
		expect(found[0]?.line).toBe(3);
		expect(found[0]?.length).toBe(MAX_ENTRY_CHARS + 1);
	});

	test("accepts a note exactly at the cap", () => {
		expect(noteProblems(parseNoteLines(`- ${"x".repeat(MAX_ENTRY_CHARS)}`), MAX_ENTRY_CHARS)).toEqual([]);
	});
});

describe("version", () => {
	test("reads a v2 header, a v1 header, and an unheadered store as 1", () => {
		expect(readVersion(`${STORE_HEADER}\n\n- one\n`)).toBe(2);
		expect(readVersion(`${v1Header}\n\n- one\n`)).toBe(1);
		expect(readVersion("- one\n")).toBe(1);
	});

	test("reads a newer store as its number, so a write can refuse it", () => {
		expect(readVersion("<!-- Pi memory v3: later -->\n- one\n")).toBe(3);
		expect(newerStoreError(3, "/tmp/memory.md").message).toMatch(/version 3, which this build does not write/);
	});
});

describe("time", () => {
	test("expiresAt adds the days to the assertion", () => {
		const expires = expiresAt("2026-12-01T00:00:00.000Z", 30);
		expect(expires).toBe("2026-12-31T00:00:00.000Z");
	});

	test("expiresAt refuses a moment that is not an instant", () => {
		expect(() => expiresAt("yesterday", 7)).toThrow(/not an instant/);
	});

	test("isExpired and daysUntil read the expiry against now", () => {
		const live: MemoryNote = { text: "x", expires: "2026-12-10T12:00:00.000Z" };
		expect(isExpired(live, NOW)).toBe(false);
		expect(daysUntil(live, NOW)).toBe(6);
		expect(isExpired(live, Date.parse("2026-12-11T00:00:00.000Z"))).toBe(true);
		expect(daysUntil({ text: "x" }, NOW)).toBeUndefined();
		expect(isExpired({ text: "x" }, NOW)).toBe(false);
	});

	test("ageOf reads the shortest unit that fits", () => {
		const age = (at: string): string | undefined => ageOf({ text: "x", at }, NOW);
		expect(age("2026-12-04T11:58:00.000Z")).toBe("2m");
		expect(age("2026-12-04T06:00:00.000Z")).toBe("6h");
		expect(age("2026-11-30T12:00:00.000Z")).toBe("4d");
		expect(age("2026-11-14T12:00:00.000Z")).toBe("2w");
		expect(age("2026-09-04T12:00:00.000Z")).toBe("3mo");
		expect(age("2024-12-04T12:00:00.000Z")).toBe("2y");
	});

	test("a note with no moment, or one from the future, has no age", () => {
		expect(ageOf({ text: "x" }, NOW)).toBeUndefined();
		expect(ageOf({ text: "x", at: "2027-01-01T00:00:00.000Z" }, NOW)).toBeUndefined();
	});
});
