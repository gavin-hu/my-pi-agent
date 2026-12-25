/**
 * The skeleton: the document a writer is handed, held to the table it is derived from.
 *
 * The point of the case is that there is no second list — a heading, its specimen and their order
 * come from `SECTION_TABLE`, so a section added there arrives here with nothing to keep in step.
 */

import { describe, expect, test } from "bun:test";
import { planSkeleton, skeletonNotes, SKELETON_TITLE } from "@gavin-hu/pi-bytefly/lib/record/plans/sections.ts";
import { SECTION_TABLE } from "@gavin-hu/pi-bytefly/lib/record/plans/sections.ts";
import { surfaceBlocks } from "./surface.ts";

const SKELETON = planSkeleton();

describe("the skeleton", () => {
	test("opens with the title a writer replaces", () => {
		expect(SKELETON.startsWith(SKELETON_TITLE)).toBe(true);
	});

	test("states every writable title in the table's order, and each one's specimen", () => {
		const writable = SECTION_TABLE.filter((row) => row.presence !== "composed");
		const headings = SKELETON.split("\n").filter((line) => line.startsWith("## "));
		expect(headings).toEqual(writable.map((row) => `## ${row.title}`));
		for (const row of writable) expect(SKELETON).toContain(row.specimen);
	});

	test("is a plan a writer may fill: every heading is one this build writes, and Files is not handed over", () => {
		for (const row of SECTION_TABLE.filter((entry) => entry.presence !== "composed")) {
			expect(SKELETON).toContain(`## ${row.title}`);
		}
		expect(SKELETON).not.toContain("## Files");
		expect(SKELETON).toContain("— files: ~ \`<path>\` · + \`<path>\`");
	});

	test("names the optional rows and the composed row the skeleton leaves out", () => {
		expect(skeletonNotes()).toContain("Optional, may be omitted:");
		expect(skeletonNotes()).toContain("## Rules");
		expect(skeletonNotes()).toContain("## Alternatives");
		expect(skeletonNotes()).toContain("a hand-written section is kept when no marks name files: ## Files");
	});

	test("is derived rather than stored: two calls answer the same document", () => {
		expect(planSkeleton()).toBe(SKELETON);
	});

	test("teaches the UI sketch beside the skeleton, and its specimen is one write accepts", () => {
		const context = SECTION_TABLE.find((row) => row.id === "context");
		if (context?.sketch === undefined) throw new Error("the context row lost its sketch specimen");
		const notes = skeletonNotes();
		expect(notes).toContain("— surface:");
		expect(notes).toContain("```wireframe");
		expect(notes).toContain("```text");
		const scanned = surfaceBlocks(`Why it is needed.\n\n${context.sketch}\n`);
		expect(scanned.problems).toEqual([]);
		expect(scanned.surfaces).toHaveLength(1);
	});
});
