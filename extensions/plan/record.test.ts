/**
 * The promise block's codec: what a plan file says, and what it refuses to say.
 *
 * The round trip is the load-bearing case — `renderBlock` writes only what
 * `parseRecord` reads — and each refusal is pinned to its line and field, because
 * a person fixing a plan by hand needs to be told where, not that it failed.
 */

import { describe, expect, test } from "bun:test";
import { closeRead, closeWith } from "./close.ts";
import { bands, parseRecord, PROMISE_HASH_LENGTH, promisesHash, type PlanRecord, RECORD_VERSION } from "./record.ts";
import { renderBlock, renderRecord } from "./record-write.ts";
import { extractPlanSteps } from "./steps.ts";

const RECORD: PlanRecord = {
	plan: RECORD_VERSION,
	outcome: "A plan store past 100 plans is reaped in one pass.",
	checks: [
		{ claim: "a store of 120 prints the 20 removed", run: "bun test extensions/plan/prune.test.ts" },
		{ claim: "enabled:false removes nothing" },
	],
	not_doing: ["not changing keep's default"],
	alternatives: [{ chose: "a count bound", over: "a byte bound", because: "bytes cannot be measured" }],
	revision: 3,
	approved: { at: "2026-12-02T11:40Z", promises: "9f2c41e" },
	deviations: [{ step: 2, did: "printed two lines", because: "the header overflowed" }],
	comments: [{ field: "checks", index: 1, author: "alice", text: "which section?", resolved: false }],
};

const BODY = "# Bound the plan store\n\n## Steps\n- [ ] Split the sweep's bound\n\n## Context\nWhy it grew.\n";

/** The record as the block alone, with no body. */
function read(content: string): ReturnType<typeof parseRecord> {
	return parseRecord(content);
}

/** A block with one key's line, and its indented items, taken out. */
function without(block: string, key: string): string {
	return block.replace(new RegExp(`^${key}:.*(?:\\n[ \\t].*)*\\n`, "m"), "");
}

describe("the promise block", () => {
	test("round-trips: what the renderer writes, the parser reads", () => {
		const written = renderRecord(RECORD, BODY);
		const readBack = read(written);
		expect(readBack.ok).toBe(true);
		if (!readBack.ok) return;
		expect(readBack.record).toEqual(RECORD);
		expect(readBack.body.trimEnd()).toBe(BODY.trimEnd());
	});

	test("an empty list is written as [] and read back as empty", () => {
		const sparse: PlanRecord = { ...RECORD, alternatives: [], deviations: [], comments: [], approved: undefined };
		const written = renderBlock(sparse);
		expect(written).toContain("alternatives:\n  []");
		const readBack = read(written);
		expect(readBack.ok).toBe(true);
		if (!readBack.ok) return;
		expect(readBack.record.alternatives).toEqual([]);
		expect(readBack.record.comments).toEqual([]);
		expect(readBack.record.approved).toBeUndefined();
	});

	test("a --- after the block is body text, not a second block", () => {
		const body = "# Title\n\n---\n\n## Context\nafter the rule\n";
		const readBack = read(renderRecord(RECORD, body));
		expect(readBack.ok).toBe(true);
		if (!readBack.ok) return;
		expect(readBack.body).toContain("after the rule");
		expect(readBack.body.split("---")).toHaveLength(2);
	});

	test("a value that would change meaning is quoted, and survives", () => {
		const tricky: PlanRecord = {
			...RECORD,
			outcome: "A header prints: name, count # and all",
			checks: [{ claim: "- looks like a list item", run: "{ stays a scalar }" }],
		};
		const readBack = read(renderBlock(tricky));
		expect(readBack.ok).toBe(true);
		if (!readBack.ok) return;
		expect(readBack.record.outcome).toBe(tricky.outcome);
		expect(readBack.record.checks[0]?.claim).toBe("- looks like a list item");
		expect(readBack.record.checks[0]?.run).toBe("{ stays a scalar }");
	});

	test("a quoted list item keeps the colon it contains", () => {
		// The writer quotes any value containing `:`, so a bare-string item is emitted as
		// `- "…: …"`; reading that back as a `key: value` pair is what loses a plan.
		const quoted: PlanRecord = {
			...RECORD,
			not_doing: ["Two things: A and B.", "and a second: entry"],
		};
		const readBack = read(renderBlock(quoted));
		expect(readBack.ok).toBe(true);
		if (!readBack.ok) return;
		expect(readBack.record.not_doing).toEqual(quoted.not_doing);
	});

	test("every scalar field survives the characters the writer quotes", () => {
		const tricky = 'a: b # { } [ ] , - and a "quote"';
		const awkward: PlanRecord = {
			...RECORD,
			outcome: tricky,
			checks: [{ claim: tricky, run: tricky }],
			not_doing: [tricky],
			alternatives: [{ chose: tricky, over: tricky, because: tricky }],
			deviations: [{ step: 1, did: tricky, because: tricky }],
			comments: [{ field: "checks", author: tricky, text: tricky }],
		};
		const readBack = read(renderBlock(awkward));
		expect(readBack.ok).toBe(true);
		if (!readBack.ok) return;
		expect(readBack.record).toEqual(awkward);
	});
});

