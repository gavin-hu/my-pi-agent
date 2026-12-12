/**
 * Fitting text to columns: one row of cells in each of its three modes, whole cells onto
 * one line, pad, and clip. Every helper here is judged by columns, never by literal padding.
 */

import { describe, expect, test } from "bun:test";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { columnOf, SAMPLES, WIDTHS } from "../../../../../test/helpers/columns.ts";
import {
	cells,
	clip,
	clipLine,
	flowCells,
	type Kind,
	label,
	LABEL_WIDTH,
	padTo,
	sanitizeFor,
	TEXT_POLICY,
} from "./fit.ts";

describe("clip", () => {
	test("keeps text that fits and marks a cut with an ellipsis", () => {
		expect(clip("Extensions", 10)).toBe("Extensions");
		// A plain input gives plain text back: the resets a terminal library adds around the mark are
		// what a later sanitizer turns into printable `[0m`, so they never leave this function.
		expect(clip("Extensions", 6)).toBe("Exten…");
	});

	test("never exceeds the width, even for wide and themed characters", () => {
		for (const width of WIDTHS) {
			for (const sample of SAMPLES) {
				expect(visibleWidth(clip(sample, width))).toBeLessThanOrEqual(width);
			}
		}
	});
});

describe("clipLine: middle", () => {
	test("keeps text that fits untouched", () => {
		expect(clipLine("example.com/retry", 40, "middle")).toBe("example.com/retry");
	});

	test("keeps the head and the tail of a long path", () => {
		const out = stripTerminalSequences(clipLine("https://example.com/docs/guides/retry-policy", 24, "middle"));
		expect(out.startsWith("https://")).toBe(true);
		expect(out.endsWith("policy")).toBe(true);
		expect(out).toContain("…");
	});

	test("never exceeds the width, even for wide and themed characters", () => {
		for (const width of WIDTHS) {
			for (const sample of SAMPLES) {
				expect(visibleWidth(clipLine(sample, width, "middle"))).toBeLessThanOrEqual(width);
			}
		}
	});

	test("keeps a themed string coloured on both halves", () => {
		const red = "\u001b[31m";
		const reset = "\u001b[39m";
		const out = clipLine(`${red}https://example.com/docs/retry-policy${reset}`, 24, "middle");
		expect(out.split(red).length - 1).toBeGreaterThanOrEqual(2);
		expect(visibleWidth(out)).toBeLessThanOrEqual(24);
	});

	test("degrades to a plain clip when there is no room for both ends", () => {
		expect(stripTerminalSequences(clipLine("example.com/retry", 1, "middle"))).toBe("…");
		expect(visibleWidth(clipLine("example.com/retry", 2, "middle"))).toBeLessThanOrEqual(2);
	});
});

describe("padTo", () => {
	test("pads to the exact width and leaves longer text untouched", () => {
		expect(visibleWidth(padTo("ab", 10))).toBe(10);
		expect(padTo("ab", 10).startsWith("ab")).toBe(true);
		expect(visibleWidth(padTo("abcdefghijkl", 4))).toBeGreaterThan(4);
	});

	test("treats a wide glyph as two columns", () => {
		expect(visibleWidth(padTo("日本", 6))).toBe(6);
	});
});

describe("label: prose", () => {
	test("collapses to one line and clips at the label width", () => {
		expect(label("a\nb\tc")).toBe("a b c");
		expect(label("a\u0007b")).toBe("a b");
		expect(visibleWidth(label("x".repeat(LABEL_WIDTH + 20)))).toBe(LABEL_WIDTH);
	});

	test("takes a narrower width without dropping the sanitizer", () => {
		expect(label("a\nb", { width: 4 })).toBe("a b");
		expect(visibleWidth(label("x".repeat(20), { width: 6 }))).toBe(6);
	});
});

describe("label: provenance", () => {
	test("program text loses an escape sequence whole, so no printable tail is left behind", () => {
		expect(label("a\u001b[31mb\u0007c", { kind: "program" })).toBe("ab c");
		expect(sanitizeFor("program", "x\u001b]0;title\u0007y")).toBe("xy");
	});

	test("prose text flattens a control character instead of removing the run", () => {
		expect(sanitizeFor("prose", "a\nb\tc")).toBe("a b c");
	});

	test("typed text is what the caller built, and is left alone", () => {
		expect(sanitizeFor("typed", "a\u0007b")).toBe("a\u0007b");
		expect(label("plain", { kind: "typed" })).toBe("plain");
	});

	test("every kind has a sanitizer, and there are no others", () => {
		const kinds: Kind[] = ["prose", "program", "typed"];
		expect(Object.keys(TEXT_POLICY).sort()).toEqual([...kinds].sort());
	});
});

describe("cells: edges", () => {
	test("pushes the last cell to the edge with a gap before it", () => {
		const line = cells(["ab", "yz"], 10);
		expect(line.startsWith("ab")).toBe(true);
		expect(line.endsWith("yz")).toBe(true);
		expect(columnOf(line, "yz")).toBe(8);
		expect(visibleWidth(line)).toBe(10);
	});

	test("clips the run before the last anchor", () => {
		const line = cells(["a-very-long-left-cell", "right"], 12);
		expect(line.endsWith("right")).toBe(true);
		expect(visibleWidth(line)).toBe(12);
	});

	test("keeps the last anchor when only it fits", () => {
		expect(stripTerminalSequences(cells(["left", "a-long-right-anchor"], 8))).toBe("a-long-…");
	});

	test("an empty last cell means no trailing padding", () => {
		expect(cells(["left", ""], 10)).toBe("left");
		expect(visibleWidth(cells(["left", ""], 10))).toBe(4);
	});

	test("joins a middle run with the separator", () => {
		const line = cells(["a", "b", "c"], 10);
		expect(line.startsWith("a b")).toBe(true);
		expect(line.endsWith("c")).toBe(true);
		expect(visibleWidth(line)).toBe(10);
	});

	test("a single cell is left where it is", () => {
		expect(cells(["only"], 10)).toBe("only");
		expect(cells([], 10)).toBe("");
	});

	test("every result fits the width", () => {
		for (const width of WIDTHS) {
			for (const sample of SAMPLES) {
				expect(visibleWidth(cells([sample, "yz"], width))).toBeLessThanOrEqual(width);
			}
		}
	});
});

