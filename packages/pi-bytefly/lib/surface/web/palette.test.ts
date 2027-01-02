/**
 * The web palette's token contract: every `web-<appearance>-*` var a shipped theme states is either
 * painted by the kit's CSS or named by the contract below, so a token with no reader is a review
 * question rather than an accident. The kit CSS strings are the shipped sheets the pages prepend.
 */

import { describe, expect, test } from "bun:test";
import { shippedThemes } from "../../host/themes.ts";
import { WEB_COMPONENTS_CSS } from "./components.ts";
import { WEB_MEDIA_CSS } from "./media.ts";
import { WEB_HIDDEN_CSS, WEB_RESET_CSS } from "./reset.ts";
import { WEB_LAYER_CSS, WEB_NOTES_CSS, WEB_NOTES_ROWS_CSS, WEB_SHELL_CSS } from "./shell.ts";
import { webThemeCss } from "./tokens.ts";

const WEB_THEME_CSS = webThemeCss();

const KIT_CSS = [
	WEB_THEME_CSS,
	WEB_RESET_CSS,
	WEB_HIDDEN_CSS,
	WEB_SHELL_CSS,
	WEB_NOTES_CSS,
	WEB_NOTES_ROWS_CSS,
	WEB_LAYER_CSS,
	WEB_COMPONENTS_CSS,
	WEB_MEDIA_CSS,
].join("\n");

/**
 * Web tokens no kit rule paints, each by contract:
 *
 * - `border-muted`: the terminal frame's muted border, mirrored for a page that draws a hairline;
 * - `code-plane`: the plane a document's code sits on, stated in `tokens.ts` for a page's own sheet;
 * - `on-signature`: the label ink over the signature fill, held to AA by the palette suite;
 * - `shadow-1`: the docs site's overlay step and the team board's hover lift, no kit component;
 * - `warn-soft`: the team board's warning-lane paper, painted by the facet's own sheet.
 */
const CONTRACT: ReadonlySet<string> = new Set(["border-muted", "code-plane", "on-signature", "shadow-1", "warn-soft"]);

/** The `--token` names a CSS or value string references. */
function consumers(css: string): Set<string> {
	const found = new Set<string>();
	for (const match of css.matchAll(/var\(--([a-z0-9-]+)\)/g)) {
		const token = match[1];
		if (token !== undefined) found.add(token);
	}
	return found;
}

describe("the web palette's stated tokens", () => {
	test("paints every stated web token from the kit CSS or names it in the contract", () => {
		const themes = shippedThemes();
		const consumed = consumers(KIT_CSS);
		for (const theme of themes) {
			for (const value of Object.values(theme.document.vars)) {
				for (const token of consumers(value)) consumed.add(token);
			}
		}
		const problems: string[] = [];
		for (const theme of themes) {
			for (const name of Object.keys(theme.document.vars)) {
				const match = /^web-(?:dark|light)-(.+)$/.exec(name);
				if (match === null) continue;
				const token = match[1] ?? "";
				if (!consumed.has(token) && !CONTRACT.has(token)) {
					problems.push(`${theme.name}: ${name} is consumed by no sheet and not in the contract`);
				}
			}
		}
		expect(problems, "a shipped theme states a web token nothing consumes").toEqual([]);
	});

	test("states every contract token in each canvas it states a web palette for", () => {
		for (const theme of shippedThemes()) {
			const appearances = new Set<string>();
			for (const name of Object.keys(theme.document.vars)) {
				const match = /^web-(dark|light)-/.exec(name);
				if (match?.[1] !== undefined) appearances.add(match[1]);
			}
			expect(appearances.size, `${theme.name}: states at least one web palette`).toBeGreaterThan(0);
			for (const appearance of appearances) {
				for (const token of CONTRACT) {
					expect(theme.document.vars, `${theme.name}: web-${appearance}-${token}`).toHaveProperty(
						`web-${appearance}-${token}`,
					);
				}
			}
		}
	});
});