describe("what the block refuses", () => {
	test("a file with no block says so at line 1", () => {
		const result = read("# Just a plan\n\n## Steps\n- [ ] one\n");
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.line).toBe(1);
		expect(result.error.message).toContain("---");
	});

	test("an unclosed block is refused, not read to the end of the file", () => {
		const result = read("---\noutcome: x\nrevision: 1\n");
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.message).toContain("not closed");
	});

	test("an unknown key names the key and its line", () => {
		const result = read(renderBlock(RECORD).replace("revision: 3", "revisoin: 3"));
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.field).toBe("revisoin");
		expect(result.error.message).toContain("revisoin");
	});

	test("a key may not appear twice", () => {
		const result = read(`---\nplan: 1\nplan: 1\n---\n`);
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.message).toContain("twice");
	});

	test("a format this build does not read is refused, not guessed", () => {
		const result = read(renderBlock(RECORD).replace("plan: 1", "plan: 2"));
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.field).toBe("plan");
		expect(result.error.message).toContain("format 2");
	});

	const missing: string[] = ["outcome", "revision", "checks", "not_doing"];
	test.each(missing)("a plan with no %s is refused by its field", (field) => {
		const result = read(without(renderBlock(RECORD), field));
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.field).toBe(field);
	});

	test("a check with no claim is refused at the item's line", () => {
		const block = [
			"---",
			"plan: 1",
			"outcome: x",
			"checks:",
			"  - run: bun test",
			"not_doing:",
			"  - y",
			"revision: 1",
			"---",
		].join("\n");
		const result = read(block);
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.field).toBe("checks");
		expect(result.error.line).toBe(5);
	});

	test("an empty list item is refused rather than read as nothing", () => {
		const block = [
			"---",
			"plan: 1",
			"outcome: x",
			"checks:",
			"  - claim: c",
			"not_doing:",
			"  - ",
			"revision: 1",
			"---",
		].join("\n");
		const result = read(block);
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.field).toBe("not_doing");
	});

	test("a scalar where a list belongs is refused", () => {
		const result = read(
			renderBlock(RECORD).replace(
				"not_doing:\n  - not changing keep's default",
				"not_doing: not changing keep's default",
			),
		);
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.field).toBe("not_doing");
	});

	test("a quoted value that is never closed is refused", () => {
		const result = read(
			renderBlock(RECORD).replace("outcome: A plan store past 100 plans is reaped in one pass.", 'outcome: "unclosed'),
		);
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.field).toBe("outcome");
	});

	test("an indented top-level line is refused, not silently folded", () => {
		const result = read(renderBlock(RECORD).replace("revision: 3", " revision: 3"));
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.line).toBeGreaterThan(1);
	});
});

