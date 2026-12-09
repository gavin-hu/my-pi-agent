/**
 * The palette's distinctness: five roles that mean different things, held apart twice.
 *
 * Contrast cannot say this. Two inks can both clear 4.5:1 on their canvas and still be one colour to a
 * reader — the pack shipped exactly that: gold `#ffc857` at 40.4° and the warning at 42.2° were 1.87° and
 * 1.37:1 apart, one colour at two lightnesses, with the brand's own mark painted in the warning's ink. So
 * this law measures DISTANCE rather than ratio, in the space a step is seen in, and it measures it twice:
 * once as a reader with ordinary colour vision sees the pair, and once as a deuteranope or a protanope
 * does, because a meaning carried by hue alone is a meaning half the readers lose.
 *
 * Three rules, one law:
 *  - **Separation** — two roles with different meanings are ≥10° of hue apart or ≥1.5:1 apart in
 *    luminance. Hue for the neighbours, luminance for the pair that shares a luminance on purpose.
 *  - **Survival** — the same pair is ≥8 in OKLab×100 after a colour-vision projection, unless the pair is
 *    in `MARKED` with the non-colour mark that separates it. That table is a declaration, not a silence:
 *    the ramp law's floor is the same 8, so "a step a reader sees" means one thing in this repository.
 *  - **No status fill** — a status ink may be a background only where that block also carries its own ink
 *    (`--on-accent`) or its glyph (`--tick`). A status is ink plus a glyph; a background behind words is a
 *    hue carrying a meaning on its own, which the two rules above just spent themselves forbidding.
 *
 * Two rosters, one question: the five brand roles, and the five categorical hues (`hue1`…`hue5`, the inks
 * a list separates its kinds with). Separation is asked of both, because two categories a reader cannot
 * tell apart are one category; survival is asked of the brand roles only, because a category's label still
 * sits beside its ink, so a projection may collapse two hues without a meaning lost — and because
 * `hue4`/`hue5` *are* `ok`/`warn` by Pi's closed token set, the pair `MARKED` already holds apart by glyph.
 *
 * The arithmetic is this file's own, like `theme-ramp.ts`'s and for the same reason: a law that imported
 * `lib/base/colour.ts` could be broken by editing the tree it judges, and a metric that reads the tree it
 * measures proves nothing. The floors are the law's too, and `palette.test.ts` imports them from here, so
 * the gate and the kit cannot disagree about what "apart" means.
 */

import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** A theme document, as far as a palette reads it. */
interface Theme {
	vars: Record<string, string>;
	colors: Record<string, string | number>;
}

/** The five roles that carry meaning, the theme var each is stated in, and what it says. */
export const ROLES: ReadonlyArray<{ role: string; variable: string; meaning: string }> = [
	{ role: "brand", variable: "accent", meaning: "identity and links" },
	{ role: "fly", variable: "accentAlt", meaning: "the mark, and nothing else" },
	{ role: "ok", variable: "success", meaning: "done" },
	{ role: "warn", variable: "warning", meaning: "caution" },
	{ role: "stop", variable: "danger", meaning: "refusal" },
];

/**
 * The five categorical hues, and the theme colour each is painted by.
 *
 * `lib/surface/tui/tokens.ts`'s `TUI_TOKENS` mapping restated, so a theme's inks are judged here while a
 * remap still collides in `test/theme.test.ts`, which reads the mapping itself.
 */
export const HUES: ReadonlyArray<{ role: string; token: string }> = [
	{ role: "hue1", token: "accent" },
	{ role: "hue2", token: "mdListBullet" },
	{ role: "hue3", token: "mdCode" },
	{ role: "hue4", token: "success" },
	{ role: "hue5", token: "warning" },
];

/** Two roles with different meanings owe this many degrees of hue, or else the luminance step below. */
export const SEPARATION = 10;

/** The other channel: a luminance ratio that tells two roles apart when their hues are neighbours. */
export const LUMEN_STEP = 1.5;

/** The step two roles owe after a colour-vision projection, in OKLab distance ×100 — `theme-ramp`'s floor. */
export const CVD_STEP = 8;

/**
 * The pairs a non-colour mark separates instead of a colour, and the mark that does the work.
 *
 * Warm inks converge under a deuteranope projection — orange and coral are one hue there — so the pair is
 * held apart by form: the tone set prints a glyph beside every state (`!` for caution, `✕` for refusal) and
 * a notice's rail carries its own. A row here is a claim that the glyph is enough; the entry is written
 * with the mark, never with a reason that says "accepted".
 */
