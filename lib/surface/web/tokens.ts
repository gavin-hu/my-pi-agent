/**
 * The Bytefly web palette and scales.
 *
 * The colour set is **derived** from the terminal themes — `themes/bytefly-dark.json` and
 * `themes/bytefly-light.json` — so a served page and the terminal cannot drift: a page is the same
 * product in another medium. A token exists here as a mapping to a theme var, a resolution of a
 * theme colour, or a step the theme has no name for. The web's own language — the UI face, mono
 * only where the text *is* code, the radii, the ornaments — is stated on top of it.
 *
 * Both media now read the same inks: the theme states a faint tier, three status inks and a search
 * paper that clear a page's floors as well as a terminal's, so a page maps them and steps none of
 * them. What is left here to derive is the pair of planes a theme states only for a cell grid (a
 * hairline is a step from the canvas toward the text, not the 3:1 frame a terminal draws) and the
 * one translucent wash.
 *
 * Value-only: the CSS is a constant computed at module load, with no state.
 */

import darkTheme from "../../../themes/bytefly-dark.json";
import lightTheme from "../../../themes/bytefly-light.json";
import { mix, withAlpha } from "../../base/colour.ts";
import type { Appearance, ThemeDocument } from "../../base/theme.ts";

const THEMES: Record<Appearance, ThemeDocument> = {
	dark: darkTheme as ThemeDocument,
	light: lightTheme as ThemeDocument,
};

/**
 * Each web token, and the theme var that states it. The border pair is the one role absent from this
 * table: a theme states a frame for a terminal's cell grid, and a page reads the same weight as a
 * hairline, so the pair is a step rather than a mapping (see `paletteOf`).
 */
const ROLES: ReadonlyArray<readonly [token: string, variable: string]> = [
	["--canvas", "canvas"],
	["--surface", "canvasSubtle"],
	["--text", "text"],
	["--muted", "muted"],
	["--dim", "dim"],
	["--accent", "accent"],
	["--accent-alt", "accentAlt"],
	["--accent-2", "code"],
	["--success", "success"],
	["--warn", "warning"],
	["--danger", "danger"],
	["--search-soft", "searchBg"],
	["--success-soft", "successBg"],
	["--danger-soft", "errorBg"],
];

/** The syntax token names, as a highlighter writes the class suffix, and the theme colour behind one. */
const SYNTAX_ALIASES: ReadonlyArray<readonly [string, string]> = [
	["comment", "syntaxComment"],
	["keyword", "syntaxKeyword"],
	["string", "syntaxString"],
	["number", "syntaxNumber"],
	["literal", "syntaxNumber"],
	["tag", "syntaxString"],
	["attr", "syntaxFunction"],
	["prop", "syntaxFunction"],
	["var", "syntaxType"],
];

/**
 * What a theme cannot name, one entry per appearance.
 *
 * `raisedStep` lifts a plane off the surface, and `accentAlpha` tints a selected row and a card's
 * paper. `scrim`/`shadow` are a page's overlays and elevation rather than colours on a grid.
 * `borderStep`/`borderStrongStep` are how far a rule travels from the canvas toward the text: a
 * terminal draws its borders on a cell grid at 3:1, which a page reads as a frame rather than as a
 * hairline, so the pair is a step instead.
 */
const DERIVED: Record<
	Appearance,
	{
		raisedStep: number;
		borderStep: number;
		borderStrongStep: number;
		accentAlpha: number;
		scrim: string;
		shadow1: string;
		shadow2: string;
		// The brand's own light: the design page draws every glow in the violet, at a strength the
		// appearance can carry — a pale halo on a night canvas, a breath of it on paper.
		shadowGlow: string;
	}