describe("cells: pair", () => {
	test("keeps the two cells together with the gap between", () => {
		const line = cells(["ab", "yz"], 10, { align: "pair" });
		expect(line.startsWith("ab")).toBe(true);
		expect(line.endsWith("yz")).toBe(true);
		expect(columnOf(line, "yz")).toBe(4);
	});

	test("clips the run before the last cell loses anything", () => {
		const line = cells(["a-very-long-left-cell", "right"], 12, { align: "pair" });
		expect(stripTerminalSequences(line).endsWith("right")).toBe(true);
		expect(stripTerminalSequences(line)).toContain("…");
		expect(visibleWidth(line)).toBeLessThanOrEqual(12);
	});

	test("keeps the value when only it fits", () => {
		expect(stripTerminalSequences(cells(["label", "value"], 4, { align: "pair" }))).toBe("val…");
		expect(stripTerminalSequences(cells(["label", "yz"], 2, { align: "pair" }))).toBe("yz");
	});

	test("an empty last cell means no gap and no padding", () => {
		expect(cells(["left", ""], 10, { align: "pair" })).toBe("left");
	});

	test("does not pad the line to the width", () => {
		const line = cells(["ab", "yz"], 40, { align: "pair" });
		expect(line).toBe("ab  yz");
		expect(visibleWidth(line)).toBeLessThan(40);
	});

	test("every result fits the width", () => {
		for (const width of WIDTHS) {
			for (const sample of SAMPLES) {
				expect(visibleWidth(cells([sample, "yz"], width, { align: "pair" }))).toBeLessThanOrEqual(width);
			}
		}
	});
});

describe("flowCells", () => {
	test("packs whole cells greedily and wraps at the width", () => {
		expect(flowCells(["a", "b", "c"], 2)).toEqual(["ab", "c"]);
	});

	test("keeps every cell when they all fit", () => {
		expect(flowCells(["a", "b", "c"], 10)).toEqual(["abc"]);
	});

	test("clips an over-wide cell instead of splitting it", () => {
		const lines = flowCells(["wide-cell"], 4);
		expect(lines).toHaveLength(1);
		expect(visibleWidth(lines[0] ?? "")).toBeLessThanOrEqual(4);
	});

	test("always returns at least one line", () => {
		expect(flowCells([], 10)).toEqual([""]);
	});

	test("every line fits the width", () => {
		const cells = [" alpha ", " beta ", " gamma ", " delta "];
		for (const width of WIDTHS) {
			for (const line of flowCells(cells, width)) {
				expect(visibleWidth(line)).toBeLessThanOrEqual(width);
			}
		}
	});
});

describe("cells: drop", () => {
	test("drops trailing cells whole instead of clipping one", () => {
		expect(cells(["alpha", "beta"], 20, { align: "drop" })).toBe("alpha beta");
	});

	test("marks a dropped cell with the overflow cell, priced into the width", () => {
		expect(cells(["alpha", "beta", "gamma"], 11, { align: "drop" })).toBe("alpha beta…");
		expect(visibleWidth(cells(["alpha", "beta", "gamma"], 11, { align: "drop" }))).toBe(11);
	});

	test("spends a separator before the mark only when it costs no cell", () => {
		// ` · ` is three columns: at 13 it would drop "beta", at 16 it costs nothing.
		expect(cells(["alpha", "beta", "gamma"], 13, { align: "drop", separator: " \u00b7 " })).toBe("alpha \u00b7 beta…");
		expect(cells(["alpha", "beta", "gamma"], 16, { align: "drop", separator: " \u00b7 " })).toBe(
			"alpha \u00b7 beta \u00b7 …",
		);
	});

	test("keeps the first cell even when it alone overflows", () => {
		expect(stripTerminalSequences(cells(["a-very-long-first-cell"], 8, { align: "drop" }))).toBe("a-very-…");
	});

	test("clips the first cell rather than the mark when no room is left for both", () => {
		expect(cells(["alpha", "beta"], 5, { align: "drop" })).toBe("alpha");
	});

	test("honours a custom separator", () => {
		expect(cells(["alpha", "beta"], 9, { align: "drop", separator: " \u00b7 " })).toBe("alpha \u00b7 …");
	});

	test("takes a themed overflow cell, counting its columns by what is visible", () => {
		const mark = "\u001b[2m…\u001b[22m";
		expect(stripTerminalSequences(cells(["alpha", "beta"], 7, { align: "drop", separator: " ", overflow: mark }))).toBe(
			"alpha …",
		);
	});

	test("every result fits the width", () => {
		for (const width of WIDTHS) {
			expect(
				visibleWidth(cells(["alpha", "beta", "gamma", "delta"], width, { align: "drop", separator: " | " })),
			).toBeLessThanOrEqual(width);
		}
	});
});
