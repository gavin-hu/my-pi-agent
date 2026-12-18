/**
 * The team page's chrome rules: elevation, the lane heads on the board page, and the one paper
 * the ask column draws. Chrome-free, because each claim is a stylesheet rule rather than a box.
 */

import { describe, expect, test } from "bun:test";
import { BOARD_CLIENT_JS } from "./client.ts";
import { BOARD_CSS } from "./styles.ts";

describe("the page's elevation", () => {
	test("lifts only the dialog through the kit's tokens, never a literal", () => {
		expect(BOARD_CSS).not.toMatch(/\.bf-lane \.board-row\{[^}]*box-shadow:var\(/);
		expect(BOARD_CSS).toMatch(/\.board-dialog__panel\{[^}]*box-shadow:var\(--shadow-2\)/);
		expect(BOARD_CSS).toMatch(
			/\.bf-lane \.board-row:hover\{transform:translateY\(-2px\);box-shadow:var\(--shadow-1\)\}/,
		);
		for (const shadow of BOARD_CSS.matchAll(/box-shadow:([^;}]+)/g)) {
			if (shadow[1].startsWith("inset ")) continue;
			expect(["none", "var(--shadow-1)", "var(--shadow-2)", "var(--shadow-2)!important"], shadow[1]).toContain(
				shadow[1],
			);
		}
	});
});

describe("the lane head on the board page", () => {
	test("stretches the lanes row, so a lane is as tall as the board", () => {
		expect(BOARD_CSS).toContain(".board-lanes{display:flex;flex-wrap:nowrap;gap:var(--space-4);align-items:stretch}");
		expect(BOARD_CSS).toContain(".board-lane .bf-lane__head{position:sticky;top:0");
	});
});

describe("the Team tab's one paper", () => {
	test("names the empty sentence by the class the pane draws, under its heads", () => {
		expect(BOARD_CSS).toContain(".board-queue > .board-team__empty{margin:0}");
		expect(BOARD_CSS).not.toContain(".board-queue > .board-team__none");
	});

	test("draws an ask on the column's own ground, and leaves the tone to the pill", () => {
		expect(BOARD_CSS).not.toMatch(/\.board-queue__row\{[^}]*background/);
		expect(BOARD_CSS).not.toMatch(/\.board-queue__row\{[^}]*--paper:/);
		expect(BOARD_CSS).not.toMatch(/\.board-queue__row\[data-tone="[a-z]+"\]\{--paper:/);
		expect(BOARD_CLIENT_JS).toContain('row.setAttribute("data-tone", decisionTone(entry.kind));');
	});
});
