/**
 * The promise block's codec: what a plan file says, and what it refuses to say.
 *
 * The round trip is the load-bearing case — `renderBlock` writes only what
 * `parseRecord` reads — and each refusal is pinned to its line and field, because
 * a person fixing a plan by hand needs to be told where, not that it failed.
 */

import { describe, expect, test } from "bun:test";
import { closeRead, closeWith } from "./close.ts";
import {
	bands,
	parseRecord,
	PROMISE_HASH_LENGTH,
	promisesHash,
	type PlanRecord,
	RECORD_VERSION,
} from "./record.ts";
import { renderBlock, renderRecord } from "./record-write.ts";
import { derivePromises } from "./derive.ts";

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
		const block = ["---", "plan: 1", "outcome: x", "checks:", "  - run: bun test", "not_doing:", "  - y", "revision: 1", "---"].join("\n");
		const result = read(block);
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.field).toBe("checks");
		expect(result.error.line).toBe(5);
	});

	test("an empty list item is refused rather than read as nothing", () => {
		const block = ["---", "plan: 1", "outcome: x", "checks:", "  - claim: c", "not_doing:", "  - ", "revision: 1", "---"].join("\n");
		const result = read(block);
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.field).toBe("not_doing");
	});

	test("a scalar where a list belongs is refused", () => {
		const result = read(renderBlock(RECORD).replace("not_doing:\n  - not changing keep's default", "not_doing: not changing keep's default"));
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.field).toBe("not_doing");
	});

	test("a quoted value that is never closed is refused", () => {
		const result = read(renderBlock(RECORD).replace("outcome: A plan store past 100 plans is reaped in one pass.", 'outcome: "unclosed'));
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
		const loosened: PlanRecord = { ...RECORD, checks: [{ claim: "a store of 120 prints the 20 removed" }, RECORD.checks[1]!] };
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

describe("the bootstrap from a heading-shaped plan", () => {
		/** A plan written before the block existed: the headings the bootstrap still reads. */
	const LEGACY = [
		"# Bound the plan store",
		"",
		"## Goal",
		"One sentence: the outcome this change delivers, and what it deliberately does not do.",
		"",
		"## Approach",
		"- Rejected: validating inside `load()`, because the test would need a filesystem.",
		"",
		"## Steps",
		"- [ ] Split the sweep's bound from its report",
		"- [ ] Print the removed names",
		"",
		"## Verification",
		"```bash",
		"bun test src/config.test.ts",
		"bun run check",
		"```",
	].join("\n");
	const promise = derivePromises(LEGACY);

	test("takes the outcome from the plan's own Goal", () => {
		expect(promise.outcome).toBe("One sentence: the outcome this change delivers, and what it deliberately does not do.");
	});

	test("makes a check of each verification command, with the command as its proof", () => {
		expect(promise.checks).toEqual([
			{ claim: "bun test src/config.test.ts", run: "bun test src/config.test.ts" },
			{ claim: "bun run check", run: "bun run check" },
		]);
	});

	test("keeps each Rejected bullet as an alternative", () => {
		expect(promise.alternatives).toEqual([
			{ chose: "validating inside load()", because: "the test would need a filesystem." },
		]);
	});

	test("writes a backward-compatible plan from an old one", () => {
		const readBack = read(renderRecord({ ...RECORD, ...promise }, "## Steps\n- [ ] one\n"));
		expect(readBack.ok).toBe(true);
		if (!readBack.ok) return;
		expect(readBack.record.outcome).toBe(promise.outcome);
		expect(readBack.record.checks).toEqual(promise.checks);
	});
});
