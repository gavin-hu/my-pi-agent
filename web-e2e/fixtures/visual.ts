/**
 * The visual project's fixed matrix and capture helpers.
 *
 * One matrix constant holds every surface, width and theme a visual case captures. Every capture
 * fixes the viewport, a device scale factor of one, the colour scheme and `data-theme`, reduced
 * motion, a hidden caret, disabled animations, the fixture's fixed clock, cleared storage and
 * fonts ready. Nothing here mutates the page under capture: each case opens a fixed fixture in a
 * clean state, lets `settle` normalise the paint, and compares one full-page screenshot.
 */

import type { Page } from "@playwright/test";
import { expect } from "./test.ts";

/** The two appearances every matrix cell is captured in. */
export type VisualTheme = "dark" | "light";

/** The surfaces the matrix covers, each at its own breakpoints. */
export type VisualSurface =
	| "browse-listing"
	| "browse-file"
	| "review-diff"
	| "review-whole-file"
	| "plan"
	| "team-board"
	| "team-desk";

/** One named cell in the visual matrix. */
export interface VisualCell {
	readonly surface: VisualSurface;
	readonly width: number;
	readonly height: number;
	readonly theme: VisualTheme;
	/** The stable name a case and its baseline file use. */
	readonly id: string;
}

/** Every surface's breakpoints, and the full-page height each fixture is bounded to. */
const SURFACES: readonly {
	readonly surface: VisualSurface;
	readonly widths: readonly number[];
	readonly height: number;
}[] = [
	{ surface: "browse-listing", widths: [390, 900, 1280], height: 900 },
	{ surface: "browse-file", widths: [390, 900, 1280], height: 900 },
	{ surface: "review-diff", widths: [390, 1280], height: 900 },
	{ surface: "review-whole-file", widths: [390, 1280], height: 900 },
	{ surface: "plan", widths: [390, 900, 1280], height: 900 },
	{ surface: "team-board", widths: [390, 900, 1280], height: 900 },
	{ surface: "team-desk", widths: [390, 900, 1280], height: 900 },
];

/** The two appearances each surface and width is captured in. */
const THEMES: readonly VisualTheme[] = ["dark", "light"];

/**
 * The fixed matrix: every (surface × width × theme) cell, named `<surface>-<width>-<theme>`.
 * The enumerated surfaces and breakpoints expand to 38 captures; each is one named case.
 */
export const VISUAL_MATRIX: readonly VisualCell[] = SURFACES.flatMap(({ surface, widths, height }) =>
	widths.flatMap((width) =>
		THEMES.map((theme) => ({
			surface,
			width,
			height,
			theme,
			id: `${surface}-${width}-${theme}`,
		})),
	),
);

/** The cells for one surface, in matrix order. */
export function visualCells(...surfaces: readonly VisualSurface[]): readonly VisualCell[] {
	return VISUAL_MATRIX.filter((cell) => surfaces.includes(cell.surface));
}

/**
 * Normalise a page's paint for a deterministic capture: theme, motion, caret, animations, storage
 * and fonts. The fixture already installed the fixed clock and cleared the page's own state.
 */
export async function settle(page: Page, theme: VisualTheme): Promise<void> {
	await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
	await page.evaluate((appearance) => {
		const view = globalThis as unknown as {
			document: {
				documentElement: {
					getAttribute(name: string): string | null;
					setAttribute(name: string, value: string): void;
					style: { setProperty(name: string, value: string): void };
				};
				head: { appendChild(node: unknown): void };
				createElement(name: string): { textContent: string | null };
				getElementById(id: string): {
					querySelector(selector: string): { textContent: string | null } | null;
					setAttribute(name: string, value: string): void;
				} | null;
			};
			sessionStorage?: { clear(): void };
			localStorage?: { clear(): void; setItem(key: string, value: string): void };
		};
		view.sessionStorage?.clear();
		view.localStorage?.clear();
		view.localStorage?.setItem("pi-web-theme", appearance);
		const root = view.document.documentElement;
		const slot = appearance === "light" ? "data-light-palette" : "data-dark-palette";
		root.setAttribute("data-theme", root.getAttribute(slot) || appearance);
		root.style.setProperty("color-scheme", appearance);
		const style = view.document.createElement("style");
		style.textContent =
			"*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}";
		view.document.head.appendChild(style);
		// The theme toggle's glyph is painted at boot from the system/storage state; align it with the
		// appearance this capture sets after load so the icon does not depend on the host's system theme.
		const toggle = view.document.getElementById("theme-toggle");
		const glyph = toggle?.querySelector(".theme-glyph");
		if (glyph !== null && glyph !== undefined) glyph.textContent = appearance === "light" ? "\u2600" : "\u263E";
		if (toggle !== null && toggle !== undefined) {
			const label = appearance === "light" ? "Switch to dark theme" : "Switch to light theme";
			toggle.setAttribute("aria-label", label);
			toggle.setAttribute("title", label);
		}
	}, theme);
	await page.evaluate(() => {
		const view = globalThis as unknown as {
			document: { fonts?: { ready: Promise<unknown> } };
			scrollTo?: (x: number, y: number) => void;
		};
		view.scrollTo?.(0, 0);
		return view.document.fonts === undefined ? true : view.document.fonts.ready.then(() => true);
	});
	await page.waitForLoadState("load");
}

/** Capture one cell's full page under its stable name. */
export async function snapshot(page: Page, name: string): Promise<void> {
	await expect(page).toHaveScreenshot(name.endsWith(".png") ? name : `${name}.png`, {
		fullPage: true,
		animations: "disabled",
		caret: "hide",
	});
}
