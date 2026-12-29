/**
 * The Bytefly web palette and scales.
 *
 * Web colors are not mapped from terminal roles here: every shipped `themes/<name>.json` states its
 * terminal tokens (`colors`/vars) and its web tokens per canvas as `web-<appearance>-<token>` entries
 * in `vars`. Pi's schema accepts arbitrary strings in `vars` and only resolves vars referenced by
 * `colors`/`export`, so the terminal ignores `web-*`; `host/themes.ts` reads each stated appearance as
 * one palette and this module emits its entries verbatim as `--<token>` (`web-dark-canvas` →
 * `--canvas`). A new theme file — or a second canvas in an existing one — needs no edit here. Scales —
 * fonts, sizes, spacing, radius, motion, focus — stay here because they are the web's own language,
 * not a theme's colors.
 *
 * Value-only: the builders read the shipped theme files on each call, with no module state and no
 * work at import time.
 */

import type { Appearance } from "../../base/theme.ts";
import {
	defaultShippedTheme,
	paletteKey,
	shippedThemes,
	type ShippedPalette,
	type ShippedTheme,
} from "../../host/themes.ts";

/** Every web palette the shipped files state, each appearance's set as one entry. */
function palettesOf(themes: readonly ShippedTheme[]): readonly ShippedPalette[] {
	return themes.flatMap((theme) => theme.palettes);
}

/** The syntax token suffixes the highlighter classes use, each backed by a `web-tok-<suffix>` var. */
const SYNTAX_SUFFIXES = ["comment", "keyword", "string", "number", "literal", "tag", "attr", "prop", "var"] as const;

/** Theme-independent scales: fonts, sizes, spacing, radius, motion, focus. */
const SCALES =
	'--font-ui:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;' +
	'--font-mono:ui-monospace,SFMono-Regular,"SF Mono",Menlo,Consolas,monospace;' +
	"--fs-xs:12px;--fs-sm:13px;--fs-md:14px;--fs-base:15px;--fs-lg:19px;--fs-xl:24px;--fs-code:13px;" +
	"--lh-tight:1.25;--lh-snug:1.4;--lh-normal:1.5;--lh-relaxed:1.6;" +
	"--fw-normal:400;--fw-medium:500;--fw-semibold:600;--fw-bold:700;--fw-extrabold:800;" +
	"--space-1:4px;--space-2:8px;--space-3:12px;--space-4:16px;--space-5:20px;--space-6:24px;--space-7:32px;--space-8:48px;" +
	// The brand mark's box, and the one number the lockup's geometry comes from: the mark is a 4x2
	// grid, so 32px is an 8px unit and a 4px half-block — both whole pixels at 1x, where the 4.5px unit
	// an 18px box gave put every column edge and every half-block on a half pixel. The box is the grid's
	// own 2:1 aspect, so nothing is letterboxed and the rule under it lands `--space-1` below the ink
	// rather than 8.5px below a box the ink never filled.
	"--brand-mark:32px;" +
	// One chrome row: the rail's head and the pane's head share this height, so the hairline under them
	// lands on one y and reads as one rule across the window instead of two at two heights. It is the
	// rail's head at its own padding, which is why the rows below do not give theirs up.
	"--chrome-row:48px;" +
	// The design page's ladder, kept by name: a chip, a small box, a control, a card, a sheet, and the
	// pill, whose ends are a half of its own height. `--radius-badge` is the chip's own step, so a label
	// can never be mistaken for the pill a state scale wears. A page reads the step, never a pixel count.
	"--radius-xs:3px;--radius-badge:4px;--radius-control:6px;--radius-sm:8px;--radius-card:10px;--radius-md:12px;--radius-lg:20px;--radius-pill:999px;" +
	// Two numbers a page may take for its own column: a reading measure and a wide one, so a page
	// that wants a measure does not hard-code it. The measure is a length and not a `ch` count: `ch`
	// is the advance of the font's zero, and it re-resolves against every element's own font and
	// weight, so one token gave a 15px paragraph 737px and an 18.75px heading 971px — three right
	// edges for one document. 36rem is 576px against the 15px body, about 87 characters a line,
	// where 46rem gave the same paragraph 104.
	//
	// Since card 1522 the *document* applies neither of them: a document has no width of its own and
	// fills the box that holds it, so these are a page's levers. --measure-wide keeps a reader in the
	// kit — `file-browse`'s page column is 1012px — while --measure-prose is the number a page takes
	// when it wants its own column to read at a measure (~87 characters); nothing in the kit reads it,
	// and that is deliberate rather than forgotten.
	"--measure-prose:36rem;--measure-wide:1012px;" +
	// The number column of a code panel, and the room a wrapped row resumes in: one lever, because the
	// counter's box and the hanging indent have to agree to the pixel or a continuation lands beside the
	// column instead of on it. A page moves its code panel's numbers by setting this, not by restating
	// the arithmetic (card 1528).
	"--code-gutter:64px;" +
	// A diff's two number columns, and the room a hunk head clears under a sticky bar: the same three
	// levers a page moves when its reading column is narrower than the kit's (card 1600).
	"--diff-no:46px;--diff-gutter:108px;--diff-head-h:0px;" +
	// The plane a document sits on, so the kit's table fades toward the page rather than a guessed
	// colour. A page that is not the canvas sets it (`file-browse` sets --surface on its record).
	"--md-plane:var(--canvas);" +
	// The plane a document's code sits on is the theme's own `--code-plane`, emitted with the other
	// web tokens so a fence, a code span and a kbd stay visible over whatever plane a page put the
	// document on.
	// One turn of the kit's ring: a cadence rather than a transition, slow enough to read as work
	// instead of as a throbber, and the one number a second mark would otherwise restate.
	"--motion-fast:80ms;--motion-base:140ms;--motion-turn:1.1s;--motion-ease:cubic-bezier(.2,.6,.2,1);--focus-ring:2px";