export const MARKED: ReadonlyArray<{ pair: readonly [string, string]; mark: string; why: string }> = [
	{
		pair: ["fly", "ok"],
		mark: "the mark's blocks against ✓",
		why: "6.1 apart to a protanope in dark and 6.4 to a deuteranope in light: the gold is a filled mark and done prints its glyph",
	},
	{
		pair: ["fly", "warn"],
		mark: "the mark's blocks against !",
		why: "1.3 apart to a deuteranope in light, where both are dark inks on white: the gold is never text and caution always prints its glyph",
	},
	{
		pair: ["fly", "stop"],
		mark: "the mark's blocks against ✕",
		why: "3.4 apart to a deuteranope in light: the gold is a filled mark, a refusal prints its glyph",
	},
	{
		pair: ["ok", "warn"],
		mark: "✓ against !",
		why: "6.4 apart to a deuteranope in light, where the two inks sit at nearly one luminance: both states print their glyph",
	},
	{
		pair: ["ok", "stop"],
		mark: "✓ against ✕",
		why: "4.4 apart to a deuteranope in light: the classic red-green collapse, carried by two different glyphs",
	},
	{
		pair: ["warn", "stop"],
		mark: "! against ✕",
		why: "5.3 apart to a deuteranope in dark (4.3 in light), where orange and coral are one warm: every state in the tone set prints its glyph",
	},
];

/** The two palettes this pack ships. */
const THEMES = ["bytefly-dark", "bytefly-light"] as const;

/** The kit's component families, which are the only place a status could become a fill. */
const COMPONENTS = "lib/surface/web/components/";

/** IEC 61966-2-1 linearization. */
function linear(hex: string): [number, number, number] {
	const raw = hex.replace("#", "");
	return [0, 2, 4].map((at) => {
		const channel = Number.parseInt(raw.slice(at, at + 2), 16) / 255;
		return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
}

/** WCAG 2 relative luminance. */
function luminance(hex: string): number {
	const [red, green, blue] = linear(hex);
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG 2 contrast ratio, 1-21: the second channel a pair can be told apart on. */
function contrast(one: string, other: string): number {
	const [lighter, darker] = [luminance(one), luminance(other)].sort((left, right) => right - left) as [number, number];
	return (lighter + 0.05) / (darker + 0.05);
}

/** HSL hue in degrees, 0-360; a grey has none and takes 0. */
function hue(hex: string): number {
	const raw = hex.replace("#", "");
	const [red, green, blue] = [0, 2, 4].map((at) => Number.parseInt(raw.slice(at, at + 2), 16)) as [
		number,
		number,
		number,
	];
	const [high, low] = [Math.max(red, green, blue), Math.min(red, green, blue)];
	const span = high - low;
	if (span === 0) return 0;
	const sector =
		high === red ? (green - blue) / span : high === green ? 2 + (blue - red) / span : 4 + (red - green) / span;
	return (sector * 60 + 360) % 360;
}

/** The shorter arc between two hues, 0-180: 349° is 39° from 29°, never 320°. */
function hueGap(one: string, other: string): number {
	const apart = Math.abs(hue(one) - hue(other)) % 360;
	return apart > 180 ? 360 - apart : apart;
}

/** A colour in OKLab, whose euclidean distance is the perceptual one. */
function oklab(hex: string): [number, number, number] {
	const [red, green, blue] = linear(hex);
	const [long, medium, short] = [
		Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue),
		Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue),
		Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue),
	] as [number, number, number];
	return [
		0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short,
		1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short,
		0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short,
	];
}

/** How far apart two colours read, in OKLab distance ×100. */
function distance(one: string, other: string): number {
	const [a, b] = [oklab(one), oklab(other)];
	return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 100;
}

/** Machado, Oliveira and Fernandes (2009) at severity 1.0, in linear RGB where the model is defined. */
const MATRICES = {
	deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
	protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
} as const;

/** The colour a reader with one of these deficiencies sees, back as `#rrggbb`. */
function simulate(hex: string, kind: keyof typeof MATRICES): string {
	const [red, green, blue] = linear(hex);
	const m: readonly number[] = MATRICES[kind];
	const project = (row: number): number =>
		(m[row * 3] ?? 0) * red + (m[row * 3 + 1] ?? 0) * green + (m[row * 3 + 2] ?? 0) * blue;
	const encode = (channel: number): string => {
		const clamped = Math.min(1, Math.max(0, channel));
		const display = clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055;
		return Math.round(display * 255)
			.toString(16)
			.padStart(2, "0");
	};
	return `#${[project(0), project(1), project(2)].map(encode).join("")}`;
}

/** One palette's ink per role, in the role's own order. */
function inksOf(theme: Theme): Map<string, string> {
	const inks = new Map<string, string>();
	for (const { role, variable } of ROLES) {
		const value = theme.vars[variable];
		if (value !== undefined) inks.set(role, value);
	}
	return inks;
}

/** A theme colour token's ink: the hex it names, or the variable it points at when that is a colour. */
function inkOf(theme: Theme, token: string): string | undefined {
	const value = theme.colors[token];
	if (typeof value !== "string" || value === "") return undefined;
	return value.startsWith("#") ? value : theme.vars[value];
}

/** One palette's categorical inks, by role, in `HUES`' order. */
function huesOf(theme: Theme): Map<string, string> {
	const inks = new Map<string, string>();
	for (const { role, token } of HUES) {
		const ink = inkOf(theme, token);
		if (ink !== undefined) inks.set(role, ink);
	}
	return inks;
}

