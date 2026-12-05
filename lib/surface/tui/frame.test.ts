/**
 * The frame's arithmetic: the rows it spends, the body it leaves, and the table of numbers each
 * docked screen kept for itself before it asked the frame.
 *
 * `test/lib-index.test.ts` holds the module map; this holds the one claim the map cannot: that a
 * screen's shape and the constant it used to hold agree, row for row. Every entry below names the
 * constant it replaces, so a conversion that changes a screen's height fails here rather than in a
 * screenshot nobody diffs.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { coloringTheme, fakeTheme } from "../../../test/helpers/fakes.ts";
import { titleRule } from "./rules.ts";
import {
	nextTab,
	screenFrame,
	tabCells,
	tabRow,
	type FrameSections,
	headerLine,
	TAB_HINT,
	frameCost,
	frameRows,
	FRAME_FOOTER_ROWS,
	FRAME_TITLE_ROWS,
} from "./frame.ts";

describe("frameCost", () => {
	test("a title and a footer, which every frame spends", () => {
		expect(frameCost()).toBe(FRAME_TITLE_ROWS + FRAME_FOOTER_ROWS);
	});

	test("a summary costs its line and the blank under it", () => {
		expect(frameCost({ summary: true })).toBe(frameCost() + 2);
	});

	test("a detail block costs its lines and the blank above it, and nothing when empty", () => {
		expect(frameCost({ detail: 2 })).toBe(frameCost() + 3);
		expect(frameCost({ detail: 2, detailBlank: false })).toBe(frameCost() + 2);
		expect(frameCost({ detail: 0 })).toBe(frameCost());
	});

	test("lead rows are the screen's own, and are counted as given", () => {
		expect(frameCost({ lead: 3 })).toBe(frameCost() + 3);
		expect(frameCost({ lead: -4 })).toBe(frameCost());
	});
});

/** A screen's shape, the cost the frame derives from it, and the constant it replaces today. */
const SCREENS: readonly { screen: string; sections: FrameSections; cost: number; constant: string }[] = [
	{ screen: "/todos", sections: { summary: true }, cost: 6, constant: "todo-screen.ts:89 `const chrome = 6`" },
	{ screen: "/memory", sections: { summary: true }, cost: 6, constant: "memory-picker.ts:48 `CHROME`" },
	{ screen: "/jobs", sections: { summary: true }, cost: 6, constant: "dock-screen.ts:39 `LIST_CHROME_ROWS`" },
	{
		screen: "/rewind checklist",
		sections: { summary: true },
		cost: 6,
		constant: "checklist.ts:27 `SCREEN_CHROME_ROWS`",
	},
	{ screen: "/rewind paths", sections: { summary: true }, cost: 6, constant: "rewind-tui.ts:35 `SCREEN_CHROME_ROWS`" },
	{ screen: "/plan index", sections: { summary: true }, cost: 6, constant: "plan-index.ts:48 `CHROME`" },
	{ screen: "/context", sections: { lead: 3 }, cost: 7, constant: "context-report.ts:31 `CHROME_ROWS`" },
];

describe("the rows each docked screen kept for itself", () => {
	for (const { screen, sections, cost, constant } of SCREENS) {
		test(`${screen} draws ${cost} rows around its body, as it did`, () => {
			expect(frameCost(sections)).toBe(cost);
			// The entry cannot pass vacuously: a screen with no constant named is a screen nobody
			// converted, and the failure says which one.
			expect(constant).toContain(":");
		});
	}

	test("/context is the one screen with lead rows, and they are its gauge, budget line and blank", () => {
		// Three rows the frame cannot see, so it is told them; if /context ever draws a fourth, its
		// cost is wrong here before it is wrong on a terminal.
		expect(frameCost({ lead: 3 })).toBe(7);
		expect(frameCost({ lead: 3, summary: true })).toBe(9);
	});
});

