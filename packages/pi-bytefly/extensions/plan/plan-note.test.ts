/**
 * Plan notes: the one list a page writes, and the sections it may name.
 *
 * The list is the ledger's `notes` key, so what these cases pin beyond the round trip is the rule the
 * record adds: a note names a section the plan actually holds (in this build's title or one a stored
 * plan kept), and it names nothing else — no author, no row, no line. The page posts the whole list on
 * every save, so the save replaces it, which is the case a delete depends on and the one a merge would
 * get wrong. And the plan's revision and approval do not move: a note is not an edit.
 */

import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import { tempDir, useEnv } from "../../../../test/helpers/env.ts";
import { planDeferred, planRepoPi, sealedPlan } from "../../../../test/helpers/fixtures/plan.ts";
import { pageRevision } from "./doc/digest.ts";
import { readPlanDocument } from "./doc/projections.ts";
import { MAX_NOTE_LENGTH, MAX_NOTES, coerceNotes } from "./ledger.ts";
import { briefNotes } from "./doc/notes.ts";
import { NoteRefused, carryNotes, withPlanNotes } from "./plan-note.ts";
import { createPlanStore } from "./plans.ts";

/** One agent directory for this file: plans live outside the project, so a test must not write the real one. */
const AGENT = tempDir("pi-plan-note-agent-");
let scoped: { restore: () => void } | undefined;
beforeEach(() => {
	scoped = useEnv({ PI_CODING_AGENT_DIR: AGENT });
});
afterEach(() => {
	scoped?.restore();
	scoped = undefined;
});
afterAll(() => {
	rmSync(AGENT, { recursive: true, force: true });
});

/** A body holding every section a note can be filed under, in the order a plan reads. */
const BODY = [
	"# Add rate limiting",
	"",
	"## Goal",
	"",
	"The API answers 429.",
	"",
	"## Context",
	"",
	"— files: ~ src/limit.ts",
	"",
	"## Rules",
	"",
	"— none: no invariant moves",
	"",
	"## Contracts",
	"",
	"— none: no interface moves",
	"",
	"## Risks",
	"",
	"- a burst — guard: the ten-pass case",
	"",
	"## Verification",
	"",
	"— keeps: ten pass → ten still pass",
	"",
	"- [ ] Ten pass — run: `bun test test/limit.test.ts`",
	"",
	"## Steps",
	"",
	"1. Add the bucket — gate: `bun test test/limit.test.ts`",
	"",
	"## Files",
	"",
	"- ~ src/limit.ts",
].join("\n");

/** The plan the body makes once a ledger closes it: what the plan tool writes, and this build reads. */
const composed = (body = BODY): string => sealedPlan(body);

/** The notes one page states: one quoting the claim, and one on a section with no words of its own. */
const NOTES = [
	{
		at: "2026-12-09T10:00:00.000Z",
		section: "outcome",
		quote: "The API answers 429.",
		text: "say what it answers with a burst",
	},
	{ at: "2026-12-09T10:01:00.000Z", section: "risks", text: "name the ceiling" },
];

/** A plan written by the store, so the whole path is what is under test. */
async function storedPlan(): Promise<{
	root: string;
	store: ReturnType<typeof createPlanStore>;
	path: string;
	relative: string;
}> {
	const root = tempDir("pi-plan-note-");
	const store = createPlanStore(planRepoPi(root), { deferred: planDeferred() });
	const file = await store.write(root, { title: "Add rate limiting", content: composed() });
	return { root, store, relative: file.relativePath, path: file.path };
}

describe("a note on a section", () => {
	test("lands in the ledger under the section it names, with its quote and its instant", () => {
		const read = readPlanDocument(withPlanNotes(composed(), NOTES));
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.notes).toEqual(NOTES);
	});

	test("a note on a section the body spells the old way is refused, naming the heading to write", () => {
		// The step list was `## Approach` before `## Steps`, and the table now knows one heading per
		// section: a stored file that still says the old one does not hold `steps`, so the note is
		// refused where it is filed rather than hung on a heading no reader ranks.
		const stored = composed().replace("## Steps", "## Approach");
		expect(() =>
			withPlanNotes(stored, [{ at: "2026-12-09T10:02:00.000Z", section: "steps", text: "split the second step" }]),
		).toThrow(/no `## Steps`/);
	});

	test("leaves the revision where it was, because a note is not an edit", async () => {
		const { store, root, relative } = await storedPlan();
		const file = await store.read(root, relative);
		expect(file).toBeDefined();
		if (!file) return;
		expect(pageRevision(withPlanNotes(file.content, NOTES))).toBe(pageRevision(file.content));
	});

	test("the list is the page's: a note it stops listing is gone, which is what a delete is", () => {
		const listed = withPlanNotes(composed(), NOTES);
		const deleted = readPlanDocument(withPlanNotes(listed, [NOTES[1]]));
		expect(deleted.ok).toBe(true);
		if (!deleted.ok) return;
		expect(deleted.document.notes.map((note) => note.text)).toEqual([NOTES[1]?.text]);
	});

	test("keeps the settlement a note already carries", () => {
		const settled = [{ ...NOTES[0], at: "2026-12-09T10:00:00.000Z", resolved: true }];
		const read = readPlanDocument(withPlanNotes(composed(), settled));
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.notes[0]?.resolved).toBe(true);
	});
});

