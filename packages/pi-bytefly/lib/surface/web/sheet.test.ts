/**
 * The page stylesheet: one owner for the layer order, the blocks, and the page's place.
 *
 * The order is what lets a page's rule beat a kit class at equal specificity — and since the sheet
 * states it as `@layer`, the order is now readable rather than implied by concatenation. Pinned
 * here rather than trusted to nine call sites: a layer statement that disagreed with the blocks
 * would still render, and a page whose rules left their layer would beat nothing it meant to.
 */

import { describe, expect, test } from "bun:test";
import { WEB_COMPONENTS_CSS } from "./components.ts";
import { WEB_MEDIA_CSS } from "./media.ts";
import { WEB_HIDDEN_CSS, WEB_RESET_CSS } from "./reset.ts";
import { pageSheet, SHEET_LAYERS } from "./sheet.ts";
import { WEB_SHELL_CSS } from "./shell.ts";
import { webThemeCss } from "./tokens.ts";

const WEB_THEME_CSS = webThemeCss();

/** The page's own rule, which has to land in the last layer to have the last word. */
const OWN = ".review-sheet__row{border:1px solid var(--border)}";

describe("the page stylesheet", () => {
	test("states the five layers first, in the order a page overrides them", () => {
		const sheet = pageSheet(OWN);
		expect(sheet.startsWith(`@layer ${SHEET_LAYERS.join(", ")};`)).toBe(true);
		expect(SHEET_LAYERS).toEqual(["tokens", "reset", "shell", "components", "page"]);
	});

	test("serves hidden outside the layers, where a page's printed un-hide can still beat it", () => {
		// Unlayered and important: it beats an inline display, while an important rule in a layer —
		// a page answering print — beats it. Inside the reset layer it would win that, and printed
		// pages would hide what they mean to show.
		const sheet = pageSheet(OWN);
		expect(sheet).toContain(`;\n${WEB_HIDDEN_CSS}\n@layer tokens{`);
		expect(sheet.split(WEB_HIDDEN_CSS)).toHaveLength(2);
	});

	test("puts every block in its layer, in the stated order, and the page's rules last", () => {
		const sheet = pageSheet(OWN);
		const placed: readonly (readonly [string, string])[] = [
			["tokens", WEB_THEME_CSS],
			["reset", `${WEB_RESET_CSS}\n${WEB_MEDIA_CSS}`],
			["shell", WEB_SHELL_CSS],
			["components", WEB_COMPONENTS_CSS],
			["page", OWN],
		];
		const at = placed.map(([name, css]) => sheet.indexOf(`@layer ${name}{\n${css}\n}`));
		expect(at.every((index) => index >= 0)).toBe(true);
		expect([...at].sort((a, b) => a - b)).toEqual(at);
	});

	test("writes each block once, so a twice-served sheet cannot hide a duplicate rule", () => {
		// A repeated block still renders, so only a count catches it.
		const sheet = pageSheet(OWN);
		for (const [name, css] of [
			["tokens", WEB_THEME_CSS],
			["shell", WEB_SHELL_CSS],
			["components", WEB_COMPONENTS_CSS],
		] as const) {
			expect(sheet.split(css)).toHaveLength(2);
			expect(sheet.split(`@layer ${name}{`)).toHaveLength(2);
		}
	});

	test("keeps the page's layer when the page has no rules of its own", () => {
		// A page with nothing to add still states the layer, so no sheet has only four.
		expect(pageSheet("")).toContain("@layer page{\n\n}");
	});

	test("carries the device answers inside the reset layer, ahead of the page's print rules", () => {
		// A page answers print itself (its own boxes, its own chrome), and its rules come after the
		// kit's because the reset layer is earlier.
		expect(pageSheet(OWN).indexOf(WEB_MEDIA_CSS)).toBeGreaterThan(pageSheet(OWN).indexOf("@layer reset{"));
	});
});
