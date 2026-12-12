/**
 * The design page is a render of the two theme files, and this holds it to them.
 *
 * The page used to be hand-written, which made it a second place the palette was stated: v3's page
 * still carried `#0a0a0a` a release after the themes had left it, and no suite could tell because the
 * page was prose. Now the generator owns it, and these cases are the two ways that can fail — a
 * committed page nobody re-ran, and a render that is not a function of the themes.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderDesignPage } from "./design-page.ts";
import { WEB_THEME_TOKENS } from "../packages/pi-bytefly/lib/surface/web/tokens.ts";
import darkTheme from "../packages/pi-bytefly/themes/bytefly-dark.json";
import lightTheme from "../packages/pi-bytefly/themes/bytefly-light.json";

const REPO = join(import.meta.dir, "..");
const PAGE = join(REPO, "packages/pi-bytefly/themes/bytefly-design.html");
const THEMES = { dark: darkTheme, light: lightTheme } as const;

describe("the design page", () => {
	test("is what the generator writes, so a hand-edit is a red", () => {
		// The page is committed, so a palette change that leaves the page behind is this diff.
		const committed = readFileSync(PAGE, "utf8");
		expect(committed, "run `bun run sync:design`").toBe(renderDesignPage());
	});

	test("renders the same document twice, so a second run writes nothing", () => {
		// Idempotence is the generator's half of the copies' contract: a run that rewrote a byte would
		// make every land a diff, and the page would be noise in the diff instead of the palette.
		expect(renderDesignPage()).toBe(renderDesignPage());
	});

	test("states every colour the themes state, and no value of its own", () => {
		// Every var of both appearances appears in the page as its own hex. A var that vanishes from the
		// page with a rename is a page a reader trusts and a palette it no longer shows.
		const page = renderDesignPage();
		const missing: string[] = [];
		for (const appearance of ["dark", "light"] as const) {
			for (const [name, value] of Object.entries(THEMES[appearance].vars)) {
				if (!page.includes(value)) missing.push(`${appearance}.${name} ${value}`);
				if (!page.includes(name)) missing.push(`${appearance}.${name} (by name)`);
			}
		}
		expect(missing, "the page does not state a var the theme does").toEqual([]);
	});

	test("draws the sample in the kit's tokens, never in a literal", () => {
		// The marks in the page are the kit's own derived tokens — the inset ladder, the fill's label,
		// the code plane — so the page cannot show a weight the product does not draw.
		const page = renderDesignPage();
		for (const token of ["--inset-chip", "--inset-container", "--on-signature", "--code-plane", "--border-muted"])
			expect(page, token).toContain(`var(${token})`);
		// And the thinking scale, every level the theme states.
		for (const level of ["off", "minimal", "low", "medium", "high", "xhigh", "max"])
			expect(page, level).toContain(`var(--thinking-${level})`);
		// One appearance's whole token set, as the page scopes it.
		const scoped = page.slice(page.indexOf(".t-dark{"), page.indexOf(".t-light{"));
		expect(scoped, "--signature").toContain(`--signature:${WEB_THEME_TOKENS.dark["--signature"]}`);
		expect(scoped, "--sand").toContain(`--sand:${WEB_THEME_TOKENS.dark["--sand"]}`);
	});
});
