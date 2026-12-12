/**
 * The theme the capture scripts draw with, and the page it draws on.
 *
 * `loadThemeFromPath` and `setThemeInstance` are not on the package root; the
 * deep path is a dev-only import that keeps a capture on the shipped theme JSON
 * and render path. Only `scripts/` may reach into Pi's `dist` this way.
 */

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { SHIPPED_THEMES, asThemeDocument } from "@gavin-hu/pi-bytefly/lib/base/theme.ts";
import type { ThemeDocument } from "@gavin-hu/pi-bytefly/lib/base/theme.ts";
import {
	loadThemeFromPath,
	setThemeInstance,
} from "../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/theme.js";

/** The package root. */
export const repo = resolve(import.meta.dir, "..");

/** The appearance every capture draws in: a frame is the documentation for the dark palette. */
const APPEARANCE = "dark";

/** The shipped theme JSON a capture draws with, named by the palette's own appearance. */
const THEME_FILE = join(
	repo,
	"packages",
	"pi-bytefly",
	"themes",
	`${SHIPPED_THEMES.find((entry) => entry.appearance === APPEARANCE)?.name ?? APPEARANCE}.json`,
);

/** The shipped dark palette, as a capture renders it. */
export const theme: Theme = loadThemeFromPath(THEME_FILE, "truecolor");

/** The two colours a captured page needs, as `#rrggbb`. */
export interface PageColors {
	background: string;
	text: string;
}

/**
 * The colour a theme role names, through the document's own `vars`.
 *
 * A capture's export map names vars rather than colours, so a role with no var behind it is refused
 * here rather than in a stylesheet: a page drawn on `undefined` is a page nobody designed. The lookup
 * stays a lookup — unlike `ink`, it does not follow a chain, because a capture reads the shipped file
 * the palette names and a chain would be a second theme nobody has a picture of.
 */
function resolveColor(document: ThemeDocument, role: string | number, where: string, file: string): string {
	const value = typeof role === "string" ? document.vars[role] : undefined;
	if (value === undefined) throw new Error(`${file}: ${where} names "${String(role)}", which is not a var`);
	return value;
}

/**
 * The page a capture draws on: the theme's `export.pageBg` and its `text`
 * colour, resolved through its `vars`. It is one palette for the gallery's
 * `body`, the ANSI background the capture resets the terminal to, and the
 * fallback under reverse video, so a theme edit cannot leave a stale hex behind.
 */
export function readPageColors(file: string): PageColors {
	const parsed: unknown = JSON.parse(readFileSync(file, "utf-8"));
	const document = asThemeDocument(parsed);
	if (document === undefined) throw new Error(`${file}: not a theme file; expected vars, colors, and export maps`);
	return {
		background: resolveColor(document, document.export?.pageBg ?? "", "export.pageBg", file),
		text: resolveColor(document, document.colors.text ?? "", "colors.text", file),
	};
}

/** The page the shipped theme draws on. */
export const pageColors: PageColors = readPageColors(THEME_FILE);

/**
 * The shipped dark palette's variables, for a dev page that draws its own chrome.
 *
 * The tool gallery is a docs picture, so its heading, its rules and its muted text are the shipped
 * theme's colours rather than a second hand-copied set: a palette change repaints the page it is
 * photographed on, and no literal can be left behind in the one place a reader compares the two.
 */
export const pageVars: Readonly<Record<string, string>> = (() => {
	const parsed: unknown = JSON.parse(readFileSync(THEME_FILE, "utf-8"));
	const document = asThemeDocument(parsed);
	if (document === undefined)
		throw new Error(`${THEME_FILE}: not a theme file; expected vars, colors, and export maps`);
	return document.vars;
})();

export { setThemeInstance };
