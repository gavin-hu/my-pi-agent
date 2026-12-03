/**
 * Field notes: the one list a page writes into, and the rows it may name.
 *
 * The list is `PlanDocument.comments`, which is the record's block on a schema-1 plan and the
 * ledger's key on the schema-2 plan this build writes — so the cases below are the same cases run
 * on both halves. What they pin beyond the round trip: a note names a row the plan actually draws
 * (a field nothing shows is refused rather than stored where no surface can read it), a page that
 * saves twice leaves one note, another writer's note at the same row survives, and the plan's
 * revision and approval do not move — a comment is not an edit.
 */

import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { rmSync } from "node:fs";
import { tempDir, useEnv } from "../../test/helpers/env.ts";
import { planDeferred, planRepoPi } from "../../test/helpers/fixtures/plan.ts";
import { readPlanDocument } from "./document.ts";
import { FieldNoteRefused, mergeFieldNotes, withFieldNotes } from "./field-note.ts";
import { LEDGER_SCHEMA, renderLedger } from "./ledger.ts";
import { pageRevision } from "./plan-text.ts";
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

/** A plan whose promise draws an outcome, one check, its run, an exclusion and one alternative. */
const V2_BODY = [
	"# Add rate limiting",
	"",
	"## Outcome",
	"",
	"The API answers 429.",
	"",
	"## Approach",
	"",
	"- [ ] Add the bucket",
	"",
	"## Verification",
	"",
	"- [ ] Ten pass — run: `bun test test/limit.test.ts`",
	"",
	"## Not doing",
	"",
	"- Not renaming a header",
	"",
	"## Considered",
	"",
	"- **a per-key bucket** over a per-ip one — because the abuse is per key",
].join("\n");

/** A schema-1 file with the same promise, so both halves are asked the same questions. */
const V1 = [
	"---",
	"plan: 1",
	'outcome: "The API answers 429."',
	"checks:",
	'  - claim: "Ten pass"',
	"    run: bun test test/limit.test.ts",
	"not_doing:",
	'  - "Not renaming a header"',
	"alternatives:",
	'  - chose: "a per-key bucket"',
	'    over: "a per-ip one"',
	'    because: "the abuse is per key"',
	"revision: 1",
	"deviations:",
	"  []",
	"comments:",
	"  []",
	"---",
	"",
	"## Steps",
	"",
	"- [ ] Add the bucket",
].join("\n");

/** The plan the body makes once a ledger closes it: what the plan tool writes, and this build reads. */
function composed(body = V2_BODY): string {
	return `${body}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [] })}`;
}

/** The notes one page states: a new one on the outcome row and one on the check. */
const NOTES = [
	{ field: "outcome", author: "lily", text: "say what the 429 answers" },
	{ field: "check", index: 0, author: "lily", text: "name the burst size" },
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

describe("a note on a row", () => {
	test("lands in a schema-1 plan's record and a schema-2 plan's ledger alike", async () => {
		const schemaOne = withFieldNotes(V1, [{ field: "outcome", author: "lily", text: "say what it answers" }], "lily");
		const first = readPlanDocument(schemaOne);
		expect(first.ok).toBe(true);
		if (!first.ok) return;
		expect(first.document.schema).toBe(1);
		expect(first.document.comments).toEqual([{ field: "outcome", author: "lily", text: "say what it answers" }]);

		const { store, root, relative } = await storedPlan();
		const file = await store.read(root, relative);
		expect(file).toBeDefined();
		if (!file) return;
		const schemaTwo = withFieldNotes(
			file.content,
			[{ field: "outcome", author: "lily", text: "say what it answers" }],
			"lily",
		);
		const second = readPlanDocument(schemaTwo);
		expect(second.ok).toBe(true);
		if (!second.ok) return;
		expect(second.document.schema).toBe(2);
		expect(second.document.comments).toEqual([{ field: "outcome", author: "lily", text: "say what it answers" }]);
	});

	test("leaves the revision where it was, because a comment is not an edit", async () => {
		const { store, root, relative } = await storedPlan();
		const file = await store.read(root, relative);
		expect(file).toBeDefined();
		if (!file) return;
		const noted = withFieldNotes(file.content, NOTES, "lily");
		expect(pageRevision(noted)).toBe(pageRevision(file.content));
	});

	test("saves twice as one note, and keeps another writer's note at the same row", () => {
		const owners = withFieldNotes(composed(), [], "lily");
		const once = withFieldNotes(owners, NOTES, "lily");
		const twice = withFieldNotes(once, NOTES, "lily");
		expect(readPlanDocument(twice)).toEqual(readPlanDocument(once));

		const theirs = withFieldNotes(
			once,
			[{ field: "outcome", author: "sam", text: "and what it does with a burst" }],
			"sam",
		);
		const read = readPlanDocument(theirs);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.comments.map((note) => `${note.author}:${note.field}:${note.text}`)).toEqual([
			"lily:outcome:say what the 429 answers",
			"lily:check:name the burst size",
			"sam:outcome:and what it does with a burst",
		]);
	});

	test("keeps the settlement a note already carries when its words have not changed", () => {
		const merged = mergeFieldNotes(
			[{ field: "outcome", author: "lily", text: "say more", resolved: true }],
			[{ field: "outcome", author: "lily", text: "say more" }],
			"lily",
		);
		expect(merged).toEqual([{ field: "outcome", author: "lily", text: "say more", resolved: true }]);
	});
});

describe("a note the plan cannot show", () => {
	test("a field the promise draws no row for is refused", () => {
		expect(() => withFieldNotes(composed(), [{ field: "design", author: "lily", text: "x" }], "lily")).toThrow(
			FieldNoteRefused,
		);
		expect(() =>
			withFieldNotes(composed(), [{ field: "outcome", index: 3, author: "lily", text: "x" }], "lily"),
		).toThrow(FieldNoteRefused);
	});

	test("a note with no words is refused", () => {
		expect(() => withFieldNotes(composed(), [{ field: "outcome", author: "lily", text: "  " }], "lily")).toThrow(
			FieldNoteRefused,
		);
	});

	test("a refused note leaves the file exactly as it was", async () => {
		const { store, root, relative, path } = await storedPlan();
		const before = readFileSync(path, "utf-8");
		await expect(
			store.saveFeedback(root, relative, [], { notes: [{ field: "design", author: "lily", text: "x" }] }),
		).rejects.toBeInstanceOf(FieldNoteRefused);
		expect(readFileSync(path, "utf-8")).toBe(before);
	});
});

describe("a note through the store's save", () => {
	test("lands beside the block comments, and an approval already taken survives it", async () => {
		const { store, root, relative } = await storedPlan();
		await store.setApproval(root, relative, "2026-12-03T10:00:00.000Z");
		const saved = await store.saveFeedback(root, relative, [], { notes: NOTES });
		const read = readPlanDocument(saved.content);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.comments.map((note) => note.text)).toEqual(NOTES.map((note) => note.text));
		expect(read.document.approved?.at).toBe("2026-12-03T10:00:00.000Z");
		expect(saved.content).toContain('"approved"');
	});
});