describe("a note through a rewrite", () => {
	test("carries a note whose section survives, and drops one whose section the rewrite deleted", () => {
		const noted = withPlanNotes(composed(), NOTES);
		const rewritten = composed(BODY.replace("## Risks\n\n- a burst — guard: the ten-pass case\n\n", ""));
		const read = readPlanDocument(carryNotes(noted, rewritten));
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.notes.map((note) => note.section)).toEqual(["outcome"]);
	});

	test("a plan with no notes is the rewrite itself, byte for byte", () => {
		const next = composed(BODY.replace("The API answers 429.", "The API answers 429 with a budget."));
		expect(carryNotes(composed(), next)).toBe(next);
	});
});

describe("a note the plan cannot show", () => {
	test("a name that is not a section is refused by the ids a note may carry", () => {
		expect(() => withPlanNotes(composed(), [{ at: "2026-12-09T10:00:00.000Z", section: "design", text: "x" }])).toThrow(
			NoteRefused,
		);
	});

	test("a section the body does not hold is refused, rather than stored where nothing draws it", () => {
		const missing = composed(BODY.replace("## Risks", "## Something Else"));
		expect(() => withPlanNotes(missing, [{ at: "2026-12-09T10:00:00.000Z", section: "risks", text: "x" }])).toThrow(
			NoteRefused,
		);
	});

	test("a note with no words is refused", () => {
		expect(() =>
			withPlanNotes(composed(), [{ at: "2026-12-09T10:00:00.000Z", section: "outcome", text: "  " }]),
		).toThrow(NoteRefused);
	});

	test("a refused note leaves the file exactly as it was", async () => {
		const { store, root, relative, path } = await storedPlan();
		const before = readFileSync(path, "utf-8");
		await expect(
			store.saveFeedback(root, relative, [{ at: "2026-12-09T10:00:00.000Z", section: "design", text: "x" }]),
		).rejects.toBeInstanceOf(NoteRefused);
		expect(readFileSync(path, "utf-8")).toBe(before);
	});
});

describe("what one request may carry", () => {
	test("an absent key is a page that wrote none", () => {
		expect(coerceNotes(undefined)).toEqual([]);
		expect(coerceNotes([])).toEqual([]);
	});

	test("an empty quote is a note on the section, so it is dropped rather than stored", () => {
		expect(coerceNotes([{ at: "2026-12-09T10:00:00.000Z", section: "outcome", quote: "", text: "x" }])).toEqual([
			{ at: "2026-12-09T10:00:00.000Z", section: "outcome", text: "x" },
		]);
	});

	test("a list that is not a list, or is past the cap, is malformed", () => {
		expect(coerceNotes({ notes: [] })).toBeUndefined();
		const many = Array.from({ length: MAX_NOTES + 1 }, (_, at) => ({
			at: "2026-12-09T10:00:00.000Z",
			section: "outcome",
			text: `n${at}`,
		}));
		expect(coerceNotes(many)).toBeUndefined();
	});

	test("one entry's own faults are malformed: no instant, no section, no words, a quote too long", () => {
		const base = { at: "2026-12-09T10:00:00.000Z", section: "outcome", text: "x" };
		expect(coerceNotes([{ ...base, at: "yesterday" }])).toBeUndefined();
		expect(coerceNotes([{ ...base, section: "" }])).toBeUndefined();
		expect(coerceNotes([{ ...base, text: "   " }])).toBeUndefined();
		expect(coerceNotes([{ ...base, text: "x".repeat(MAX_NOTE_LENGTH + 1) }])).toBeUndefined();
		expect(coerceNotes([{ ...base, quote: "x".repeat(501) }])).toBeUndefined();
		expect(coerceNotes([{ ...base, resolved: "yes" }])).toBeUndefined();
	});

	test("a page's intent, scope and outcome survive the save, and an unknown one is malformed", () => {
		const base = { at: "2026-12-09T10:00:00.000Z", section: "outcome", text: "x" };
		expect(
			coerceNotes([{ ...base, intent: "refine", scope: "section", outcome: { state: "applied", rev: "rev-3" } }]),
		).toEqual([{ ...base, intent: "refine", scope: "section", outcome: { state: "applied", rev: "rev-3" } }]);
		expect(coerceNotes([{ ...base, intent: "demand" }])).toBeUndefined();
		expect(coerceNotes([{ ...base, scope: "paragraph" }])).toBeUndefined();
		expect(coerceNotes([{ ...base, outcome: { state: "forgotten" } }])).toBeUndefined();
		expect(coerceNotes([{ ...base, outcome: "applied" }])).toBeUndefined();
		expect(coerceNotes([{ ...base, outcome: { state: "declined", rev: "" } }])).toBeUndefined();
	});
});

