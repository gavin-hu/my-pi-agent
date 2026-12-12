/**
 * The web palette: the theme's colours, the roles the kit maps from them, and the two rows a
 * terminal cannot state.
 *
 * Split from `web.test.ts` when the palette grew its own mapping table: what a page paints is one
 * subject, and the kit's markup, layout and runtime are another.
 */

import { describe, expect, test } from "bun:test";
import { WEB_COMPONENTS_CSS } from "./components.ts";
import { WEB_THEME_CSS, WEB_THEME_TOKENS } from "./tokens.ts";
import { mix, distance, hueGap, simulate } from "../../base/colour.ts";
import {
	CVD_STEP,
	LUMEN_STEP,
	MARKED,
	ROLES,
	SEPARATION,
} from "../../../../../test/gates/rules/palette-distinctness.ts";
import { AA, PAIRS, QUIET, STEP, over, ratio } from "../../../../../test/helpers/palette-contrast.ts";
import type { ThemeDocument } from "../../base/theme.ts";
import darkTheme from "../../../themes/bytefly-dark.json";
import lightTheme from "../../../themes/bytefly-light.json";

const THEMES: Record<"dark" | "light", ThemeDocument> = {
	dark: darkTheme as ThemeDocument,
	light: lightTheme as ThemeDocument,
};

/**
 * Each role the kit maps, and the theme var that owns it — the same table `tokens.ts` declares,
 * restated so a mapping change has to be made twice and cannot ride on a passing run.
 */
const MAPPED: ReadonlyArray<readonly [token: string, variable: string]> = [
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
	["--success-soft", "successBg"],
	["--danger-soft", "errorBg"],
];

