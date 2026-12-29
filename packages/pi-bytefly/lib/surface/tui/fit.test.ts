/**
 * The kit's width arithmetic: a width never drops below one column, a clip prices
 * its mark, cells give a value at the edge its columns and drop whole cells rather
 * than half a word, and a row keeps its label's floor when the line cannot hold
 * both. Every assertion is a column count via `visibleWidth`, never string length.
 */

import { describe, expect, test } from "bun:test";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import {
	asLines,
	BODY_INDENT,
	bodyIndent,
	cells,
	clip,
	clipLine,
	flowCells,
	indentBlockLines,
	isBlank,
	label,
	padTo,
	ROW_HOLD,
	usableWidth,
} from "./fit.ts";

describe("usableWidth", () => {
	test("starts from one column for a zero, negative or fractional width", () => {
		expect(usableWidth(0)).toBe(1);
		expect(usableWidth(-8)).toBe(1);
		expect(usableWidth(12.9)).toBe(12);
	});
});

describe("clip", () => {
	test("returns a fitting plain line untouched and adds no reset to a plain cut", () => {
		expect(clip("short", 10)).toBe("short");
		const cut = clip("a line too long for the frame", 12);
		expect(visibleWidth(cut)).toBeLessThanOrEqual(12);
		expect(cut.endsWith("…")).toBe(true);
		expect(cut).toBe(stripTerminalSequences(cut));
	});

	test("measures a CJK line in columns, not characters", () => {
		const cut = clip("计划管理用来测宽度", 9);
		expect(visibleWidth(cut)).toBeLessThanOrEqual(9);
		expect(cut.endsWith("…")).toBe(true);
	});

	test("keeps the escapes of a themed line so the style closes where it should", () => {
		const themed = "\u001b[31mhello world\u001b[0m";
		const cut = clip(themed, 5);
		expect(visibleWidth(cut)).toBeLessThanOrEqual(5);
		expect(cut).toContain("\u001b[");
	});
});

describe("clipLine", () => {
	const path = "example.com/retry-policy";

	test("keeps the opening words in end mode and both ends in middle mode", () => {
		expect(clipLine("a sentence that runs past the frame", 12)).toStartWith("a sentence");
		const middle = clipLine(path, 10, "middle");
		expect(visibleWidth(middle)).toBeLessThanOrEqual(10);
		expect(middle).toContain("…");
		expect(middle).toStartWith("examp");
		expect(middle.endsWith("licy")).toBe(true);
	});

	test("passes a fitting line through in either mode", () => {
		expect(clipLine(path, 60, "middle")).toBe(path);
		expect(clipLine(path, 60, "end")).toBe(path);
	});
});

describe("cells", () => {
	test("edges anchors the value at the margin and keeps it when the label is long", () => {
		const wide = cells(["mode", "bytefly-warm"], 30);
		expect(visibleWidth(wide)).toBe(30);
		expect(wide.endsWith("bytefly-warm")).toBe(true);

		const tight = cells(["a very long label for the row", "value"], 24);
		expect(visibleWidth(tight)).toBeLessThanOrEqual(24);
		expect(tight.endsWith("value")).toBe(true);
	});

	test("pair spends the gap before the value loses anything", () => {
		expect(cells(["label", "value"], 30, { align: "pair", gap: 2 })).toBe("label  value");
		const tight = cells(["longer-label", "value"], 9, { align: "pair", gap: 2 });
		expect(visibleWidth(tight)).toBeLessThanOrEqual(9);
		expect(tight.endsWith("value")).toBe(true);
	});

	test("drop keeps whole cells, marks the loss, and never drops the first", () => {
		const dropped = cells(["one", "two", "three", "four"], 12, { align: "drop", separator: " · " });
		expect(visibleWidth(dropped)).toBeLessThanOrEqual(12);
		expect(dropped).toContain("·");
		expect(dropped).toContain("…");
		expect(dropped).not.toContain("three");
		expect(dropped).not.toContain("four");

		const lone = cells(["a-very-long-first-cell", "second"], 8, { align: "drop" });
		expect(visibleWidth(lone)).toBeLessThanOrEqual(8);
		expect(lone.startsWith("a-very")).toBe(true);
	});

	test("drop leaves a line that fits alone", () => {
		expect(cells(["a", "b"], 40, { align: "drop" })).toBe("a b");
	});
});

