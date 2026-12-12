/**
 * The `edit` block's own grid: what `details.diff` reads as, and what a row draws.
 *
 * Three contracts, in the order a reader meets them: the host's line grammar is
 * recovered whole (mark, number, text — and an unknown line is kept, not
 * dropped); a row that does not fit breaks under a trailing `\` at the same
 * content column instead of losing its mark and its left edge; and the block
 * spends a counted fold rather than an unbounded body.
 *
 * The ink is the theme's, so every assertion reads `stripTerminalSequences`: a
 * test that compares painted strings is a test that pins the palette.
 */

import { describe, expect, test } from "bun:test";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { fakeTheme } from "../../../../../test/helpers/fakes.ts";
import { BODY_ROWS, diffBody, diffSummary, hunkRows, readDiff, wrapPieces } from "./diff.ts";

/** The host's display diff: mark, right-aligned number, space, the code. */
const DIFF = [
	'- 11 import { contractBullets, contractSentence, kindOf } from "../../plan/doc/contract.ts";',
	'+ 11 import { contractBullets, declared } from "../../plan/doc/contract.ts";',
	'  12 import { planModeContext } from "../../team/index.ts";',
	"    ...",
	'-257 import { stampApproval} from "../../plan/plan-compose.ts";',
	'+257 import { stampApproval, stampClose } from "../../plan/plan-compose.ts";',
].join("\n");

/** The three widths the transcript is drawn at. */
const WIDTHS = [80, 48, 40];

/** A doc's file lines, as the text the grid must reproduce. */
function rowTexts(diff: string): string[] {
	return readDiff(diff)
		.rows.filter((row) => row.kind === "line")
		.map((row) => (row.kind === "line" ? row.pieces.map((piece) => piece.text).join("") : ""));
}

/** The body at a width, with the theme's escapes removed. */
function plainBody(diff: string, width: number, expanded = true): string[] {
	return diffBody(readDiff(diff), width, fakeTheme, { expanded }).map((line) => stripTerminalSequences(line));
}

/**
 * The physical lines of one row, grouped by the row's number field: a line whose
 * field is blank is a continuation of the one above it.
 */
function groups(lines: readonly string[], numberWidth: number): string[][] {
	const out: string[][] = [];
	for (const line of lines) {
		if (line.includes("@@") || line.includes("\u2026")) continue;
		if (line.slice(0, numberWidth).trim() === "") out[out.length - 1]?.push(line);
		else out.push([line]);
	}
	return out;
}

describe("reading a details.diff", () => {
	test("recovers the mark, the number and the text of every line", () => {
		const doc = readDiff(DIFF);
		expect(doc.numberWidth).toBe(3);
		expect(doc.added).toBe(2);
		expect(doc.removed).toBe(2);
		const lines = doc.rows.filter((row) => row.kind === "line");
		expect(lines).toHaveLength(5);
		expect(lines[0]).toMatchObject({ mark: "-", number: "11" });
		expect(lines[3]).toMatchObject({ mark: "-", number: "257" });
	});

	test("a line the grammar does not match is kept whole rather than dropped", () => {
		const doc = readDiff("not a diff line at all\n 1 a real one");
		expect(doc.rows).toHaveLength(2);
		const first = doc.rows[0];
		expect(first?.kind === "line" ? first.pieces : []).toEqual([{ text: "not a diff line at all", strong: false }]);
	});

	test("an empty diff reads as nothing to draw", () => {
		expect(readDiff("").rows).toHaveLength(0);
		expect(diffBody(readDiff(""), 80, fakeTheme, { expanded: true })).toEqual([]);
	});

	test("a one-for-one pair emphasizes the token that moved, and only that", () => {
		const doc = readDiff(
			[
				'-257 import { stampApproval} from "../../plan/plan-compose.ts";',
				'+257 import { stampApproval, stampClose } from "../../plan/plan-compose.ts";',
			].join("\n"),
		);
		const added = doc.rows[1];
		expect(added?.kind).toBe("line");
		if (added?.kind !== "line") return;
		expect(
			added.pieces
				.filter((piece) => piece.strong)
				.map((piece) => piece.text)
				.join(""),
		).toContain("stampClose");
	});

	test("the summary counts both sides, and says nothing when nothing moved", () => {
		expect(diffSummary(readDiff(DIFF))).toBe("+2 \u22122");
		expect(diffSummary(readDiff(" 1 same"))).toBe("");
	});
});