describe("the flow form", () => {
	test("a map item may be written as { k: v }", () => {
		const block = [
			"---",
			"plan: 1",
			"outcome: x",
			"checks:",
			"  - { claim: c, run: bun test }",
			"not_doing:",
			"  - y",
			"alternatives:",
			"  - { chose: a, over: b, because: c }",
			"revision: 1",
			"approved: { at: 2026-12-02T11:40Z, promises: 9f2c41e }",
			"---",
		].join("\n");
		const result = read(block);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.record.checks[0]).toEqual({ claim: "c", run: "bun test" });
		expect(result.record.alternatives[0]).toEqual({ chose: "a", over: "b", because: "c" });
		expect(result.record.approved).toEqual({ at: "2026-12-02T11:40Z", promises: "9f2c41e" });
	});
});

describe("the promise digest", () => {
	test("covers the promise, not the bookkeeping", () => {
		const revised: PlanRecord = { ...RECORD, revision: 9, deviations: [], comments: [] };
		expect(promisesHash(revised)).toBe(promisesHash(RECORD));
	});

	test("changes when anything a person agreed to changes", () => {
		const renamed: PlanRecord = { ...RECORD, outcome: "Something else entirely." };
		const widened: PlanRecord = { ...RECORD, not_doing: [...RECORD.not_doing, "and another"] };
		const loosened: PlanRecord = {
			...RECORD,
			checks: [{ claim: "a store of 120 prints the 20 removed" }, RECORD.checks[1]!],
		};
		expect(promisesHash(renamed)).not.toBe(promisesHash(RECORD));
		expect(promisesHash(widened)).not.toBe(promisesHash(RECORD));
		expect(promisesHash(loosened)).not.toBe(promisesHash(RECORD));
		expect(promisesHash(RECORD)).toHaveLength(PROMISE_HASH_LENGTH);
	});
});

describe("the close", () => {
	test("shows each check with its command, and counts the runnable ones", () => {
		const read = closeRead(RECORD);
		expect(read.lines.map((line) => line.kind)).toEqual(["check", "run", "check"]);
		expect(read.runnable).toBe(1);
	});

	test("writes a missed check as a deviation that claims no step", () => {
		const closed = closeWith(RECORD, ["enabled:false removes nothing"]);
		const missed = closed.deviations.at(-1);

		// Not step 0: a number there would enter the `steps` action's numbering.
		expect(missed).toEqual({ did: "not proven: enabled:false removes nothing", because: "accepted at the close" });
		expect(missed?.step).toBeUndefined();
		// The step deviation the record already held is untouched.
		expect(closed.deviations[0]?.step).toBe(2);
	});

	test("answers again replace the close's own notes, and nothing else", () => {
		const first = closeWith(RECORD, ["a claim", "another claim"]);
		const second = closeWith(first, ["another claim"]);
		expect(second.deviations.filter((deviation) => deviation.step === undefined)).toEqual([
			{ did: "not proven: another claim", because: "accepted at the close" },
		]);
		expect(second.deviations[0]?.step).toBe(2);
	});

	test("a record round-trips through the block with a step-less deviation", () => {
		const closed = closeWith(RECORD, ["enabled:false removes nothing"]);
		const readBack = read(renderBlock(closed));
		expect(readBack.ok).toBe(true);
		if (!readBack.ok) return;
		expect(readBack.record.deviations).toEqual(closed.deviations);
	});
});

describe("the bands", () => {
	test("list the promise in the order a person judges it", () => {
		const lines = bands(RECORD);
		expect(lines.map((line) => line.kind)).toEqual(["outcome", "check", "run", "check", "exclusion", "alternative"]);
		expect(lines[0]?.text).toBe(RECORD.outcome);
		expect(lines[2]?.text).toBe("bun test extensions/plan/prune.test.ts");
		expect(lines[1]?.index).toBe(0);
		expect(lines[3]?.index).toBe(1);
		expect(lines[5]?.text).toContain("over a byte bound, because bytes cannot be measured");
	});

	test("a check with no command is one line, not two", () => {
		const lines = bands({ ...RECORD, checks: [{ claim: "enabled:false removes nothing" }] });
		expect(lines.filter((line) => line.kind === "run")).toHaveLength(0);
	});
});