describe("the notes a model reads", () => {
	test("are grouped by the plan's section order, each named by its instant, quoting and marking a settlement", () => {
		const summary = briefNotes([
			{ at: "2026-12-09T10:01:00.000Z", section: "risks", text: "name the ceiling" },
			{ ...NOTES[0], at: "2026-12-09T10:00:00.000Z", resolved: true },
		]);
		expect(summary).toBe(
			[
				"## Goal",
				"2026-12-09T10:00:00.000Z \u201cThe API answers 429.\u201d \u2014 say what it answers with a burst (resolved)",
				"## Risks",
				"2026-12-09T10:01:00.000Z name the ceiling",
			].join("\n"),
		);
	});

	test("a plain note's line is its instant and its words, and a key nothing marks is left out", () => {
		// The instant is the name an answer uses, not a number: `answers` matches on exactly these
		// characters, so the line a model reads and the claim it writes are the same string.
		const before = [{ at: "2026-12-09T10:00:00.000Z", section: "outcome", text: "name the ceiling" }];
		expect(briefNotes(before)).toBe("## Goal\n2026-12-09T10:00:00.000Z name the ceiling");
		expect(briefNotes([{ ...before[0], intent: "note" }])).toBe(briefNotes(before));
	});

	test("a refine carries its reach and an ask its name, under a key that spells only what is there", () => {
		const marks = briefNotes([
			{
				at: "2026-12-09T10:00:00.000Z",
				section: "outcome",
				text: "say what it answers",
				quote: "The API answers 429.",
				intent: "refine",
				scope: "plan",
			},
			{ at: "2026-12-09T10:01:00.000Z", section: "outcome", text: "is the 429 a burst", intent: "ask" },
			{ at: "2026-12-09T10:02:00.000Z", section: "outcome", text: "and the cap" },
		]);
		const [key, blank, ...lines] = marks.split("\n");
		expect(key).toBe(
			"Marked lines carry a kind: `[refine \u00b7 <reach>]` \u2014 a direction to rewrite, as far as its reach; " +
				"`[ask]` \u2014 a question, answered in words on its card. An unmarked line is a note: " +
				"an argument, which the agent weighs before it revises.",
		);
		expect(blank).toBe("");
		expect(lines).toEqual([
			"## Goal",
			"2026-12-09T10:00:00.000Z [refine \u00b7 plan] \u201cThe API answers 429.\u201d \u2014 say what it answers",
			"2026-12-09T10:01:00.000Z [ask] is the 429 a burst",
			"2026-12-09T10:02:00.000Z and the cap",
		]);
	});

	test("a key names only the kinds the review carries", () => {
		// A review with one question and no direction explains the question alone: a key that listed all
		// three would describe a paragraph the reader cannot see.
		const [key] = briefNotes([
			{ at: "2026-12-09T10:00:00.000Z", section: "outcome", text: "why 429", intent: "ask" },
		]).split("\n");
		expect(key).not.toContain("refine");
		expect(key).toContain("`[ask]` \u2014 a question, answered in words on its card.");
	});

	test("nothing reads as nothing", () => {
		expect(briefNotes([])).toBe("");
	});

	test("a draft is left out of the paragraph, and a review of drafts alone says nothing", () => {
		// A draft is written and not sent: the model is asked to answer what a round carried, so a
		// note the reader is still typing is not part of the ask.
		const sent = { at: "2026-12-09T10:00:00.000Z", section: "outcome", text: "name the ceiling" };
		const draft = { at: "2026-12-09T10:01:00.000Z", section: "risks", text: "and the cap", draft: true as const };
		expect(briefNotes([sent, draft])).toBe(briefNotes([sent]));
		expect(briefNotes([draft])).toBe("");
	});

	test("a draft's kind puts no key over a paragraph the model cannot see", () => {
		const summary = briefNotes([
			{ at: "2026-12-09T10:00:00.000Z", section: "outcome", text: "why 429", intent: "ask" },
			{
				at: "2026-12-09T10:01:00.000Z",
				section: "outcome",
				text: "rewrite it",
				intent: "refine",
				scope: "plan",
				draft: true as const,
			},
		]);
		expect(summary).not.toContain("refine");
		expect(summary).toContain("`[ask]`");
	});
});

describe("a note through the store's save", () => {
	test("lands in the ledger, and an approval already taken survives it", async () => {
		const { store, root, relative } = await storedPlan();
		await store.setApproval(root, relative, "2026-12-03T10:00:00.000Z");
		const saved = await store.saveFeedback(root, relative, NOTES);
		const read = readPlanDocument(saved.content);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.notes.map((note) => note.text)).toEqual(NOTES.map((note) => note.text));
		expect(read.document.approved?.at).toBe("2026-12-03T10:00:00.000Z");
		expect(saved.content).toContain('"approved"');
	});
});