describe("padTo", () => {
	test("pads to the exact width and never truncates", () => {
		expect(padTo("ab", 5)).toBe("ab   ");
		expect(padTo("abcdef", 3)).toBe("abcdef");
		expect(visibleWidth(padTo("计划", 6))).toBe(6);
	});
});

describe("label", () => {
	test("sanitizes by provenance before clipping", () => {
		expect(label("a\nb", { width: 10 })).toBe("a b");
		// Prose turns ESC into a space and keeps the printable tail; program output removes the sequence whole.
		expect(label("a\u001b[31mred", { width: 20 })).toBe("a [31mred");
		expect(label("a\u001b[31mred", { kind: "program", width: 20 })).toBe("ared");
	});

	test("clips the sanitized line to the width", () => {
		const cut = label("a label far wider than the frame", { width: 10 });
		expect(visibleWidth(cut)).toBeLessThanOrEqual(10);
		expect(cut.endsWith("…")).toBe(true);
	});
});

describe("asLines", () => {
	test("normalizes one drawn row to its lines", () => {
		expect(asLines("one")).toEqual(["one"]);
		const lines = ["one", "two"];
		expect(asLines(lines)).toBe(lines);
	});
});

describe("flowCells", () => {
	test("wraps whole cells and clips one wider than the frame", () => {
		const lines = flowCells(["one", "two", "three"], 8);
		expect(lines).toHaveLength(2);
		expect(lines[0]).toBe("onetwo");
		expect(lines[1]).toBe("three");
		for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(8);

		const over = flowCells(["a-cell-wider-than-the-line"], 6);
		expect(over).toHaveLength(1);
		expect(visibleWidth(over[0] ?? "")).toBeLessThanOrEqual(6);
	});
});

describe("isBlank", () => {
	test("counts a painted whitespace line as blank and content as not", () => {
		expect(isBlank("")).toBe(true);
		expect(isBlank("   ")).toBe(true);
		expect(isBlank("\u001b[41m   \u001b[0m")).toBe(true);
		expect(isBlank(" x ")).toBe(false);
	});
});

describe("bodyIndent", () => {
	test("clamps the indent so the prefix always leaves one column", () => {
		expect(bodyIndent(2, 10)).toBe(BODY_INDENT);
		expect(bodyIndent(10, 5)).toBe(4);
		expect(bodyIndent(0, 5)).toBe(0);
	});
});

describe("indentBlockLines", () => {
	test("leads with the headline at the outer indent and keeps every line inside the width", () => {
		const lines = indentBlockLines(["", "  ", "read src/a.ts", "done"], 20, { indent: 4, headline: true });
		expect(lines[0]).toBe("  read src/a.ts");
		expect(lines[1]?.startsWith("    ")).toBe(true);
		for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(20);
	});

	test("puts the rail in the first body column and keeps a call continuation plain", () => {
		const rail = "│";
		const lines = indentBlockLines(["call line", "", "body"], 20, {
			indent: BODY_INDENT,
			rail,
			railAfterCall: true,
		});
		expect(lines[0]).toBe("  call line");
		expect(lines[2]).toBe(`${rail} body`);
	});

	test("drops trailing blank lines unless asked not to, and never touches an image line", () => {
		const image = "\u001b_Gi=1;AAAA\u001b\\";
		const trimmed = indentBlockLines(["x", "", "   "], 20, { indent: 2 });
		expect(trimmed).toEqual(["  x"]);
		const kept = indentBlockLines(["x", ""], 20, { indent: 2, trimTrailing: false });
		expect(kept).toHaveLength(2);
		expect(indentBlockLines([image], 4, { indent: 2 })).toEqual([image]);
	});

	test("measures wide glyphs in columns instead of string length", () => {
		const lines = indentBlockLines(["漢字漢字漢字漢字"], 10, { indent: 2 });
		expect(lines).toHaveLength(1);
		expect(visibleWidth(lines[0] ?? "")).toBeLessThanOrEqual(10);
	});

	test("clips a body line with the caller's mark and a headline with the ellipsis", () => {
		const lines = indentBlockLines(["a long body line", "headline that runs long"], 12, {
			indent: 2,
			headline: true,
			bodyClip: "…",
		});
		for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(12);
		expect(lines.map((line) => stripTerminalSequences(line)).every((line) => line.endsWith("…"))).toBe(true);
	});
});

describe("ROW_HOLD", () => {
	test("stays the label floor rows spend the anchor on", () => {
		expect(ROW_HOLD).toBeGreaterThan(0);
		expect(ROW_HOLD).toBeLessThan(48);
	});
});