describe("re-authoring the plan that built this", () => {
	/** The plan that produced this module, in its own words, as a record rather than headings. */
	const OWN_OUTCOME =
		"The plan file is one record — a YAML promise block over a markdown body — that the model fills from a schema and the person reads as a promise; approval covers the promise, the steps stay editable, and the close asks the person what was proven.";
	const OWN_STEPS = [
		"Add extensions/plan/record.ts: the block's codec, with typed refusals naming the field and line",
		"Make write render the block above today's markdown, and read nothing from it yet",
		"Move the readers: outcome replaces goalSection, checks replace verificationItem, and steps come from the body's ## Steps list only",
		"Make write take the promise fields in the schema, and refine patch one field at a time",
		"Make the promise rail entries and the bands in both surfaces, from record.bands(), and let a comment hang off one",
		"Write approved.promises at approval, and bump revision when only the steps change",
		"Ask the close question: an approved plan re-shown at the end lists each check and asks once about the unproven ones",
		"Delete the heading shape: sections.ts's roles, PLAN_SECTIONS, stepsSection, and the tests that pin them",
		"Pay the budgets and rewrite the pages",
		"Prove the constraint with a suite that registers the plan entry alone",
	];

	test("says the same thing in the block it used to say in headings", () => {
		const record: PlanRecord = {
			plan: RECORD_VERSION,
			outcome: OWN_OUTCOME,
			checks: [
				{ claim: "the plan suites pass", run: "bun test extensions/plan/ test/" },
				{ claim: "the landing gate passes", run: "bun run check" },
				{ claim: "the screens are regenerated", run: "bun run capture:screens" },
			],
			not_doing: [
				"no dependency on board, team, serve or session-bus",
				"no derivation of the card's four contract lines",
				"no sidecar or per-plan directory; the plan tool never executes a check",
			],
			alternatives: [
				{
					chose: "a promise block over a body",
					over: "headings that carry meaning",
					because: "a heading is navigation, and three parsers guessed",
				},
			],
			revision: 1,
			deviations: [],
			comments: [],
		};
		const body = ["## Steps", ...OWN_STEPS.map((step) => `- [ ] ${step}`), "", "## Context", "One record."].join("\n");

		const written = renderRecord(record, body);
		const read = parseRecord(written);
		expect(read.ok).toBe(true);
		if (!read.ok) return;

		// The two readings agree: the goal is the outcome, and every step the plan lists survives
		// in the file and in the extraction an approval seeds.
		expect(read.record.outcome).toBe(OWN_OUTCOME);
		expect(read.record.checks).toHaveLength(3);
		expect(read.record.not_doing).toHaveLength(3);
		expect(extractPlanSteps(read.body)).toHaveLength(OWN_STEPS.length);
		expect(extractPlanSteps(read.body).map((step) => step.content)).toEqual(OWN_STEPS);
	});

	test("a step-only edit is a new revision, and not a new promise", () => {
		const record: PlanRecord = {
			plan: RECORD_VERSION,
			outcome: OWN_OUTCOME,
			checks: [{ claim: "the plan suites pass", run: "bun test extensions/plan/ test/" }],
			not_doing: ["no dependency on board, team, serve or session-bus"],
			alternatives: [],
			revision: 1,
			deviations: [],
			comments: [],
		};
		const before = parseRecord(renderRecord(record, "## Steps\n- [ ] One"));
		const after = parseRecord(renderRecord({ ...record, revision: 2 }, "## Steps\n- [ ] One\n- [ ] Two"));
		if (!before.ok || !after.ok) throw new Error("the record did not round-trip");

		expect(promisesHash(after.record)).toBe(promisesHash(before.record));
		expect(after.record.revision).toBe(2);
		expect(extractPlanSteps(after.body)).toHaveLength(2);
	});
});