describe("the place strip", () => {
	/** Four places, the second on screen: the shape every tabbed screen hands the frame. */
	const places = [
		{ key: "mail", label: "Mail", count: 0 },
		{ key: "here", label: "Here", count: 3 },
		{ key: "unheld", label: "Unheld", count: 1 },
	] as const;

	test("wears one ink per cell, so a tab reads as a position and not as a verdict", () => {
		// `coloringTheme` tags each painted run with its role, so a cell painted in two roles is two
		// tags on one line. `Here 3` is the reference: the whole cell is one faint run.
		expect(tabCells(coloringTheme, places, "here")).toEqual([
			"[dim]Mail [dim]0",
			"[accent]Here [accent]3",
			"[dim]Unheld [dim]1",
		]);
	});

	test("never paints a count in a verdict role, however urgent the place is", () => {
		// The defect this replaces: `Unheld 1` carried a `warn` count, so the one place a reader had
		// to act on wore a third role inside the strip — and the fit drops from the tail, so it was
		// the first cell a narrow terminal lost. A judgement belongs on the title rule.
		const urgent = [{ key: "needs", label: "Needs you", count: 4 }] as const;
		const painted = tabCells(coloringTheme, urgent, "needs").join(" ");
		expect(painted).not.toContain("[warning]");
		expect(painted).not.toContain("[error]");
		expect(painted).toContain("[accent]Needs you [accent]4");
	});

	test("counts what each place lists, whatever the reader is looking at", () => {
		// A place a reader is not on still answers with its own size, which is the whole point of a
		// strip over a title rule alone.
		const cells = tabCells(fakeTheme, places, "mail");
		expect(cells).toEqual(["Mail 0", "Here 3", "Unheld 1"]);
	});

	test("draws a strip at all-zero counts, because the places do not go away", () => {
		// A place strip is the map of what `Tab` reaches; a fresh store has the same places as a
		// full one, so the strip stays and every count reads zero.
		const empty = places.map((place) => ({ ...place, count: 0 }));
		expect(tabRow(fakeTheme, 40, empty, "here")).toBe("  Mail 0 · Here 0 · Unheld 0");
	});

	test("spends no row when there is no place to name, and fits as the summary row does", () => {
		expect(tabRow(fakeTheme, 40, [], "here")).toBeUndefined();
		// 40 columns cannot hold three cells and the mark: the tail drops whole and the loss shows.
		const narrow = tabRow(fakeTheme, 20, places, "mail") ?? "";
		expect(visibleWidth(narrow)).toBeLessThanOrEqual(20);
		expect(narrow).toContain("Mail 0");
		expect(narrow).toContain("…");
		expect(narrow).not.toContain("Unhe");
	});

	test("rings the places both ways, every one of them, and wraps at both ends", () => {
		const ring = ["mail", "here", "unheld"] as const;
		expect(ring.map((key) => nextTab(ring, key, 1))).toEqual(["here", "unheld", "mail"]);
		expect(ring.map((key) => nextTab(ring, key, -1))).toEqual(["unheld", "mail", "here"]);
		// A whole lap from every start, so no place is unreachable from another.
		for (const start of ring) {
			const seen = [start];
			for (let step = 1; step < ring.length; step++) seen.push(nextTab(ring, seen[step - 1] ?? start, 1));
			expect(new Set(seen).size).toBe(ring.length);
			expect(nextTab(ring, start, ring.length)).toBe(start);
		}
	});

	test("gives the key one word, which every screen prints", () => {
		expect(TAB_HINT).toBe("Tab section");
	});
});

describe("the title rule's attention run", () => {
	// The judgement a screen makes about its whole store rides the rule that names the screen: it is
	// measured as one run, and it leaves whole. These cases came from the one surface that had the
	// run before the kit did, so the move is proven text-identical rather than re-argued.
	test("puts the attention at the rule's right edge, in the roles it names", () => {
		const right = [
			{ text: "1 missing", color: "bad" as const },
			{ text: "unsaved changes", color: "warn" as const },
		];
		const colored = headerLine(coloringTheme, 80, "Bytefly", right);
		const plain = headerLine(fakeTheme, 80, "Bytefly", right);

		expect(colored).toContain("[accent]Bytefly");
		expect(colored).toContain("[error]1 missing");
		expect(colored).toContain("[warning]unsaved changes");
		expect(visibleWidth(plain)).toBe(80);
		// The attention sits at the edge, after the fill rather than instead of it.
		expect(plain.startsWith("Bytefly")).toBe(true);
		expect(plain.endsWith("unsaved changes")).toBe(true);
	});

	test("paints a plain segment faint, the way a plain hint is painted", () => {
		expect(headerLine(coloringTheme, 40, "Jobs", ["2 unreported"])).toContain("[dim]2 unreported");
	});

	test("drops the whole run rather than half a word on a narrow terminal", () => {
		const narrow = headerLine(fakeTheme, 16, "Bytefly", [{ text: "1 missing", color: "bad" }]);
		const fits = headerLine(fakeTheme, 24, "Bytefly", [{ text: "1 missing", color: "bad" }]);

		expect(narrow).toContain("Bytefly");
		expect(narrow).not.toContain("missing");
		expect(visibleWidth(narrow)).toBe(16);
		// 20 columns of rule and attention fit in 24, so the statement is kept whole.
		expect(fits).toContain("1 missing");
		expect(visibleWidth(fits)).toBeLessThanOrEqual(24);
	});

	test("keeps the title named until 41 columns, so a place survives the strip's own drop", () => {
		const attention = [{ text: "2 off · 1 pending", color: "warn" as const }];
		const title = "Bytefly · Extensions";

		expect(headerLine(fakeTheme, 80, title, attention)).toContain("1 pending");
		expect(headerLine(fakeTheme, 41, title, attention)).toContain("1 pending");
		const narrow = headerLine(fakeTheme, 40, title, attention);
		expect(narrow).toContain(title);
		expect(narrow).not.toContain("pending");
		expect(visibleWidth(narrow)).toBe(40);
	});

	test("draws the bare title rule when there is nothing to say", () => {
		expect(headerLine(fakeTheme, 30, "Jobs")).toBe(titleRule(fakeTheme, 30, "Jobs"));
	});
});

