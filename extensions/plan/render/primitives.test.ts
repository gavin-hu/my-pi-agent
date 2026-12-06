/**
 * The section table and the row splitter: one primitive per required section, and the cells a line
 * already spells.
 *
 * The case worth keeping is the set equality. The titles are `string`s at the type level, because
 * `SECTION_RULES` is a plain array rather than a const tuple, so nothing stops a ninth section
 * arriving with no row in `primitives.ts` — or a row outliving the section it names. This suite is
 * where that compile-time check would have been.
 */

import { describe, expect, test } from "bun:test";
import { SECTION_RULES } from "../doc/contract.ts";
import {
	type Primitive,
	primitiveFor,
	ROW_GAP,
	ROW_SECTIONS,
	rowColumns,
	rowOf,
	SECTION_PRIMITIVES,
} from "./primitives.ts";

/** Every kind the table may name, so a typo is a failing case rather than a silent miss. */
const KINDS: readonly Primitive[] = [
	"standfirst",
	"decision-list",
	"register",
	"diagram",
	"falsifier",
	"claim-rows",
	"rail",
	"by-mark",
];

describe("the section table", () => {
	test("gives every required section exactly one primitive, and names no other section", () => {
		expect(Object.keys(SECTION_PRIMITIVES).sort()).toEqual(
			SECTION_RULES.map((rule) => rule.title)
				.slice()
				.sort(),
		);
	});

	test("names a real primitive and a real narrow form for each", () => {
		for (const [title, rule] of Object.entries(SECTION_PRIMITIVES)) {
			expect(KINDS, title).toContain(rule.kind);
			expect(["stack", "inline"], title).toContain(rule.narrow);
		}
	});

	test("marks the two sections whose lines carry rows", () => {
		// A claim needs its proof beside it and a file needs its mark; the other six are drawings of
		// prose, a list or a sketch, whose lines are not cells.
		expect(ROW_SECTIONS).toEqual(["Verification", "File changes"]);
	});

	test("answers a title it is given, and nothing for a title it is not", () => {
		expect(primitiveFor("Verification")?.kind).toBe("claim-rows");
		expect(primitiveFor("Appendix")).toBeUndefined();
	});
});

describe("the columns a row is drawn in", () => {
	test("sits the cells side by side while the claim keeps a readable floor", () => {
		// A proof is a column, never the line: a long command is capped at its share and wraps there.
		expect(rowColumns(24, 20, 80)).toEqual({ left: 80 - ROW_GAP - 20, right: 20 });
		const capped = rowColumns(24, 70, 80);
		expect(capped?.right).toBe(33);
		expect(capped?.left).toBe(80 - ROW_GAP - 33);
	});

	test("stacks the cells once the claim would be squeezed below its floor", () => {
		// 30 columns cannot hold a 16-column claim and a 12-column proof with the gap between them.
		expect(rowColumns(24, 20, 30)).toBeUndefined();
		expect(rowColumns(24, 20, 32)?.left).toBe(16);
	});

	test("never draws more columns than the width holds", () => {
		for (const width of [16, 24, 31, 40, 60, 80, 120]) {
			const columns = rowColumns(30, 30, width);
			if (columns === undefined) continue;
			expect(columns.left + columns.right + ROW_GAP).toBeLessThanOrEqual(width);
		}
	});

	test("stacks a claim's proof under it, and keeps a mark beside its path", () => {
		// The two row sections collapse differently on purpose: a proof is a column, so it stacks
		// under a claim too narrow to sit beside; a file's mark belongs on its path's line.
		expect(primitiveFor("Verification")?.narrow).toBe("stack");
		expect(primitiveFor("File changes")?.narrow).toBe("inline");
	});
});

describe("the cells a line already spells", () => {
	test("splits a claim from the command that shows it", () => {
		expect(rowOf("- the hatch names only cancel — run: `bun test policy.test.ts`")).toEqual({
			cells: ["the hatch names only cancel", "`bun test policy.test.ts`"],
			from: "claim",
		});
	});

	test("splits a claim from a person's judgement", () => {
		expect(rowOf("- [ ] a person reads the 429 and backs off — judged")).toEqual({
			cells: ["[ ] a person reads the 429 and backs off", "judged"],
			from: "claim",
		});
	});

	test("splits a file line into its mark and its path, for all three marks", () => {
		for (const [mark, path] of [
			["~", "extensions/plan/policy.ts"],
			["+", "extensions/plan/render/primitives.ts"],
			["−", "extensions/plan/doc/old.ts"],
		] as const) {
			expect(rowOf(`- ${mark} ${path}`)).toEqual({ cells: [mark, path], from: "file" });
		}
	});

	test("splits a falsifier on the arrow a person types, either arrow", () => {
		expect(rowOf("— falsifier: the tool result is trimmed → one long planning turn")).toEqual({
			cells: ["the tool result is trimmed", "one long planning turn"],
			from: "falsifier",
		});
		expect(rowOf("— falsifier: a fact -> the cheapest test")?.cells).toEqual(["a fact", "the cheapest test"]);
	});

	test("keeps a falsifier with no arrow as one cell beside its name", () => {
		expect(rowOf("— falsifier: something worse")?.cells).toEqual(["falsifier", "something worse"]);
	});

	test("answers nothing for a line that is not a row, so it is drawn as it is", () => {
		for (const line of [
			"",
			"   ",
			"## Steps",
			"```text",
			"| a | b |",
			"A paragraph with no attribute.",
			"- a bullet with no proof",
			"- — none: why",
			"— none: why",
		]) {
			expect(rowOf(line), line).toBeUndefined();
		}
	});

	test("gives every row exactly two cells, so no line is drawn as a group", () => {
		// The anchor guarantee: one source line, one row. A splitter that merged two bullets would put
		// a review comment on the wrong text, which is what `blocks.ts` exists to prevent.
		for (const line of ["- one — run: `a`", "- two — judged", "- ~ a.ts", "— falsifier: x → y"]) {
			expect(rowOf(line)?.cells, line).toHaveLength(2);
		}
	});
});
