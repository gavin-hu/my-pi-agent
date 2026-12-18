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

import darkTheme from "../../../themes/bytefly-dark.json" with { type: "json" };
import lightTheme from "../../../themes/bytefly-light.json" with { type: "json" };
import { mix, withAlpha } from "../../base/colour.ts";
import type { Appearance, ThemeDocument } from "../../base/theme.ts";

const THEMES: Record<Appearance, ThemeDocument> = {
	dark: darkTheme as ThemeDocument,
	light: lightTheme as ThemeDocument,
};

/**
 * Each web token, and the theme var that states it. Two roles are absent from this table because a
 * theme states them for a *cell grid* rather than for paper: `--border`/`--border-strong` are steps
 * from the canvas toward the text, and the inset ladder is a share of `--border-muted` (see
 * `paletteOf`). Everything else a page paints is a var, under the var's own name — one idea, one name.
 */
const ROLES: ReadonlyArray<readonly [token: string, variable: string]> = [
	["--canvas", "canvas"],
	["--surface", "canvasSubtle"],
	["--raised", "canvasRaised"],
	["--border-muted", "borderMuted"],
	["--text", "text"],
	["--muted", "muted"],
	["--dim", "dim"],
	["--accent", "accent"],
	["--signature", "signature"],
	["--sand", "sand"],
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
 * `accentAlpha` tints a selected row and a card's paper; `frameAlpha` is the share of `--border-muted`
 * a container's hairline takes, and `chipAlpha` the chip's. `scrim`/`shadow` are a page's overlays and
 * elevation rather than colours on a grid. `borderStep`/`borderStrongStep` are how far a *line* the
 * page draws travels from the canvas toward the text: a terminal draws its borders on a cell grid at
 * 3:1, which a page reads as a frame rather than as a hairline, so the pair is a step instead.
 */
const DERIVED: Record<
	Appearance,
	{
		borderStep: number;
		borderStrongStep: number;
		accentAlpha: number;
		// How far the search paper steps off the theme's own value toward the canvas. A terminal states
		// that colour as a background behind its own foreground; a page sets 12px `--muted` and `--dim`
		// on it, so the paper has to clear 4.5 where the terminal's value does not.
		searchStep: number;
		// The wash a document's code sits on: one neutral mid-grey at a share, so a fence stays a plane
		// over whichever plane the page chose. Derived, never a literal — see `paletteOf`.
		codeAlpha: number;
		scrim: string;
		shadow1: string;
		shadow2: string;
	}
> = {
	dark: {
		borderStep: 0.16,
		borderStrongStep: 0.26,
		// The design page tints a tag, a row hover and a table hover at 12% of its brand blue; the same
		// share of the appearance's accent is this token, and a card's paper is it over a surface. The
		// board holds its faint tier to 4.5:1 there: at the 15% a selected row can take, `--dim` still
		// reaches 8.09:1, so the tint is the strength both jobs can share.
		accentAlpha: 0.12,
		// Measured: at the theme's own `#3d331a`, dark's `--muted` reads 4.05 on the plan lane's paper.
		// 45% of the way to the canvas puts both tiers past 4.5 (muted 5.0, dim 4.6).
		searchStep: 0.45,
		// The page states the code plane as `#1A1A1A` on `#0A0A0A`: a tenth of the way from the canvas
		// toward a neutral mid-grey lands there, and over a record it steps further off the surface.
		codeAlpha: 0.1,
		scrim: "rgba(3,6,12,.62)",
		shadow1: "0 1px 2px rgba(0,0,0,.45),0 2px 8px rgba(0,0,0,.35)",
		shadow2: "0 8px 24px rgba(0,0,0,.55),0 1px 3px rgba(0,0,0,.4)",
	},
	light: {
		// A smaller step than dark's: one step toward the text reads the same on both canvases, and the
		// pair is pinned by its ratio in `palette.test.ts`.
		borderStep: 0.11,
		borderStrongStep: 0.2,
		// The same headroom on the other canvas: 7.80:1 for `--dim` on the 15% tint a selected row can
		// take, against the 4.5 the board holds its faint tier to. The share is the page's own 12%.
		accentAlpha: 0.12,
		// Light's own paper clears both tiers as stated: nothing to step.
		searchStep: 0,
		// The page states the code plane as `#EEF2F6` on `#FAFAFA`; a tenth of the way from the canvas
		// toward a neutral mid-grey lands within four of it, and still steps off a record's plane.
		codeAlpha: 0.1,
		scrim: "rgba(15,23,42,.32)",
		shadow1: "0 1px 2px rgba(16,24,40,.06),0 2px 8px rgba(16,24,40,.08)",
		shadow2: "0 8px 24px rgba(16,24,40,.12),0 1px 3px rgba(16,24,40,.08)",
	},
};

/**
 * The brand's gradient, from the appearance's own inks.
 *
 * One palette now: the v3 sheet's fixed core (`#3B6FE0`/`#8A5CF6`/`#2DD4BF`) and the glow it fed are
 * gone with the second palette they belonged to. The warm anchor closes the line — the design's own
 * pair is a cool signature against a warm sand — and every stop is a var, so a recolour re-aims it.
 */
const BRAND_GRADIENT = "linear-gradient(135deg,var(--accent),var(--signature) 60%,var(--sand))";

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
	// The plane a document's code sits on is derived in `paletteOf`, not stated here: it is a neutral
	// wash a hundredth of the way from the canvas, so a fence, a code span and a kbd stay visible over
	// whatever plane a page put the document on. `--canvas` and `--surface` are one step apart, so a
	// fence drawn in `--surface` on a record drawn in `--surface` had no plane at all, and an inline
	// span stepping up to `--raised` read louder than the block holding it.
	// One turn of the kit's ring: a cadence rather than a transition, slow enough to read as work
	// instead of as a throbber, and the one number a second mark would otherwise restate.
	"--motion-fast:80ms;--motion-base:140ms;--motion-turn:1.1s;--motion-ease:cubic-bezier(.2,.6,.2,1);--focus-ring:2px";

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
 * Every colour is the theme's, except the four a terminal does not ask for. The border pair is a step
 * from the canvas toward the text, because a theme states a 3:1 frame for a cell grid and a page reads
 * that weight as a hairline. The inset ladder is the *frame* instead — a share of `--border-muted`, at
 * the three strengths the design draws: an interactive box, a container, a chip. `--accent-soft`
 * carries the alpha both of its jobs can share — a selected row and a card's paper, which the board
 * holds to the same 4.5. A floor is a guarantee, so it does not move to keep a mapping literal.
 */
function paletteOf(appearance: Appearance): Record<string, string> {
	const theme = THEMES[appearance];
	const steps = DERIVED[appearance];
	const canvas = theme.vars.canvas ?? "";
	const tokens: Record<string, string> = {};
	for (const [token, variable] of ROLES) tokens[token] = theme.vars[variable] ?? "";
	tokens["--border"] = mix(canvas, theme.vars.text ?? "", steps.borderStep);
	tokens["--border-strong"] = mix(canvas, theme.vars.text ?? "", steps.borderStrongStep);
	// v4's frame: three shares of the ink a terminal draws its own frame with, so a container is a plane
	// and a hairline rather than a box. 100% is a box a reader can act in, 60% a container, 30% a chip.
	tokens["--inset-interactive"] = tokens["--border-muted"] ?? "";
	tokens["--inset-container"] = withAlpha(tokens["--border-muted"] ?? "", 0.6);
	tokens["--inset-chip"] = withAlpha(tokens["--border-muted"] ?? "", 0.3);
	// The two dimmed brand inks: an ornament's second stop and a hairline under the mark. Derived from
	// the ink and its own canvas, so a recolour moves both and neither is a third hand-picked value.
	tokens["--signature-dim"] = mix(tokens["--signature"] ?? "", canvas, 0.25);
	tokens["--sand-dim"] = mix(tokens["--sand"] ?? "", canvas, 0.25);
	tokens["--accent-soft"] = withAlpha(theme.vars.accent ?? "", steps.accentAlpha);
	// The plan lane's paper: the theme's search highlight, stepped toward the canvas where a page's own
	// faint tiers need the room. Stepped here rather than in a component, so one ink serves both roles.
	tokens["--search-soft"] = mix(theme.vars.searchBg ?? "", canvas, steps.searchStep);
	// A label on the accent fill is the canvas colour: the light theme's deep blue takes the near-white
	// canvas at 6.42:1, and the dark theme's pale periwinkle the canvas it sits on at 10.98:1.
	tokens["--on-accent"] = canvas;
	// The label of a fill is its own ink: `--on-accent` is the canvas colour, which a signature fill
	// turns into dark-on-violet at 3.75:1. White clears both signatures — 5.05 on dark's #6b4eff and
	// 6.12 on light's #5b3df5 — and it is the page's own primary-button label, so the value is stated
	// once here rather than derived from a canvas it cannot use.
	tokens["--on-signature"] = "#ffffff";
	// The one token whose value is an image: a drawn control's tick, stroked in the canvas above.
	tokens["--tick"] = tickOf(appearance);
	tokens["--scrim"] = steps.scrim;
	tokens["--shadow-1"] = steps.shadow1;
	tokens["--shadow-2"] = steps.shadow2;
	// One gradient, aimed by the palette: the rule under the mark, the rule above a record that asked
	// for one, a document's `hr`, and the wordmark's own clip. One name, because it is one line.
	tokens["--gradient-brand"] = BRAND_GRADIENT;
	// The code plane, and the ink that sits on it. The plane is a neutral wash a hundredth of the way
	// from the canvas, so a fence, a code span and a kbd stay visible over whatever plane a page put the
	// document on. The ink is the theme's own `mdCode`, and the two names are the two jobs.
	tokens["--code-plane"] = withAlpha(mix(canvas, theme.vars.text ?? "", 0.5), steps.codeAlpha);
	tokens["--md-code"] = resolve(theme, theme.colors.mdCode ?? "");
	for (const [token, name] of SYNTAX_ALIASES) tokens[`--tok-${token}`] = resolve(theme, theme.colors[name] ?? "");
	// The reasoning scale, one token per level: the seven inks a session's level is drawn in, under the
	// names the thinking family reads. A scale, so a page names a level and never a colour.
	for (const level of ["Off", "Minimal", "Low", "Medium", "High", "Xhigh", "Max"])
		tokens[`--thinking-${level.toLowerCase()}`] = resolve(theme, theme.colors[`thinking${level}`] ?? "");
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