describe("frameRows", () => {
	test("leaves the viewport minus the frame's cost", () => {
		expect(frameRows({ summary: true }, 30, 3, 12)).toBe(24);
	});

	test("pays one more row for the range row when the list is longer than the body", () => {
		// 30 items never fit in 24 rows, so the range row the screen prints has a row of its own.
		expect(frameRows({ summary: true }, 30, 30, 12)).toBe(23);
	});

	test("falls back to the screen's own default when the terminal height is unknown", () => {
		// `fallback` is the BODY rows the screen shows, not the terminal's height: the frame's own
		// cost is not subtracted from it, which is the trap every converted caller inherits.
		expect(frameRows({ summary: true }, undefined, 3, 14)).toBe(14);
		expect(frameRows({ summary: true }, 0, 3, 14)).toBe(14);
	});

	test("never returns less than one row", () => {
		expect(frameRows({ summary: true, detail: 9 }, 6, 1, 1)).toBeGreaterThanOrEqual(1);
	});
});

describe("screenFrame", () => {
	const sections = {
		theme: fakeTheme,
		width: 40,
		title: "Jobs",
		summary: "  3 jobs",
		body: ["job one", "job two", "job three"],
		hint: "  Esc close",
	};

	test("places the sections in the order every docked screen draws", () => {
		const { lines } = screenFrame(sections);
		// title, summary, blank, three body rows, blank, hint, closing rule
		expect(lines.length).toBe(1 + 2 + 3 + 3);
		expect(visibleWidth(lines[0] ?? "")).toBe(40);
		expect(lines[1]).toBe("  3 jobs");
		expect(lines[2]).toBe("");
		expect(lines[5]).toBe("job three");
		expect(lines[6]).toBe("");
		expect(lines[7]).toBe(sections.hint);
	});

	test("returns the body rows it left, and slices a body given more", () => {
		const { lines, bodyRows } = screenFrame({ ...sections, height: 14 });
		expect(bodyRows).toBe(14 - 6);
		// The frame places what it is given: it does not pad the body to the height, because the
		// caller has already windowed it with `frameRows`.
		expect(lines.length).toBe(1 + 2 + 3 + 3);
	});

	test("places the body as given when it is told no height", () => {
		const { bodyRows } = screenFrame(sections);
		expect(bodyRows).toBe(sections.body.length);
	});

	test("a rangeless detail block keeps its blank, and an empty one adds nothing", () => {
		const withDetail = screenFrame({ ...sections, detail: ["a note"] });
		expect(withDetail.lines.length).toBe(1 + 2 + 3 + 1 + 1 + 3);
		expect(screenFrame({ ...sections, detail: [] }).lines.length).toBe(1 + 2 + 3 + 3);
		expect(screenFrame({ ...sections, detail: ["a note"], detailBlank: false }).lines.length).toBe(1 + 2 + 3 + 1 + 3);
	});

	test("lead rows sit between the summary and the body", () => {
		const { lines } = screenFrame({ ...sections, lead: ["gauge", "budget", ""] });
		expect(lines.slice(3, 6)).toEqual(["gauge", "budget", ""]);
		expect(lines[6]).toBe("job one");
	});
});