/** The pairs of one roster a reader cannot tell apart, in the words a reader can act on. */
function separationProblems(page: string, inks: Map<string, string>): string[] {
	return pairsOf(inks)
		.filter(({ gap, step }) => gap < SEPARATION && step < LUMEN_STEP)
		.map(
			({ one, other, gap, step }) =>
				`${page}: ${one} → ${other} is ${gap.toFixed(1)}° of hue and ${step.toFixed(2)}:1 apart, under ${SEPARATION}° and ${LUMEN_STEP}:1`,
		);
}

/** Every pair of roles that means different things, with the numbers a reader can be held to. */
function pairsOf(inks: Map<string, string>): { one: string; other: string; gap: number; step: number }[] {
	const pairs: { one: string; other: string; gap: number; step: number }[] = [];
	const roles = [...inks.keys()];
	for (let index = 0; index < roles.length; index++) {
		for (let next = index + 1; next < roles.length; next++) {
			const one = roles[index] ?? "";
			const other = roles[next] ?? "";
			if (one === "" || other === "") continue;
			const [a, b] = [inks.get(one) ?? "", inks.get(other) ?? ""];
			pairs.push({ one, other, gap: hueGap(a, b), step: contrast(a, b) });
		}
	}
	return pairs;
}

/** The waived pair's row, whichever order the two roles are written in. */
function marked(one: string, other: string): { mark: string } | undefined {
	return MARKED.find(({ pair }) => (pair[0] === one && pair[1] === other) || (pair[0] === other && pair[1] === one));
}

/** One palette's problems, in the words a reader can act on. */
function themeProblems(name: string, theme: Theme): string[] {
	const page = `themes/${name}.json`;
	const inks = inksOf(theme);
	const problems: string[] = [];
	const missing = ROLES.filter(({ role }) => !inks.has(role));
	if (missing.length > 0) {
		problems.push(`${page}: ${missing.map(({ role }) => role).join(", ")} is painted by the terminal, not the theme`);
		return problems;
	}
	problems.push(...separationProblems(page, inks));
	for (const { one, other } of pairsOf(inks)) {
		const [a, b] = [inks.get(one) ?? "", inks.get(other) ?? ""];
		for (const kind of ["deutan", "protan"] as const) {
			const apart = distance(simulate(a, kind), simulate(b, kind));
			if (apart >= CVD_STEP) continue;
			if (marked(one, other) !== undefined) continue;
			problems.push(
				`${page}: ${one} → ${other} reads ${apart.toFixed(1)} apart to a ${kind === "deutan" ? "deuteranope" : "protanope"}, under ${CVD_STEP} and not in MARKED`,
			);
		}
	}
	return problems;
}

/** One palette's categorical problems: two hues a reader cannot tell apart are one category. */
function hueProblems(name: string, theme: Theme): string[] {
	const page = `themes/${name}.json`;
	const inks = huesOf(theme);
	const missing = HUES.filter(({ role }) => !inks.has(role));
	if (missing.length > 0) {
		return [`${page}: ${missing.map(({ role }) => role).join(", ")} is not a colour this theme names`];
	}
	return separationProblems(page, inks);
}

/** A status ink painted as a background with neither its own ink nor its glyph in the same block. */
function fillProblems(path: string, css: string): string[] {
	const problems: string[] = [];
	for (const block of css.split("}")) {
		const painted = /(?:^|[{;])(?:background|background-color|fill):var\(--(success|warn|danger)\)/.exec(block);
		if (painted === null) continue;
		if (block.includes("var(--on-accent)") || block.includes("var(--tick)")) continue;
		const selector = block.slice(0, block.indexOf("{")).trim();
		problems.push(`${path}: ${selector} fills with --${painted[1]} and carries no --on-accent ink or --tick glyph`);
	}
	return problems;
}

export const paletteDistinctness: Law = {
	id: "palette-distinctness",
	why: "five roles that mean different things stay apart in hue or luminance, survive a colour-vision projection or say which glyph separates them, and never fill without their own ink; the five categorical hues stay apart too",
	check(tree: Tree): string[] {
		const problems: string[] = [];
		for (const name of THEMES) {
			const raw = tree.text(`themes/${name}.json`);
			if (raw === undefined) {
				problems.push(`themes/${name}.json: the palette is gone`);
				continue;
			}
			problems.push(...themeProblems(name, JSON.parse(raw) as Theme));
			problems.push(...hueProblems(name, JSON.parse(raw) as Theme));
		}
		for (const path of tree.paths()) {
			if (!path.startsWith(COMPONENTS) || !path.endsWith(".ts") || path.endsWith(".test.ts")) continue;
			problems.push(...fillProblems(path, tree.text(path) ?? ""));
		}
		return problems;
	},
	broken(tree: Tree): Tree {
		// The collision this law was written for, put back: the warning returns to the brand's own yellow,
		// so the fly and the caution are one colour at two lightnesses again.
		const name = "bytefly-dark";
		const theme = JSON.parse(tree.text(`themes/${name}.json`) ?? "{}") as Theme;
		theme.vars.warning = "#e3b341";
		return withFiles(tree, { [`themes/${name}.json`]: JSON.stringify(theme) });
	},
};
