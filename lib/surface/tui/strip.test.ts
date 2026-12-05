/**
 * The strip: the cells, the ring, and the one word the hint row gives `Tab`.
 *
 * The rule these cases hold is
 * [`docs/design-system.md`](../../../docs/design-system.md#a-tab-strip-is-the-summary-row): a cell is
 * a place and its count and never a verdict, one ink per cell, the strip still drawn at zero, and the
 * loss marked when the width runs out. The frame's arithmetic is `frame.test.ts`'s; this is the row
 * that arithmetic spends.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { coloringTheme, fakeTheme } from "../../../test/helpers/fakes.ts";
import { nextTab, TAB_HINT, tabCells, tabRow } from "./strip.ts";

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
