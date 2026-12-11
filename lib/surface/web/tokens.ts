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
		// The wash a document's code sits on: one neutral mid-grey at a share, so a fence stays a plane
		// over whichever plane the page chose. Derived, never a literal — see `paletteOf`.
		codeAlpha: number;
		scrim: string;
		shadow1: string;
		shadow2: string;
	}
> = {
	dark: {
		raisedStep: 0.06,
		borderStep: 0.16,
		borderStrongStep: 0.26,
		// The design page tints a tag, a row hover and a table hover at 12% of its brand blue; the same
		// share of the appearance's accent is this token, and a card's paper is it over a surface. The
		// board holds its faint tier to 4.5:1 there: at the 15% a selected row can take, `--dim` still
		// reaches 8.09:1, so the tint is the strength both jobs can share.
		accentAlpha: 0.12,
		// The page states the code plane as `#1A1A1A` on `#0A0A0A`: a tenth of the way from the canvas
		// toward a neutral mid-grey lands there, and over a record it steps further off the surface.
		codeAlpha: 0.1,
		scrim: "rgba(3,6,12,.62)",
		shadow1: "0 1px 2px rgba(0,0,0,.45),0 2px 8px rgba(0,0,0,.35)",
		shadow2: "0 8px 24px rgba(0,0,0,.55),0 1px 3px rgba(0,0,0,.4)",
	},
	light: {
		// A smaller step: at the dark one, a label on the raised plane drops under AA. The hairline
		// is smaller than dark's for the same reason — one step toward the text reads the same on
		// both canvases, and the pair is pinned by its ratio in `palette.test.ts`.
		raisedStep: 0.03,
		borderStep: 0.11,
		borderStrongStep: 0.2,
		// The same headroom on the other canvas: 7.80:1 for `--dim` on the 15% tint a selected row can
		// take, against the 4.5 the board holds its faint tier to. The share is the page's own 12%.
		accentAlpha: 0.12,
		// The page states the code plane as `#EEF2F6` on `#FAFAFA`; a tenth of the way from the canvas
		// toward a neutral mid-grey lands within four of it, and still steps off a record's plane.
		codeAlpha: 0.1,
		scrim: "rgba(15,23,42,.32)",
		shadow1: "0 1px 2px rgba(16,24,40,.06),0 2px 8px rgba(16,24,40,.08)",
		shadow2: "0 8px 24px rgba(16,24,40,.12),0 1px 3px rgba(16,24,40,.08)",
	},
};

/**
 * The brand's fixed core: the four inks the design page states once and never varies.
 *
 * They are the *brand*, not the appearance: the page's title gradient, its plan-card rule, its
 * washes and every glow are drawn from these exact values on both canvases. They live in the scale
 * block rather than in a theme because a theme is what a terminal needs for a cell grid, and these
 * are what the product needs to look like itself.
 */
const BRAND_CORE = "--brand-blue:#3B6FE0;--brand-violet:#8A5CF6;--brand-cyan:#2DD4BF;--brand-glow:#A78BFA;";

/**
 * The brand's rule: the fixed trio, in the page's own order and stops.
 *
 * This is the token for a *drawn* line — the rule under the mark, the rule above a record that asked
 * for one, a document's `hr` — because a 2px rule carries no words and can wear the bright core
 * exactly as the page draws it. Text cannot: `#2DD4BF` on a light canvas is 1.66:1, which is why
 * `--gradient-ink` exists beside this one.
 */
const BRAND_GRADIENT = "linear-gradient(135deg,var(--brand-blue),var(--brand-violet) 60%,var(--brand-cyan))";

/**
 * The glow: the page's ring and halo, in the brand's own violet.
 *
 * The same two values on both appearances, because an ornament with no words on it has no floor to
 * dodge — the page draws this ring and this halo in both themes, and a glow that faded to a quarter
 * of its strength on paper was a different ornament rather than the same one at a lower volume.
 */
const SHADOW_GLOW = "0 0 0 1px rgba(167,139,250,.15),0 0 10px rgba(138,92,246,.3)";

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
	// The plane a document's code sits on is derived in `paletteOf`, not stated here: it is a neutral
	// wash a hundredth of the way from the canvas, so a fence, a code span and a kbd stay visible over
	// whatever plane a page put the document on. `--canvas` and `--surface` are one step apart, so a
	// fence drawn in `--surface` on a record drawn in `--surface` had no plane at all, and an inline
	// span stepping up to `--raised` read louder than the block holding it.
	"--motion-fast:80ms;--motion-base:140ms;--motion-ease:cubic-bezier(.2,.6,.2,1);--focus-ring:2px" +
	BRAND_CORE;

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
	tokens["--shadow-glow"] = SHADOW_GLOW;
	// Two gradients, each named for its job. `--gradient-brand` is the page's fixed trio and draws the
	// lines; `--gradient-ink` is the appearance's own accents and is the one text may be clipped to,
	// because a bright core under words cannot clear AA on both canvases.
	tokens["--gradient-brand"] = BRAND_GRADIENT;
	tokens["--gradient-ink"] = "linear-gradient(135deg,var(--accent),var(--accent-alt) 60%,var(--accent-2))";
	// A document's code plane: the page's `#EEF2F6`/`#1A1A1A` reached from the palette, as a neutral
	// wash rather than a solid, so a fence stays a plane over a record as well as over the canvas.
	tokens["--md-code"] = withAlpha(mix(theme.vars.canvas ?? "", theme.vars.text ?? "", 0.5), steps.codeAlpha);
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
