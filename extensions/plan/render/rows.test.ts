/**
 * The terminal's drawing of a row: two cells in columns, or the primitive's own collapse.
 *
 * The cases are the acceptance's, not the pixels': a claim's proof sits beside it while the width
 * can hold both, a file's mark never leaves its path's line, and no drawing is ever wider than the
 * terminal it is drawn in — which is the one promise this screen makes at every width.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { fakeMarkdownTheme, fakeTheme } from "../../../test/helpers/fakes.ts";
import { primitiveFor, rowOf, type Row } from "./primitives.ts";
import { markdownLines, rowLines, rowRuleFor, sectionLines } from "./rows.ts";

const theme = fakeTheme;

/** The markdown theme the review passes the blocks it does not draw itself. */
const markdown = fakeMarkdownTheme(fakeTheme);

/** A row the file spells, so no case invents a shape the grammar does not hold. */
function row(line: string): Row {
	const parsed = rowOf(line);
	if (parsed === undefined) throw new Error(`not a row: ${line}`);
	return parsed;
}

/** The review screen's left/right body padding, as the drawing is handed it. */
const PADDING = 2;

/** The section rule a row is drawn under. */
function primitive(title: string) {
	const found = primitiveFor(title);
	if (found === undefined) throw new Error(`no primitive for ${title}`);
	return found;
}

describe("a claim and its proof", () => {
	const claim = row("- a claim line and a marked file line draw as two cells — run: `bun test extensions/plan/`");

	test("sits the proof beside the claim at the review's width", () => {
		const lines = rowLines(theme, claim, primitive("Definition of Done"), 100, PADDING).map((line) =>
			line.replace(/\u001b\[[0-9;]*m/g, "").trimEnd(),
		);
		expect(lines).toHaveLength(1);
		expect(lines[0]).toContain("a claim line");
		expect(lines[0]).toContain("`bun test extensions/plan/`");
		// The proof is its own column at the right edge, not a suffix on the claim.
		expect(lines[0]?.trimEnd().endsWith("`bun test extensions/plan/`")).toBe(true);
	});

	test("stacks the proof under a claim too narrow to sit beside it", () => {
		const lines = rowLines(theme, claim, primitive("Definition of Done"), 30, PADDING).map((line) =>
			line.replace(/\u001b\[[0-9;]*m/g, "").trimEnd(),
		);
		expect(lines.length).toBeGreaterThan(1);
		// The claim's own words come first, and the proof hangs under them.
		expect(lines[0]).toContain("a claim line");
		expect(lines.some((line) => line.trimStart().startsWith("`bun test"))).toBe(true);
	});
});

describe("a mark and its path", () => {
	test("keeps the mark on the path's line at every width", () => {
		for (const width of [100, 60, 40, 20]) {
			const lines = rowLines(
				theme,
				row("- + extensions/plan/render/rows.ts"),
				primitive("File Changes"),
				width,
				PADDING,
			);
			expect(
				lines[0]
					?.replace(/\u001b\[[0-9;]*m/g, "")
					.trim()
					.startsWith("+"),
			).toBe(true);
		}
	});
});

describe("a row section", () => {
	const section = ["## Definition of Done", "", "- a claim — run: `bun test a`", "", "- another claim — judged"].join(
		"\n",
	);

	test("draws the rows and leaves the heading the markdown it was", () => {
		const lines = sectionLines(theme, markdown, section, 80, PADDING, primitive("Definition of Done")).map((line) =>
			line.replace(/\u001b\[[0-9;]*m/g, "").trimEnd(),
		);
		expect(lines[0]?.trim()).toBe("Definition of Done");
		expect(lines.join("\n")).toContain("another claim");
		expect(lines.join("\n")).toContain("judged");
		// The blank line between two blocks is Markdown's own spacing, kept because each block is
		// rendered alone.
		expect(lines[1]).toBe("");
	});

	test("keeps a block of two lines a block, so no comment anchor moves", () => {
		const wrapped = ["## Definition of Done", "", "- a claim that wraps", "  onto its own line — run: `x`"].join("\n");
		const lines = sectionLines(theme, markdown, wrapped, 80, PADDING, primitive("Definition of Done")).map((line) =>
			line.replace(/\u001b\[[0-9;]*m/g, "").trimEnd(),
		);
		// Two source lines, so no row: the item is drawn as the markdown it was, marker and all.
		expect(lines.some((line) => line.trimStart().startsWith("- a claim that wraps"))).toBe(true);
	});

	test("answers the two row sections and nothing else", () => {
		expect(rowRuleFor("Definition of Done")?.kind).toBe("claim-rows");
		expect(rowRuleFor("File Changes")?.kind).toBe("by-mark");
		expect(rowRuleFor("Goal & Non-Goals")).toBeUndefined();
		expect(rowRuleFor("Appendix")).toBeUndefined();
	});

	test("stays inside the width it is drawn in", () => {
		for (const width of [100, 60, 40, 20, 8, 3]) {
			for (const line of sectionLines(theme, markdown, section, width, PADDING, primitive("Definition of Done"))) {
				expect(visibleWidth(line), `${width}: ${line}`).toBeLessThanOrEqual(width);
			}
			for (const line of markdownLines(section, width, PADDING, markdown)) {
				expect(visibleWidth(line), `${width}: ${line}`).toBeLessThanOrEqual(width);
			}
		}
	});
});
