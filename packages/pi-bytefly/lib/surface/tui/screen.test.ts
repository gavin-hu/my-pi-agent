/**
 * The one walk every docked screen shares: a body is priced by the rows it
 * declares, every row is taken whole, the detail block goes before the summary's
 * blank and the range row before the hint, and a strip replaces a summary.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { GLYPHS } from "./glyphs.ts";
import { clip } from "./fit.ts";
import { DEFAULT_BODY_ROWS, placeScreen, type Screen, screenComponent } from "./screen.ts";

const theme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

const ROWS = ["r1", "r2", "r3"];

function screen(overrides: Partial<Screen<string>> = {}): Screen<string> {
	return {
		title: "Jobs",
		body: { rows: ROWS, line: (row, width) => clip(row, width), empty: "No jobs." },
		hint: ["Esc close"],
		...overrides,
	};
}

describe("placeScreen", () => {
	test("draws the title, the body and the footer in order and reports the window it showed", () => {
		const placed = placeScreen(screen(), { theme, width: 30 });
		expect(placed.lines[0]).toContain("Jobs");
		expect(placed.lines.slice(1, 4)).toEqual(ROWS);
		expect(placed.lines.slice(-3)).toEqual(["", "  Esc close", GLYPHS.ruleFill.repeat(30)]);
		expect(placed.shown).toBe(3);
		expect(placed.room).toBe(DEFAULT_BODY_ROWS);
		expect(placed.from).toBe(0);
	});

	test("takes whole rows only and stops one row before the budget", () => {
		const rows = ["a", "b", "c", "d", "e"];
		const twoLine = placeScreen(
			screen({
				body: { rows, line: (row) => [row, `${row}!`], empty: "No jobs." },
			}),
			{ theme, width: 30, height: 8 },
		);
		// 8 terminal rows − 4 chrome = a 4-row body budget: two double rows fit, a third does not.
		expect(twoLine.room).toBe(4);
		expect(twoLine.shown).toBe(2);
		expect(twoLine.lines).toContain("b!");
		expect(twoLine.lines).not.toContain("c");
		expect(twoLine.lines).toHaveLength(8);
	});

	test("clamps a requested start into the rows and shows from there", () => {
		const placed = placeScreen(screen({ body: { rows: ROWS, line: (row) => row, empty: "", from: 1 } }), {
			theme,
			width: 30,
		});
		expect(placed.from).toBe(1);
		expect(placed.shown).toBe(2);
		expect(placed.lines).toContain("r2");
		expect(placed.lines).not.toContain("r1");
	});

	test("draws the empty state for a body that holds nothing", () => {
		const placed = placeScreen(screen({ body: { rows: [], line: (row: string) => row, empty: "No jobs." } }), {
			theme,
			width: 30,
		});
		expect(placed.shown).toBe(0);
		expect(placed.lines.some((line) => line.includes("No jobs."))).toBe(true);
	});

	test("sheds the detail block first, then the summary blank, keeping the hint and closing rule", () => {
		const tall = placeScreen(
			screen({
				summary: ["3 jobs"],
				detail: ["detail note one", "detail note two"],
			}),
			{ theme, width: 30, height: 12 },
		);
		expect(tall.lines).toContain("detail note one");
		expect(tall.lines.at(-2)).toContain("Esc close");

		const squeezed = placeScreen(
			screen({
				summary: ["3 jobs"],
				detail: ["detail note one", "detail note two"],
			}),
			{ theme, width: 30, height: 9 },
		);
		// 9 rows: summary 2 + footer 3 + title 1 = 6 chrome, leaving 3 — the detail block is gone.
		expect(squeezed.lines.some((line) => line.includes("detail note"))).toBe(false);
		expect(squeezed.lines.at(-2)).toContain("Esc close");
		expect(squeezed.lines).toHaveLength(9);

		const tighter = placeScreen(screen({ summary: ["3 jobs"], detail: ["detail note one"] }), {
			theme,
			width: 30,
			height: 8,
		});
		// The summary's blank goes next: the summary sits right above the body.
		expect(tighter.lines[1]).toBe("  3 jobs");
		expect(tighter.lines[2]).toBe("r1");
		expect(tighter.lines).toHaveLength(8);
	});

	test("keeps the detail block's blank above it when there is room", () => {
		const placed = placeScreen(screen({ detail: ["detail note"] }), { theme, width: 30, height: 20 });
		const detailAt = placed.lines.findIndex((line) => line.includes("detail note"));
		expect(detailAt).toBeGreaterThan(0);
		expect(placed.lines[detailAt - 1]).toBe("");
	});

	test("reserves the range row and drops it when the body would starve", () => {
		const tall = placeScreen(
			screen({ range: (from, shown) => `showing ${from + 1}–${from + shown} of 9`, summary: ["9 jobs"] }),
			{ theme, width: 30, height: 20 },
		);
		expect(tall.lines).toContain("showing 1–3 of 9");
		expect(tall.room).toBe(20 - 6 - 1);

		const tight = placeScreen(screen({ range: "showing 1–3 of 9", summary: ["9 jobs"] }), {
			theme,
			width: 30,
			height: 8,
		});
		expect(tight.lines.some((line) => line.includes("showing"))).toBe(false);
		expect(tight.shown).toBe(3);
		expect(tight.lines).toHaveLength(8);
	});

	test("asks the range callback once on its final window and returns the row when it says nothing", () => {
		let asked = 0;
		const rows = ["r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8"];
		const withRange = placeScreen(
			screen({
				body: { rows, line: (row) => row, empty: "No jobs." },
				range: () => {
					asked += 1;
					return "showing 1–5 of 8";
				},
			}),
			{ theme, width: 30, height: 10 },
		);
		// Height 10 − frame 4 − one range row leaves 5 body rows, and the callback is asked once.
		expect(asked).toBe(1);
		expect(withRange.room).toBe(5);
		expect(withRange.shown).toBe(5);
		expect(withRange.lines).toContain("showing 1–5 of 8");

		asked = 0;
		const noRange = placeScreen(
			screen({
				body: { rows, line: (row) => row, empty: "No jobs." },
				range: () => {
					asked += 1;
					return undefined;
				},
			}),
			{ theme, width: 30, height: 10 },
		);
		// The reserved range row goes back to the body when the callback has nothing to draw.
		expect(asked).toBe(1);
		expect(noRange.room).toBe(6);
		expect(noRange.shown).toBe(6);
	});

	test("draws a prebuilt summary line, honours summaryBlank, and can draw nothing for an empty body", () => {
		const placed = placeScreen(screen({ summary: ["ignored cells"], summaryLine: "  PREBUILT", summaryBlank: false }), {
			theme,
			width: 30,
		});
		expect(placed.lines[1]).toBe("  PREBUILT");
		expect(placed.lines[2]).toBe("r1");

		const bare = placeScreen(
			screen({ body: { rows: [], line: (row: string) => row, empty: false }, hint: "Esc close" }),
			{ theme, width: 30 },
		);
		// Title, the footer's blank, the hint, the rule: no empty-state row was invented.
		expect(bare.lines).toHaveLength(4);
		expect(bare.lines[1]).toBe("");
		expect(bare.lines.join("\n")).not.toContain("No jobs.");
	});

	test("draws a place strip in place of a summary and drops an over-wide attention whole", () => {
		const placed = placeScreen(
			screen({
				strip: {
					places: [
						{ key: "here", label: "Here", count: 3 },
						{ key: "mine", label: "Mine", count: 1 },
					],
					active: "here",
				},
				summary: ["summary-fact"],
				attention: ["project untrusted"],
			}),
			{ theme, width: 40 },
		);
		expect(placed.lines[1]).toContain("Here 3");
		expect(placed.lines[1]).toContain("Mine 1");
		expect(placed.lines.join("\n")).not.toContain("summary-fact");
		expect(placed.lines[0]).toContain("project untrusted");

		const narrow = placeScreen(screen({ attention: ["project untrusted"] }), { theme, width: 16 });
		expect(narrow.lines[0]).toContain("Jobs");
		expect(narrow.lines[0]).not.toContain("project");
	});

	test("pads the body to its declared minimum so a tab switch cannot resize the dock", () => {
		const placed = placeScreen(
			screen({
				body: { rows: ["only"], line: (row) => row, empty: "", minRows: 4 },
			}),
			{ theme, width: 30, height: 20 },
		);
		// Title 1 + body 4 + footer 3.
		expect(placed.lines).toHaveLength(8);
		expect(placed.lines.slice(2, 5).every((line) => line === "")).toBe(true);
	});

	test("fits every line to the width, even when the terminal is one column", () => {
		const placed = placeScreen(screen(), { theme, width: 1 });
		for (const line of placed.lines) expect(visibleWidth(line)).toBeLessThanOrEqual(1);
	});
});

describe("screenComponent", () => {
	test("asks for the screen on every render and drops its placement on invalidate", () => {
		let rows = ["alpha"];
		const mounted = screenComponent(
			(): Screen<string> => ({
				title: "Jobs",
				body: { rows, line: (row) => row, empty: "No jobs." },
				hint: ["Esc close"],
			}),
			{ theme },
		);
		const first = mounted.render(30);
		expect(first).toContain("alpha");
		expect(mounted.placed?.shown).toBe(1);

		rows = ["alpha", "beta"];
		const second = mounted.render(30);
		expect(second).toContain("beta");
		expect(mounted.placed?.shown).toBe(2);

		mounted.invalidate();
		expect(mounted.placed).toBeUndefined();
	});
});