describe("web tokens", () => {
	test("is the terminal's palette, stated by the two theme files", () => {
		// A page and the terminal are one product: the colours come from `themes/bytefly-*.json`.
		expect(WEB_THEME_TOKENS.dark["--canvas"]).toBe(THEMES.dark.vars.canvas);
		expect(WEB_THEME_TOKENS.dark["--accent"]).toBe(THEMES.dark.vars.accent);
		expect(WEB_THEME_TOKENS.light["--canvas"]).toBe(THEMES.light.vars.canvas);
		expect(WEB_THEME_TOKENS.light["--accent"]).toBe(THEMES.light.vars.accent);
		expect(WEB_THEME_TOKENS.dark["--shadow-1"]).toBeTruthy();
	});

	test("takes every mapped role from its theme var, in both appearances", () => {
		const drifted = (["dark", "light"] as const).flatMap((appearance) =>
			MAPPED.filter(
				([token, variable]) => WEB_THEME_TOKENS[appearance][token] !== THEMES[appearance].vars[variable],
			).map(
				([token, variable]) =>
					`${appearance}: --${token.slice(2)} is ${WEB_THEME_TOKENS[appearance][token]}, the theme's ${variable} is ${THEMES[appearance].vars[variable]}`,
			),
		);
		expect(drifted, "lib/surface/web/tokens.ts: map the role to its theme var, or state why it is derived").toEqual([]);
	});

	test("derives the border pair off the canvas, at a weight a page reads as a hairline", () => {
		// A terminal draws its borders on a cell grid at 3:1, which a page reads as a frame: every
		// separator, every card and the footer took that weight, and the chrome looked heavier than
		// the content it held. So the pair is a step from the canvas toward the text — 0.16/0.26 dark
		// and 0.11/0.20 light — held to its inputs and to the ratio band those steps produce.
		const STEPS = {
			dark: { border: 0.16, strong: 0.26, band: [1.3, 1.6] },
			light: { border: 0.11, strong: 0.2, band: [1.1, 1.4] },
		} as const;
		for (const appearance of ["dark", "light"] as const) {
			const vars = THEMES[appearance].vars;
			const steps = STEPS[appearance];
			const canvas = vars.canvas ?? "";
			const text = vars.text ?? "";
			expect(WEB_THEME_TOKENS[appearance]["--border"]).toBe(mix(canvas, text, steps.border));
			expect(WEB_THEME_TOKENS[appearance]["--border-strong"]).toBe(mix(canvas, text, steps.strong));
			const hairline = ratio(WEB_THEME_TOKENS[appearance]["--border"], canvas);
			expect(hairline, `${appearance} hairline`).toBeGreaterThanOrEqual(steps.band[0]);
			expect(hairline, `${appearance} hairline`).toBeLessThanOrEqual(steps.band[1]);
			// The strong rule stays a step above the hairline, so a border that means something can
			// still be told from a separator.
			expect(ratio(WEB_THEME_TOKENS[appearance]["--border-strong"], canvas)).toBeGreaterThan(hairline);
		}
	});

	test("reads the theme's faint tier, and keeps it quiet under the next one", () => {
		// Both media now state one faint tier: a terminal asks 3:1 of `dim` on a selected row, and the
		// theme's value reaches 6.05:1 (light) and 6.08:1 (dark) on a page's raised plane, so there is
		// nothing for the kit to step. `QUIET` is what the pair of tiers still owes — the row below holds
		// it here, by asserting the token is the theme's own value.
		for (const appearance of ["dark", "light"] as const) {
			const vars = THEMES[appearance].vars;
			expect(WEB_THEME_TOKENS[appearance]["--dim"]).toBe(vars.dim);
		}
	});

	test("reads the theme's status inks and search paper without a second step", () => {
		// Both media ask the same thing of a status: 4.5 against the plane a page prints it on. The themes
		// state inks that a terminal's own floors hold to 4.5 on the canvas, so a page maps them and steps
		// none — light's `success` `#0E7553`, `warning` `#8E5D0B` and `danger` `#C81E1E` are the page's
		// #10B981/#F59E0B/#EF4444 moved inside their own hue until they cleared the floor. The rows below
		// are the floors a second step used to carry.
		for (const appearance of ["dark", "light"] as const) {
			const vars = THEMES[appearance].vars;
			const tokens = WEB_THEME_TOKENS[appearance];
			expect(tokens["--warn"]).toBe(vars.warning);
			expect(tokens["--success"]).toBe(vars.success);
			expect(tokens["--danger"]).toBe(vars.danger);
			// The raised plane it was failing, and the canvas.
			for (const surface of ["--raised", "--canvas"] as const) {
				for (const token of ["--warn", "--success"] as const) {
					expect(
						ratio(tokens[token] as string, tokens[surface] as string),
						`${appearance} ${token} on ${surface}`,
					).toBeGreaterThanOrEqual(AA);
				}
			}
			// The board's plan-lane paper: 12px `--muted` and the id and kind in `--dim` sit on it.
			for (const tier of ["--muted", "--dim"] as const) {
				expect(
					ratio(tokens[tier] as string, tokens["--search-soft"] as string),
					`${appearance} ${tier} on the search paper`,
				).toBeGreaterThanOrEqual(AA);
			}
		}
	});

	test("every token resolves in both appearances", () => {
		for (const appearance of ["dark", "light"] as const) {
			for (const [token, value] of Object.entries(WEB_THEME_TOKENS[appearance])) {
				expect(value, `${appearance} ${token}`).toBeTruthy();
			}
		}
	});

	test("carries the shared syntax-token variables", () => {
		for (const token of ["comment", "keyword", "string", "number", "literal", "tag", "attr", "prop", "var"]) {
			expect(WEB_THEME_TOKENS.dark[`--tok-${token}`]).toBeTruthy();
			expect(WEB_THEME_TOKENS.light[`--tok-${token}`]).toBeTruthy();
		}
	});

	test("keeps every pair the kit paints at the floor it owes", () => {
		// The table is the kit's promise, not the suite's: a token retune that drops a word under AA —
		// or a status colour under the 3 a UI boundary owes — fails here, naming the pair.
		for (const appearance of ["dark", "light"] as const) {
			const tokens = WEB_THEME_TOKENS[appearance];
			const missed = PAIRS.map((pair) => ({
				pair,
				got: ratio(tokens[pair.fg] as string, tokens[pair.bg] as string),
			}))
				.filter(({ pair, got }) => got < pair.floor)
				.map(({ pair, got }) => `${appearance} ${pair.on}: ${got.toFixed(2)} under ${pair.floor}`);
			expect(missed, "a colour pair the kit paints no longer clears its floor").toEqual([]);
		}
	});

	test("derives a raised surface one visible step above the page's", () => {
		for (const appearance of ["dark", "light"] as const) {
			const tokens = WEB_THEME_TOKENS[appearance];
			// A raised plane needs more than the 1.09:1 a surface has against the canvas.
			expect(ratio(tokens["--raised"], tokens["--canvas"]), `${appearance} raised`).toBeGreaterThanOrEqual(STEP);
			expect(tokens["--raised"]).not.toBe(tokens["--surface"]);
		}
	});

	test("keeps a label on the accent wash at AA, over every plane it can sit on", () => {
		// The wash is the accent at the token's own alpha over whatever plane is beneath it, so the
		// ratio moves with the plane: --accent on it measured 4.77 on the canvas, 4.48 on a surface
		// and 4.27 on a raised panel in light — under the 4.5 a 13px label owes on two of the three,
		// which is why five rules paint --text on it instead. The alpha is read from the token rather
		// than typed here, so retuning the wash cannot slip past the floor it is held to.
		for (const appearance of ["dark", "light"] as const) {
			const tokens = WEB_THEME_TOKENS[appearance];
			for (const plane of ["--canvas", "--surface", "--raised"]) {
				const wash = over(tokens["--accent-soft"], tokens[plane]);
				expect(ratio(tokens["--text"], wash), `${appearance} --text on the wash over ${plane}`).toBeGreaterThanOrEqual(
					AA,
				);
			}
		}
	});

	test("paints the wash's label in the text colour across the kit's three rules", () => {
		// The floor above holds the token pair; these hold the rules that use it. A later reader who
		// reinstates the accent on the wash — for a button, a pressed button or the picker's selected
		// row — fails here rather than in a palette test that still passes.
		for (const rule of [
			".bf-btn:hover{",
			'.bf-btn[aria-pressed="true"]{',
			'.bf-dialog__option[aria-selected="true"]{',
		]) {
			const at = WEB_COMPONENTS_CSS.indexOf(rule);
			expect(at, rule).toBeGreaterThan(-1);
			const body = WEB_COMPONENTS_CSS.slice(at, WEB_COMPONENTS_CSS.indexOf("}", at));
			expect(body, rule).toContain("background:var(--accent-soft)");
			expect(body, `${rule} labels the wash in the text colour`).toContain("color:var(--text)");
			expect(body, `${rule} keeps the accent off the label`).not.toMatch(/(^|[;{])color:var\(--accent\)/);
		}
	});

	test("keeps the accent where it is a border or a fill rather than a label", () => {
		// The pressed button still says pressed in colour — the accent washes it — and the primary button
		// fills with the signature, which is the brand's fill and the page's own primary. The label on
		// that fill is --on-signature: the canvas colour would be dark-on-violet at 3.75:1.
		const pressed = WEB_COMPONENTS_CSS.slice(
			WEB_COMPONENTS_CSS.indexOf('.bf-btn[aria-pressed="true"]{'),
			WEB_COMPONENTS_CSS.indexOf("}", WEB_COMPONENTS_CSS.indexOf('.bf-btn[aria-pressed="true"]{')),
		);
		expect(pressed).toContain("background:var(--accent-soft)");
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-btn--primary{background:var(--signature);box-shadow:none;color:var(--on-signature)",
		);
	});

	test("keeps the dim role readable where it carries text", () => {
		// `--dim` is the faintest *text* colour now — a card's id and kind, a lane's count, the footer —
		// so AA's 4.5 is its floor, and it must stay at most 0.94 of muted's ratio on the same plane:
		// two quiet colours a hundredth apart are one colour with two names.
		for (const appearance of ["dark", "light"] as const) {
			const tokens = WEB_THEME_TOKENS[appearance];
			for (const surface of ["--canvas", "--surface", "--raised"]) {
				const faint = ratio(tokens["--dim"], tokens[surface]);
				const muted = ratio(tokens["--muted"], tokens[surface]);
				expect(faint, `${appearance} dim/${surface}`).toBeGreaterThanOrEqual(AA);
				expect(faint / muted, `${appearance} dim/muted on ${surface}`).toBeLessThanOrEqual(QUIET);
			}
		}
	});

	test("emits the dark base, the explicit light override, and the system fallback", () => {
		expect(WEB_THEME_CSS).toContain(":root{");
		expect(WEB_THEME_CSS).toContain(':root[data-theme="light"]');
		expect(WEB_THEME_CSS).toContain("prefers-color-scheme:light");
		expect(WEB_THEME_CSS).toContain(`--canvas:${THEMES.dark.vars.canvas}`);
		expect(WEB_THEME_CSS).toContain(`--canvas:${THEMES.light.vars.canvas}`);
		expect(WEB_THEME_CSS).toContain(".tok-keyword{color:var(--tok-keyword)}");
	});

	test("prints the light palette last, so paper never takes the dark one", () => {
		// Print resets the tokens, and being last in the sheet is what makes the reset win.
		const printAt = WEB_THEME_CSS.lastIndexOf("@media print{:root{");
		expect(printAt).toBeGreaterThan(WEB_THEME_CSS.lastIndexOf("@media (prefers-color-scheme:light)"));
		expect(WEB_THEME_CSS.slice(printAt)).toContain(`--canvas:${WEB_THEME_TOKENS.light["--canvas"]}`);
		expect(WEB_THEME_CSS.slice(printAt)).toContain("color-scheme:light");
	});

	// The three distinctness rules, read here against the tokens a page actually paints rather than the
	// theme vars `palette-distinctness` judges: light's `--warn` is a derived step (mix toward the text),
	// so the law's answer for `vars.warning` and this suite's answer for `--warn` are two different
	// colours. The floors and the waiver table come from the law, so the gate and the kit agree.
	const ROLE_TOKENS: ReadonlyArray<readonly [string, string]> = [
		["brand", "--accent"],
		["fly", "--signature"],
		["ok", "--success"],
		["warn", "--warn"],
		["stop", "--danger"],
	];

	test("keeps two roles that mean different things apart, in the tokens a page paints", () => {
		for (const appearance of ["dark", "light"] as const) {
			const tokens = WEB_THEME_TOKENS[appearance];
			const missed: string[] = [];
			for (let index = 0; index < ROLE_TOKENS.length; index++) {
				for (let next = index + 1; next < ROLE_TOKENS.length; next++) {
					const [one, oneToken] = ROLE_TOKENS[index] as readonly [string, string];
					const [other, otherToken] = ROLE_TOKENS[next] as readonly [string, string];
					const [a, b] = [tokens[oneToken] as string, tokens[otherToken] as string];
					const gap = hueGap(a, b);
					const step = ratio(a, b);
					if (gap >= SEPARATION || step >= LUMEN_STEP) continue;
					missed.push(`${one} → ${other}: ${gap.toFixed(1)}° and ${step.toFixed(2)}:1`);
				}
			}
			expect(missed, `${appearance}: two roles a reader must tell apart are one colour`).toEqual([]);
		}
	});

	test("declares every pair a colour-vision projection collapses, and names its mark", () => {
		for (const { pair, mark } of MARKED) expect(mark.trim().length, `MARKED ${pair.join(" → ")}`).toBeGreaterThan(0);
		for (const appearance of ["dark", "light"] as const) {
			const tokens = WEB_THEME_TOKENS[appearance];
			const waived = new Set(MARKED.map(({ pair }) => [...pair].sort().join(" → ")));
			const silent: string[] = [];
			for (let index = 0; index < ROLE_TOKENS.length; index++) {
				for (let next = index + 1; next < ROLE_TOKENS.length; next++) {
					const [one, oneToken] = ROLE_TOKENS[index] as readonly [string, string];
					const [other, otherToken] = ROLE_TOKENS[next] as readonly [string, string];
					const [a, b] = [tokens[oneToken] as string, tokens[otherToken] as string];
					for (const kind of ["deutan", "protan"] as const) {
						const apart = distance(simulate(a, kind), simulate(b, kind));
						if (apart >= CVD_STEP) continue;
						if (waived.has([one, other].sort().join(" → "))) continue;
						silent.push(
							`${one} → ${other}: ${apart.toFixed(1)} to a ${kind === "deutan" ? "deuteranope" : "protanope"}`,
						);
					}
				}
			}
			expect(silent, `${appearance}: a pair a projection collapses is not in MARKED`).toEqual([]);
		}
	});

	test("never fills with a status colour that carries no ink of its own", () => {
		// A status is ink plus a glyph. A background behind words would be a hue carrying a meaning alone,
		// which is what the two rules above spend themselves forbidding; a destructive button and a drawn
		// checkbox are the two fills allowed, because each brings its own ink or its own tick.
		const offenders: string[] = [];
		for (const block of WEB_COMPONENTS_CSS.split("}")) {
			const painted = /(?:^|[{;])(?:background|background-color|fill):var\(--(success|warn|danger)\)/.exec(block);
			if (painted === null) continue;
			if (block.includes("var(--on-accent)") || block.includes("var(--tick)")) continue;
			offenders.push(`${block.slice(0, block.indexOf("{")).trim()} fills with --${painted[1]}`);
		}
		expect(offenders, "a status colour is painted as a background with no ink or glyph of its own").toEqual([]);
	});

	test("gives the mark the violet, and no status colour", () => {
		// The brand's second hue is the fly on the byte: the mark's two rows are the accent and the
		// signature, which is why `--signature` is painted at all in the kit.
		expect(WEB_COMPONENTS_CSS).toContain(".bf-mark__bottom{fill:var(--signature)}");
		expect(WEB_COMPONENTS_CSS).not.toContain(".bf-mark__bottom{fill:var(--warn)}");
		for (const { variable } of ROLES.filter(({ role }) => role === "fly")) expect(variable).toBe("signature");
	});
});
