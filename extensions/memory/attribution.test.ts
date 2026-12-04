/**
 * Who a note says wrote it, and when — and what a note is still matched by.
 *
 * The trailer on the bullet is metadata: the **text** is what a reader reads, and a note is
 * named by its handle, its belief or that text, so `forget` and `update` take what a reader
 * sees. A note from before attribution reads as unattributed with no migration.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { memorySuite, type MemorySuite } from "../../test/helpers/fixtures/memory.ts";
import { DEFAULT_MEMORY_CONFIG } from "./config.ts";
import { memoryHealth } from "./doctor.ts";
import { buildInjection } from "./format.ts";
import { parseNotes } from "./record.ts";
import { createMemoryRuntime, type MemoryRuntime } from "./runtime.ts";
import { applyAdd, applyForget, applyUpdate } from "./store.ts";

const STAMP = { by: "jack", at: "2026-11-18T05:12:00.000Z" };
const LATER = { by: "gavin", at: "2026-11-18T06:30:00.000Z" };
const NOW = Date.parse(STAMP.at);

let suite: MemorySuite;
let runtime: MemoryRuntime;

beforeEach(() => {
	suite = memorySuite();
	runtime = createMemoryRuntime(suite.pi, { now: () => NOW });
});

afterEach(() => {
	runtime.reset();
	suite.dispose();
});

describe("a note's trailer", () => {
	test("carries who, when, and the record's own fields in one comment", () => {
		const result = applyAdd("", { text: "the store keeps the newest notes" }, STAMP);

		expect(result.content).toMatch(
			/^- the store keeps the newest notes <!-- id: [0-9a-f]{6} kind: fact by: jack @ 2026-11-18T05:12:00\.000Z -->$/m,
		);
		expect(parseNotes(result.content)).toEqual([
			{ text: "the store keeps the newest notes", id: expect.any(String), kind: "fact", by: "jack", at: STAMP.at },
		]);
	});

	test("is optional: a note without one reads unattributed, and renders bare", () => {
		expect(parseNotes("- written by hand\n")).toEqual([{ text: "written by hand" }]);
	});

	test("does not join the note's text, so forget takes what a reader read", () => {
		const stored = applyAdd("", { text: "use bun" }, STAMP).content;

		expect(applyForget(stored, "use bun").changed).toBe(true);
		// And the label a list showed is accepted too, since that is the string a model reads.
		expect(applyForget(stored, "[jack] use bun").changed).toBe(true);
		// The whole line is not a name: the trailer is metadata, not text.
		expect(
			applyForget(stored, "use bun <!-- id: a1b2c3 kind: fact by: jack @ 2026-11-18T05:12:00.000Z -->").changed,
		).toBe(false);
	});

	test("is refreshed by a correction, which is the session asserting the new text", () => {
		const stored = applyAdd("", { text: "use tabs" }, STAMP).content;

		const updated = applyUpdate(stored, "use tabs", { to: "use spaces" }, LATER);

		expect(parseNotes(updated.content)).toEqual([
			{ text: "use spaces", id: expect.any(String), kind: "fact", by: "gavin", at: LATER.at },
		]);
	});

	test("is not read out of a note that merely holds a comment opener", () => {
		// The parse is anchored to the end of the line and needs a field it knows, so a note
		// about markdown stays a note.
		const notes = parseNotes(
			"- a note with <!-- an html comment --> inside\n- one that ends with <!-- not a trailer -->\n",
		);

		expect(notes).toEqual([
			{ text: "a note with <!-- an html comment --> inside" },
			{ text: "one that ends with <!-- not a trailer -->" },
		]);
	});

	test("is not written by a read", () => {
		suite.write("project", "- plain\n- [not a label] text <!-- by: jack @ 2026-11-18T05:12:00.000Z -->\n");
		const before = readFileSync(suite.projectPath, "utf-8");

		expect(parseNotes(before).length).toBe(2);
		expect(readFileSync(suite.projectPath, "utf-8")).toBe(before);
	});
});

describe("a session's label", () => {
	test("is what its writes are stamped with, under the injected clock", async () => {
		runtime.setActor("jack");
		await runtime.load(suite.cwd, true);

		await runtime.add("project", { text: "learned in this session" });

		expect(suite.read("project")).toContain("by: jack @ 2026-11-18T05:12:00.000Z");
		expect(runtime.entries().project[0]).toMatchObject({ by: "jack", at: STAMP.at });
	});

	test("stamps no name when nothing resolved one, rather than inventing it", async () => {
		runtime.setActor(Promise.resolve(undefined));
		await runtime.load(suite.cwd, true);

		await runtime.add("project", { text: "nobody is named on this" });

		// The moment is still written — recall orders by it — but no label is.
		expect(suite.read("project")).toContain("<!-- id: ");
		expect(suite.read("project")).not.toContain("by:");
		expect(runtime.entries().project[0]?.by).toBeUndefined();
	});

	test("survives a promise that rejects, writing an unattributed note", async () => {
		runtime.setActor(Promise.reject(new Error("no bus here")).catch(() => undefined));
		await runtime.load(suite.cwd, true);

		await runtime.add("project", { text: "still a note" });

		expect(runtime.entries().project.map((note) => note.text)).toEqual(["still a note"]);
	});

	test("is what the injected body names, so a peer's assertion is visible", async () => {
		suite.write(
			"project",
			"- a worktree shares its checkout's store <!-- id: a1b2c3 by: jack @ 2026-11-18T05:12:00.000Z -->\n- an old note\n",
		);

		const injected = buildInjection(
			{ project: parseNotes(suite.read("project")), global: [] },
			{
				maxBytes: 8192,
				now: NOW,
			},
		);

		expect(injected).toContain("- [a1b2c3] a worktree shares its checkout's store · jack");
		expect(injected).toContain("- an old note");
	});

	test("hands out copies, so a caller cannot edit the trailer in the cache", async () => {
		runtime.setActor("jack");
		await runtime.load(suite.cwd, true);
		await runtime.add("project", { text: "a fact" });

		const handed = runtime.entries();
		const first = handed.project[0];
		if (first) first.by = "someone else";

		expect(runtime.entries().project[0]?.by).toBe("jack");
	});

	test("is what the doctor counts, most first and the unattributed last", async () => {
		suite.write(
			"project",
			[
				"- first <!-- by: gavin @ 2026-11-18T05:00:00.000Z -->",
				"- second <!-- by: gavin @ 2026-11-18T05:01:00.000Z -->",
				"- third <!-- by: jack @ 2026-11-18T05:02:00.000Z -->",
				"- by hand",
				"",
			].join("\n"),
		);
		await runtime.load(suite.cwd, true);
		const paths = runtime.paths();
		if (!paths) throw new Error("the session did not resolve its stores");

		const health = memoryHealth({
			entries: runtime.entries(),
			sizes: runtime.sizes(),
			paths,
			trusted: true,
			config: DEFAULT_MEMORY_CONFIG,
			now: NOW,
		});

		expect(health.authors).toEqual([
			{ by: "gavin", notes: 2 },
			{ by: "jack", notes: 1 },
			{ by: "unattributed", notes: 1 },
		]);
	});
});
