/**
 * The frame's arithmetic and its chrome: a viewport the getter re-reads, hints
 * that drop whole keys instead of cutting one, the title rule that keeps a
 * judgement whole or drops it, the cost every section spends, and the one order
 * `placeSections` draws them in.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import {
	bodyLines,
	frameCost,
	headerLine,
	placeSections,
	screenFooter,
	screenFrame,
	screenHint,
	summaryRow,
	viewportRows,
} from "./frame.ts";
import { GLYPHS } from "./glyphs.ts";

/** An identity theme that records the token each painted run asked for. */
function recording(): { theme: Theme; tokens: string[] } {
	const tokens: string[] = [];
	const theme = {
		fg: (token: string, text: string) => {
			tokens.push(token);
			return text;
		},
		bold: (text: string) => text,
		bg: (_token: string, text: string) => text,
	} as unknown as Theme;
	return { theme, tokens };
}

describe("viewportRows", () => {
	test("fills the terminal minus chrome, clamped to one row", () => {
		expect(viewportRows(20, { chrome: 5, fallback: 14 })).toBe(15);
		expect(viewportRows(4, { chrome: 10, fallback: 14 })).toBe(1);
	});

	test("reads a getter on every call so a resize is the next frame's", () => {
		let rows = 20;
		const source = (): number => rows;
		expect(viewportRows(source, { chrome: 5, fallback: 14 })).toBe(15);
		rows = 30;
		expect(viewportRows(source, { chrome: 5, fallback: 14 })).toBe(25);
	});

	test("falls back when the height is unknown, zero or not finite", () => {
		expect(viewportRows(undefined, { chrome: 5, fallback: 14 })).toBe(14);
		expect(viewportRows(0, { chrome: 5, fallback: 14 })).toBe(14);
		expect(viewportRows(Number.NaN, { chrome: 5, fallback: 14 })).toBe(14);
		expect(viewportRows(3, { chrome: 0, fallback: 0 })).toBe(3);
		expect(viewportRows(undefined, { chrome: 0, fallback: 0 })).toBe(1);
	});
});

describe("screenHint", () => {
	test("keeps whole hints that fit and drops the tail keys instead of cutting one", () => {
		const { theme } = recording();
		const hints = ["Esc close", "j/k move", "Enter open"];
		const wide = screenHint(theme, 40, hints);
		expect(wide).toContain("Esc close");
		expect(wide).toContain("j/k move");
		expect(wide).toContain("Enter open");
		expect(wide).not.toContain(GLYPHS.overflow);
		expect(visibleWidth(wide)).toBeLessThanOrEqual(40);

		const narrow = screenHint(theme, 14, hints);
		expect(narrow).toContain("Esc close");
		expect(narrow).not.toContain("j/k");
		expect(narrow).toContain(GLYPHS.overflow);
		expect(visibleWidth(narrow)).toBeLessThanOrEqual(14);
	});

	test("spends the separator before the drop mark only when it fits beside the kept hints", () => {
		const { theme } = recording();
		const hints = ["Esc close", "j/k move"];
		const spaced = screenHint(theme, 20, hints);
		expect(spaced).toContain(`Esc close · ${GLYPHS.overflow}`);
		const tight = screenHint(theme, 12, hints);
		expect(tight).toContain(`Esc close${GLYPHS.overflow}`);
		expect(visibleWidth(tight)).toBeLessThanOrEqual(12);
	});

	test("always keeps the first hint, however narrow, and clips it to the width", () => {
		const { theme } = recording();
		const line = screenHint(theme, 6, ["Esc close", "j/k move"], 2);
		expect(visibleWidth(line)).toBeLessThanOrEqual(6);
		expect(line.trim().length).toBeGreaterThan(0);
		const deep = screenHint(theme, 4, ["Esc close"], 10);
		expect(visibleWidth(deep)).toBeLessThanOrEqual(4);
	});

	test("paints an object hint in its role and plain hints faint", () => {
		const { theme, tokens } = recording();
		const line = screenHint(theme, 40, ["Esc close", { text: "Enter open", color: "accent" }]);
		expect(line).toContain("Enter open");
		expect(tokens).toContain("accent");
		expect(tokens).toContain("dim");
	});
});

describe("summaryRow", () => {
	test("answers with nothing when the screen declares no cells", () => {
		const { theme } = recording();
		expect(summaryRow(theme, [], 40)).toBeUndefined();
	});

	test("joins cells at the indent and drops whole cells with a marked loss", () => {
		const { theme } = recording();
		const wide = summaryRow(theme, ["Here 3", "Mine 1"], 40);
		expect(wide).toContain("Here 3");
		expect(wide).toContain("Mine 1");
		expect(visibleWidth(wide ?? "")).toBeLessThanOrEqual(40);

		const narrow = summaryRow(theme, ["Here 3", "Mine 1"], 10);
		expect(narrow).toContain(GLYPHS.overflow);
		expect(narrow).not.toContain("Mine 1");
		expect(visibleWidth(narrow ?? "")).toBeLessThanOrEqual(10);
	});
});