> = {
	dark: {
		raisedStep: 0.06,
		borderStep: 0.16,
		borderStrongStep: 0.26,
		// A card's paper is this tint over a surface, and the board holds its faint tier to
		// 4.5:1 there: at the 15% a selected row can take, `--dim` still reaches 8.09:1, so the
		// tint is the strength both jobs can share.
		accentAlpha: 0.08,
		scrim: "rgba(3,6,12,.62)",
		shadow1: "0 1px 2px rgba(0,0,0,.45),0 2px 8px rgba(0,0,0,.35)",
		shadow2: "0 8px 24px rgba(0,0,0,.55),0 1px 3px rgba(0,0,0,.4)",
		shadowGlow: "0 0 0 1px rgba(167,139,250,.18),0 0 10px rgba(167,139,250,.35)",
	},
	light: {
		// A smaller step: at the dark one, a label on the raised plane drops under AA. The hairline
		// is smaller than dark's for the same reason — one step toward the text reads the same on
		// both canvases, and the pair is pinned by its ratio in `palette.test.ts`.
		raisedStep: 0.03,
		borderStep: 0.11,
		borderStrongStep: 0.2,
		// The same headroom on the other canvas: 7.80:1 for `--dim` on the 15% tint a selected row can
		// take, against the 4.5 the board holds its faint tier to.
		accentAlpha: 0.06,
		scrim: "rgba(15,23,42,.32)",
		shadow1: "0 1px 2px rgba(16,24,40,.06),0 2px 8px rgba(16,24,40,.08)",
		shadow2: "0 8px 24px rgba(16,24,40,.12),0 1px 3px rgba(16,24,40,.08)",
		shadowGlow: "0 0 0 1px rgba(109,40,217,.14),0 0 8px rgba(109,40,217,.16)",
	},
};

/**
 * The brand's gradient, in the design page's own order and stops.
 *
 * Three `var()` stops and no literal: it is the accent, the violet and the teal, which is why those
 * three inks are the ones the palette calls brand, mark and code. A component that wants a gradient —
 * the wordmark's clip, a rule above a card, the document's `hr` — takes this token, so the ornament is
 * stated once and a theme that moves an ink moves every one of them.
 */
const BRAND_GRADIENT = "linear-gradient(135deg,var(--accent),var(--accent-alt) 60%,var(--accent-2))";

/** Theme-independent scales: fonts, sizes, spacing, radius, motion, focus. */
const SCALES =
	'--font-ui:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;' +
	'--font-mono:ui-monospace,SFMono-Regular,"SF Mono",Menlo,Consolas,monospace;' +
	"--fs-xs:12px;--fs-sm:13px;--fs-md:14px;--fs-base:15px;--fs-lg:19px;--fs-xl:24px;--fs-code:13px;" +
	"--lh-tight:1.25;--lh-snug:1.4;--lh-normal:1.5;--lh-relaxed:1.6;" +
	"--fw-normal:400;--fw-medium:500;--fw-semibold:600;--fw-bold:700;" +
	"--space-1:4px;--space-2:8px;--space-3:12px;--space-4:16px;--space-5:20px;--space-6:24px;--space-7:32px;--space-8:48px;" +
	// One chrome row: the rail's head and the pane's head share this height, so the hairline under them
	// lands on one y and reads as one rule across the window instead of two at two heights. It is the
	// rail's head at its own padding, which is why the rows below do not give theirs up.
	"--chrome-row:48px;" +
	// The design page's three steps, kept by name: a small box, a card, and the sheet a page opens in.
	// Two shapes sit outside the ladder — a pill, whose ends are a half of its own height, and the
	// badge, which is the pill at its smallest. A page reads the step, never a pixel count.
	"--radius-sm:8px;--radius-md:12px;--radius-lg:20px;--radius-badge:4px;--radius-pill:999px;" +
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
	// The plane a document's code sits on: a neutral wash rather than a named surface, because a
	// fence, a code span and a kbd have to be visible over whatever plane the page put the document
	// on. `--canvas` and `--surface` are one step apart, so a fence drawn in `--surface` on a record
	// drawn in `--surface` had no plane at all, and an inline span stepping up to `--raised` read
	// louder than the block holding it. One translucent value serves dark and light both — it is
	// the surface family's one literal rgba(), so a theme that moves --surface or --canvas leaves
	// this wash where it is and only an eye re-measures it.
	"--md-code:rgba(110,118,129,.18);" +
	"--motion-fast:80ms;--motion-base:140ms;--motion-ease:cubic-bezier(.2,.6,.2,1);--focus-ring:2px";

/** A theme colour value — a hex or the name of one of its vars — as a colour. */
function resolve(theme: ThemeDocument, value: string | number): string {
	if (typeof value === "number") return String(value);
	return value.startsWith("#") ? value : (theme.vars[value] ?? value);
}

/**
 * The check mark a done task wears, stroked in the appearance's own canvas colour.
 *
 * A component cannot read a token from inside a data URI, and a literal white on the dark theme's
 * success green measures 2.54:1 — under the 3 a drawn control owes. So the image is derived here,
 * per appearance, the way `--on-accent` derives a label's ink on the accent fill. `contrast.ts`
 * holds the pair that promise is made of: `canvas on success`.
 */