describe("hunk headers", () => {
	test("a gap ends a hunk, and the next header says where the reader is", () => {
		const headers = hunkRows(readDiff(DIFF)).filter((row) => row.kind === "header");
		expect(headers).toHaveLength(2);
		expect(headers[0]).toMatchObject({ old: [11, 12], fresh: [11, 12] });
		expect(headers[1]).toMatchObject({ old: [257, 257], fresh: [257, 257] });
	});

	test("one hunk that opens at line 1 spends no row saying so", () => {
		const headers = hunkRows(readDiff([" 1 one", "+2 two"].join("\n"))).filter((row) => row.kind === "header");
		expect(headers).toHaveLength(0);
	});
});

describe("the grid", () => {
	for (const width of WIDTHS) {
		test(`every row keeps its mark and its column at ${width} columns`, () => {
			const doc = readDiff(DIFF);
			const lines = plainBody(DIFF, width);
			const numberWidth = doc.numberWidth;
			for (const line of lines) {
				expect(visibleWidth(line), `${JSON.stringify(line)} exceeds ${width}`).toBeLessThanOrEqual(width);
			}
			const drawn = groups(lines, numberWidth);
			expect(drawn).toHaveLength(rowTexts(DIFF).length);
			const source = rowTexts(DIFF);
			for (const [index, group] of drawn.entries()) {
				const first = group[0] ?? "";
				expect([" ", "+", "-"]).toContain(first[numberWidth + 1]);
				for (const line of group.slice(1)) {
					expect(line.slice(0, numberWidth).trim(), "a continuation blanks its number").toBe("");
					expect(line[numberWidth + 1], "a continuation blanks its mark").toBe(" ");
				}
				for (const line of group.slice(0, -1)) {
					expect(line.endsWith(" \\"), `${JSON.stringify(line)} carries the break mark`).toBe(true);
				}
				const rebuilt = group.map((line) => line.slice(numberWidth + 3).replace(/ \\$/, "")).join("");
				expect(rebuilt, `row ${index} draws its text whole`).toBe(source[index] ?? "");
			}
		});
	}

	test("nothing in the body is cut: no line ends in an ellipsis", () => {
		for (const width of WIDTHS) {
			for (const line of plainBody(DIFF, width)) {
				expect(line.trimEnd().endsWith("\u2026"), `${JSON.stringify(line)} at ${width}`).toBe(false);
			}
		}
	});
});

describe("the fold", () => {
	test("a collapsed body spends its budget and counts what it hid", () => {
		const many = Array.from({ length: 40 }, (_, index) => `+${String(index + 1).padStart(3, " ")} line ${index + 1}`);
		const lines = plainBody(many.join("\n"), 80, false);
		expect(lines.length).toBeLessThanOrEqual(BODY_ROWS);
		expect(lines[lines.length - 1]).toContain("more lines");
	});

	test("expanded draws every row and no tail", () => {
		const lines = plainBody(DIFF, 80, true);
		expect(lines.some((line) => line.includes("more lines"))).toBe(false);
		expect(groups(lines, readDiff(DIFF).numberWidth)).toHaveLength(rowTexts(DIFF).length);
	});
});

describe("wrapping a row", () => {
	const pieces = (text: string) => [{ text, strong: false }];

	test("breaks at a space and keeps the space on the line it ends", () => {
		const lines = wrapPieces(pieces("alpha beta gamma"), 12);
		expect(lines.length).toBeGreaterThan(1);
		expect(lines.map((line) => line.map((piece) => piece.text).join("")).join("")).toBe("alpha beta gamma");
	});

	test("a token wider than the column breaks rather than overflowing", () => {
		const lines = wrapPieces(pieces("a".repeat(40)), 10);
		expect(lines.length).toBe(5);
		for (const line of lines) expect(line.map((piece) => piece.text).join("").length).toBeLessThanOrEqual(8);
	});

	test("a row that fits keeps the whole column", () => {
		expect(wrapPieces(pieces("short"), 20)).toHaveLength(1);
	});
});