describe("headerLine", () => {
	test("draws a plain title rule when there is no attention run", () => {
		const { theme } = recording();
		const line = headerLine(theme, 30, "Jobs");
		expect(line).toContain("Jobs");
		expect(line).toContain(GLYPHS.ruleFill);
		expect(visibleWidth(line)).toBe(30);
	});

	test("keeps the attention run at the right edge when it fits", () => {
		const { theme } = recording();
		const line = headerLine(theme, 40, "Jobs", ["not on the bus", { text: "1 waiting", color: "warn" }]);
		expect(line).toContain("not on the bus");
		expect(line).toContain("1 waiting");
		expect(visibleWidth(line)).toBe(40);
	});

	test("drops the whole run when the title and run cannot share the row", () => {
		const { theme } = recording();
		const line = headerLine(theme, 16, "Jobs", ["project untrusted"]);
		expect(line).toContain("Jobs");
		expect(line).not.toContain("project");
		expect(visibleWidth(line)).toBeLessThanOrEqual(16);
	});
});

describe("screenFooter", () => {
	test("closes a screen with a blank, the hint and a full-width rule", () => {
		const { theme } = recording();
		const rows = screenFooter(theme, 12, "Esc close");
		expect(rows).toHaveLength(3);
		expect(rows[0]).toBe("");
		expect(rows[1]).toBe("Esc close");
		expect(rows[2]).toBe(GLYPHS.ruleFill.repeat(12));
	});
});

describe("frameCost", () => {
	test("counts the title and footer alone for a plain frame", () => {
		expect(frameCost()).toBe(4);
	});

	test("adds the summary and its blank, the lead rows, and the detail block", () => {
		expect(frameCost({ summary: true })).toBe(6);
		expect(frameCost({ summary: true, summaryBlank: false })).toBe(5);
		expect(frameCost({ lead: 2 })).toBe(6);
		expect(frameCost({ detail: 2 })).toBe(7);
		expect(frameCost({ detail: 2, detailBlank: false })).toBe(6);
		expect(frameCost({ detail: 0 })).toBe(4);
	});
});

describe("placeSections", () => {
	test("draws the sections in the frame's one order with its own blanks", () => {
		const { theme } = recording();
		const lines = placeSections({
			theme,
			width: 30,
			header: "TITLE",
			summary: "SUMMARY",
			lead: ["LEAD"],
			body: ["BODY"],
			range: "RANGE",
			detail: ["DETAIL"],
			hint: "HINT",
		});
		expect(lines).toEqual([
			"TITLE",
			"SUMMARY",
			"",
			"LEAD",
			"BODY",
			"RANGE",
			"",
			"DETAIL",
			"",
			"HINT",
			GLYPHS.ruleFill.repeat(30),
		]);
	});

	test("omits the summary blank when asked and an empty detail block entirely", () => {
		const { theme } = recording();
		const lines = placeSections({
			theme,
			width: 20,
			header: "TITLE",
			summary: "SUMMARY",
			summaryBlank: false,
			body: ["BODY"],
			detail: [],
			hint: "HINT",
		});
		expect(lines).toEqual(["TITLE", "SUMMARY", "BODY", "", "HINT", GLYPHS.ruleFill.repeat(20)]);
	});
});

describe("screenFrame", () => {
	test("budgets the body from the height and reports the rows it left", () => {
		const { theme } = recording();
		const framed = screenFrame({
			theme,
			width: 30,
			height: 8,
			title: "Jobs",
			body: ["r1", "r2", "r3", "r4", "r5", "r6"],
			hint: "Esc close",
		});
		expect(framed.bodyRows).toBe(4);
		expect(framed.lines).toHaveLength(8);
		expect(framed.lines).toContain("r4");
		expect(framed.lines).not.toContain("r5");
		expect(framed.lines.at(-2)).toContain("Esc close");
	});

	test("keeps the whole body when no height is given", () => {
		const { theme } = recording();
		const framed = screenFrame({
			theme,
			width: 30,
			title: "Jobs",
			body: ["r1", "r2", "r3"],
			hint: "Esc close",
		});
		expect(framed.bodyRows).toBe(3);
		expect(framed.lines).toContain("r3");
	});
});

describe("bodyLines", () => {
	test("renders nothing for an absent inner and indents the width the frame leaves", () => {
		expect(bodyLines(undefined, 20)).toEqual([]);
		let asked = 0;
		const inner = {
			render(width: number): string[] {
				asked = width;
				return [`w=${width}`];
			},
			invalidate(): void {},
		};
		expect(bodyLines(inner, 20, 4)).toEqual(["w=16"]);
		expect(asked).toBe(16);
		expect(bodyLines(inner, 2, 10)).toEqual(["w=1"]);
	});
});