function tickOf(appearance: Appearance): string {
	const stroke = encodeURIComponent(THEMES[appearance].vars.canvas ?? "");
	return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3.5 8.5l3 3 6-7' fill='none' stroke='${stroke}' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")`;
}

/**
 * The full custom-property set for one appearance.
 *
 * Every colour is the theme's, except the three a terminal does not ask for. The border pair is a
 * step from the canvas toward the text, because a theme states a 3:1 frame for a cell grid and a
 * page reads that weight as a hairline. `--raised` is one step above `--surface`, so a block reads
 * as a plane rather than an outline. And `--accent-soft` carries the alpha both of its jobs can
 * share — a selected row and a card's paper, which the board holds to the same 4.5. A floor is a
 * guarantee, so it does not move to keep a mapping literal.
 */
function paletteOf(appearance: Appearance): Record<string, string> {
	const theme = THEMES[appearance];
	const steps = DERIVED[appearance];
	const tokens: Record<string, string> = {};
	for (const [token, variable] of ROLES) tokens[token] = theme.vars[variable] ?? "";
	tokens["--border"] = mix(theme.vars.canvas ?? "", theme.vars.text ?? "", steps.borderStep);
	tokens["--border-strong"] = mix(theme.vars.canvas ?? "", theme.vars.text ?? "", steps.borderStrongStep);
	// One step above `--surface`, for a block that must read as a plane rather than an outline.
	tokens["--raised"] = mix(theme.vars.canvasSubtle ?? "", theme.vars.text ?? "", steps.raisedStep);
	tokens["--accent-soft"] = withAlpha(theme.vars.accent ?? "", steps.accentAlpha);
	// A label on the accent fill is the canvas colour: the light theme's deep blue takes the near-white
	// canvas at 6.42:1, and the dark theme's pale periwinkle the canvas it sits on at 10.98:1.
	tokens["--on-accent"] = theme.vars.canvas ?? "";
	// The one token whose value is an image: a drawn control's tick, stroked in the canvas above.
	tokens["--tick"] = tickOf(appearance);
	tokens["--scrim"] = steps.scrim;
	tokens["--shadow-1"] = steps.shadow1;
	tokens["--shadow-2"] = steps.shadow2;
	tokens["--shadow-glow"] = steps.shadowGlow;
	// The brand gradient is stated once, in the design page's own order and stops, and every
	// ornament that needs one takes this token rather than spelling a second gradient: three `var()`
	// stops and no literal, so a theme that moves a brand ink moves the gradient with it.
	tokens["--gradient-brand"] = BRAND_GRADIENT;
	for (const [token, name] of SYNTAX_ALIASES) tokens[`--tok-${token}`] = resolve(theme, theme.colors[name] ?? "");
	return tokens;
}

/** Every token value per appearance, for tests and for building the CSS. */
export const WEB_THEME_TOKENS: { dark: Record<string, string>; light: Record<string, string> } = {
	dark: paletteOf("dark"),
	light: paletteOf("light"),
};

/** `a{color:var(--tok-keyword)}…` for each syntax token. */
const SYNTAX_RULES = [...new Set(SYNTAX_ALIASES.map(([token]) => token))]
	.map((token) => `.tok-${token}{color:var(--tok-${token})}`)
	.join("");

function declarations(tokens: Record<string, string>): string {
	return Object.entries(tokens)
		.map(([token, value]) => `${token}:${value}`)
		.join(";");
}

/**
 * The theme CSS: the theme's dark tokens at `:root`, an explicit light override, the system light
 * fallback, and the `tok-*` colour rules. Pages prepend this to their own component CSS.
 */
export const WEB_THEME_CSS = `:root{${declarations(WEB_THEME_TOKENS.dark)};${SCALES};color-scheme:dark}
:root[data-theme="light"]{${declarations(WEB_THEME_TOKENS.light)};color-scheme:light}
:root[data-theme="dark"]{color-scheme:dark}
@media (prefers-color-scheme:light){:root:not([data-theme]){${declarations(WEB_THEME_TOKENS.light)};color-scheme:light}}
${SYNTAX_RULES}
/* Paper is white: print the light palette whatever the screen is showing. */
@media print{:root{${declarations(WEB_THEME_TOKENS.light)};color-scheme:light}}`;
