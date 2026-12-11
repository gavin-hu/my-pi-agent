/**
 * The skeleton: the document a writer is handed, held to the table it is derived from.
 *
 * The point of the case is that there is no second list — a heading, its specimen and their order
 * come from `SECTION_TABLE`, so a section added there arrives here with nothing to keep in step.
 */

import { describe, expect, test } from "bun:test";
import { planSkeleton, SKELETON_TITLE } from "./skeleton.ts";
import { SECTION_TABLE } from "./sections.ts";

const SKELETON = planSkeleton();

describe("the skeleton", () => {
	test("opens with the title a writer replaces", () => {
		expect(SKELETON.startsWith(SKELETON_TITLE)).toBe(true);
	});

	test("states every title in the table's order, and each one's specimen", () => {
		const headings = SKELETON.split("\n").filter((line) => line.startsWith("## "));
		expect(headings).toEqual(SECTION_TABLE.map((row) => `## ${row.title}`));
		for (const row of SECTION_TABLE) expect(SKELETON).toContain(row.specimen);
	});

	test("is a plan a writer may fill: it holds no legacy spelling of a heading", () => {
		for (const row of SECTION_TABLE) for (const old of row.legacy ?? []) expect(SKELETON).not.toContain(`## ${old}`);
	});

	test("is derived rather than stored: two calls answer the same document", () => {
		expect(planSkeleton()).toBe(SKELETON);
	});
});
