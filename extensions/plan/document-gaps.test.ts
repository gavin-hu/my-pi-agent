/**
 * Which sections a plan needs, and which it merely ought to have.
 *
 * The two lists are the writer's refusals and the review's gaps, so the cases here are the ones a
 * plan meets: an empty body, a complete one, and a title written the way a person types it.
 */

import { describe, expect, test } from "bun:test";
import { hasSection } from "./doc/projections.ts";
import { EXPECTED_SECTIONS, REQUIRED_SECTIONS, sectionGaps } from "./doc/contract.ts";

describe("the gaps a review names", () => {
	test("an empty body is missing every required and expected section", () => {
		expect(sectionGaps("")).toEqual({ required: [...REQUIRED_SECTIONS], expected: [...EXPECTED_SECTIONS] });
	});

	test("a plan holding every section has no gap", () => {
		const body = [...REQUIRED_SECTIONS, ...EXPECTED_SECTIONS].map((title) => `## ${title}\ntext`).join("\n\n");
		expect(sectionGaps(body)).toEqual({ required: [], expected: [] });
	});

	test("a title matches on case and spacing, the way a person writes it", () => {
		expect(hasSection("## NOT DOING\nnothing\n", "Not doing")).toBe(true);
		expect(hasSection("## Not  Doing\nnothing\n", "Not doing")).toBe(true);
		expect(hasSection("## Not-doing\nnothing\n", "Not doing")).toBe(false);
	});

	test("a missing `## Visual` is a gap, not a refusal", () => {
		const body = [...REQUIRED_SECTIONS].map((title) => `## ${title}\ntext`).join("\n\n");
		expect(sectionGaps(body)).toEqual({ required: [], expected: ["Design", "Visual", "Risks", "Considered"] });
	});
});