/** The token maps of one theme set, keyed by palette key. */
function tokensOf(themes: readonly ShippedTheme[]): Record<string, Record<string, string>> {
	return Object.fromEntries(palettesOf(themes).map((palette) => [palette.key, { ...palette.tokens }]));
}

/** Every web token value per shipped palette, keyed by its palette key (`warm`, `warm-light`, …). */
export function webThemeTokens(): Record<string, Record<string, string>> {
	return tokensOf(shippedThemes());
}

/** `a{color:var(--tok-keyword)}…` for each syntax token. */
const SYNTAX_RULES = SYNTAX_SUFFIXES.map((token) => `.tok-${token}{color:var(--tok-${token})}`).join("");

function declarations(tokens: Record<string, string>): string {
	return Object.entries(tokens)
		.map(([token, value]) => `${token}:${value}`)
		.join(";");
}

/** The default theme's tokens for one appearance, or an empty map when it states none. */
function defaultTokens(
	theme: ShippedTheme | undefined,
	appearance: Appearance,
	tokens: Record<string, Record<string, string>>,
): Record<string, string> {
	if (theme === undefined) return {};
	const key = paletteKey(theme, appearance);
	return key === undefined ? {} : (tokens[key] ?? {});
}

/** The token set the default dark or light palette paints, or an empty map when none states it. */
export function defaultWebTokens(appearance: Appearance): Record<string, string> {
	const themes = shippedThemes();
	const theme = defaultShippedTheme(themes, appearance);
	return defaultTokens(theme, appearance, tokensOf(themes));
}

function paletteRule(palette: ShippedPalette, tokens: Record<string, Record<string, string>>): string {
	const scheme = palette.appearance === "light" ? "light" : "dark";
	return `:root[data-theme="${palette.key}"]{${declarations(tokens[palette.key] ?? {})};color-scheme:${scheme}}`;
}

/**
 * The theme CSS: the default dark palette at `:root`, a selector for every other shipped palette,
 * the system light fallback using the default light palette, the `tok-*` colour rules, and print in
 * the default light palette. Pages prepend this to their own component CSS.
 */
export function webThemeCss(): string {
	const themes = shippedThemes();
	const palettes = palettesOf(themes);
	const tokens = tokensOf(themes);
	const dark = defaultShippedTheme(themes, "dark");
	const light = defaultShippedTheme(themes, "light");
	const defaultDarkTokens = defaultTokens(dark, "dark", tokens);
	const defaultLightTokens = defaultTokens(light, "light", tokens);
	const defaultDarkKey = dark === undefined ? undefined : paletteKey(dark, "dark");
	return `:root{${declarations(defaultDarkTokens)};${SCALES};color-scheme:dark}
${palettes
	.filter((palette) => palette.key !== defaultDarkKey)
	.map((palette) => paletteRule(palette, tokens))
	.join("\n")}
@media (prefers-color-scheme:light){:root:not([data-theme]){${declarations(defaultLightTokens)};color-scheme:light}}
${SYNTAX_RULES}
/* Paper is white: print the light palette whatever the screen is showing. The double :root
   matches the specificity of every :root[data-theme] rule above (0,2,0) and comes later, so
   an active theme cannot keep its dark canvas on paper. */
@media print{:root:root{${declarations(defaultLightTokens)};color-scheme:light}}`;
}
