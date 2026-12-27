/**
 * The place strip: one ink per cell, the ring that wraps at both ends, the
 * table's four readers, and the row that drops whole cells on a narrow terminal.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { GLYPHS } from "./glyphs.ts";
import {
	nextTab,
	type PlaceTable,
	placeEmpty,
	placeLabel,
	stepPlace,
	TAB_HINT,
	tabCells,
	tabPlaces,
	tabRow,
} from "./strip.ts";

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

const TABLE: PlaceTable<"here" | "mine"> = {
	keys: ["here", "mine"],
	label: { here: "Here", mine: "Mine" },
	empty: { here: "Nothing sent to you.", mine: "You have sent nothing." },
};

describe("tabCells", () => {
	test("wears one ink per cell: accent on the live place and faint on the rest", () => {
		const { theme, tokens } = recording();
		const places = [
			{ key: "here" as const, label: "Here", count: 3 },
			{ key: "mine" as const, label: "Mine", count: 0 },
		];
		const cellList = tabCells(theme, places, "here");
		expect(cellList).toEqual(["Here 3", "Mine 0"]);
		expect(tokens).toEqual(["accent", "accent", "dim", "dim"]);
	});

	test("draws a zero count as a fact rather than hiding the place", () => {
		const { theme } = recording();
		const cells = tabCells(
			theme,
			tabPlaces(TABLE, () => 0),
			"here",
		);
		expect(cells).toEqual(["Here 0", "Mine 0"]);
	});
});

describe("nextTab", () => {
	test("rings the places, wrapping at both ends", () => {
		const ring = ["a", "b", "c"] as const;
		expect(nextTab(ring, "a", 1)).toBe("b");
		expect(nextTab(ring, "c", 1)).toBe("a");
		expect(nextTab(ring, "a", -1)).toBe("c");
		expect(nextTab(ring, "b", 4)).toBe("c");
		expect(nextTab(ring, "c", -4)).toBe("b");
	});

	test("returns the only place for a single-place ring", () => {
		expect(nextTab(["only"], "only", 1)).toBe("only");
		expect(nextTab(["only"], "only", -1)).toBe("only");
	});
});

describe("PlaceTable readers", () => {
	test("read the place's word, its empty line, and step the ring", () => {
		expect(placeLabel(TABLE, "here")).toBe("Here");
		expect(placeEmpty(TABLE, "mine")).toBe("You have sent nothing.");
		expect(stepPlace(TABLE, "here", 1)).toBe("mine");
		expect(stepPlace(TABLE, "mine", 1)).toBe("here");
	});

	test("build the places from the table in its ring order, with counts handed in", () => {
		const places = tabPlaces(TABLE, (key) => (key === "here" ? 3 : 1));
		expect(places).toEqual([
			{ key: "here", label: "Here", count: 3 },
			{ key: "mine", label: "Mine", count: 1 },
		]);
	});
});

describe("tabRow", () => {
	test("fits the places on one summary row and answers nothing for an empty table", () => {
		const { theme } = recording();
		const row = tabRow(
			theme,
			40,
			tabPlaces(TABLE, () => 2),
			"here",
		);
		expect(row).toContain("Here 2");
		expect(row).toContain("Mine 2");
		expect(visibleWidth(row ?? "")).toBeLessThanOrEqual(40);
		expect(tabRow(theme, 40, [], "here")).toBeUndefined();
	});

	test("drops whole cells on a narrow terminal and marks the loss", () => {
		const { theme } = recording();
		const row = tabRow(
			theme,
			14,
			tabPlaces(TABLE, () => 1),
			"here",
		);
		expect(visibleWidth(row ?? "")).toBeLessThanOrEqual(14);
		expect(row).toContain(GLYPHS.overflow);
		expect(row).not.toContain("Mine");
	});
});

describe("TAB_HINT", () => {
	test("names the one key that moves between places", () => {
		expect(TAB_HINT).toBe("Tab section");
	});
});
