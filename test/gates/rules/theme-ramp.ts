/**
 * The reasoning ramp: seven level inks that have to stay seven steps apart.
 *
 * `thinkingOff`…`thinkingMax` are Pi's own scale rather than a design role, and they paint one cell of
 * the editor's border. Two tiers drawn in inks a reader cannot tell apart are one tier.
 *
 * Contrast cannot say that: it reads a paler colour as an escalation. So this is distance rather than
 * ratio, and the distance is OKLab — the space a perceptual step is measured in — where `RAMP` is the
 * floor a neighbouring pair owes and `QUIET` is the ordering the grey tail owes instead of a distance.
 */

import { themePath } from "../graph.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** A theme document, as far as a palette reads it. */
interface Theme {
	vars: Record<string, string>;
	colors: Record<string, string | number>;
}

/** The variable that names the terminal canvas, which no color token stands for. */
const CANVAS = "canvas";

/** The six tokens that colour a step of the ramp, coldest first; `thinkingOff` is the grey tail. */
const HOT = [
	"thinkingMinimal",
	"thinkingLow",
	"thinkingMedium",
	"thinkingHigh",
	"thinkingXhigh",
	"thinkingMax",
] as const;

/** Every level token, tail included, which has to name a variable of its own. */
const LEVELS = ["thinkingOff", ...HOT] as const;

/** The floor a neighbouring pair of step inks owes, in OKLab distance ×100. */
const RAMP = 8;

/** The share of the next step's contrast the grey tail may reach. */
const QUIET = 0.95;

/** The two palettes this pack ships. */
const THEMES = ["bytefly-dark", "bytefly-light"] as const;

/** The channels of a `#rrggbb` colour, linearized for the spaces below. */
function linear(hex: string): [number, number, number] {
	const raw = hex.slice(1);
	return [1, 3, 5].map((at) => {
		const channel = Number.parseInt(raw.slice(at - 1, at + 1), 16) / 255;
		return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
}

/** A colour in OKLab, whose euclidean distance is the perceptual one. */
function oklab(hex: string): [number, number, number] {
	const [red, green, blue] = linear(hex);
	const [long, medium, short] = [
		Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue),
		Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue),
		Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue),
	];
	return [
		0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short,
		1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short,
		0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short,
	];
}

/** How far apart two colours read, in OKLab distance ×100: 100 is black against white. */
function distance(one: string, other: string): number {
	const [a, b] = [oklab(one), oklab(other)];
	return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 100;
}

/** WCAG 2 relative luminance of a hex colour. */
function luminance(hex: string): number {
	const [red, green, blue] = linear(hex);
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG 2 contrast ratio, 1-21. */
function contrastRatio(one: string, other: string): number {
	const lighter = Math.max(luminance(one), luminance(other));
	const darker = Math.min(luminance(one), luminance(other));
	return (lighter + 0.05) / (darker + 0.05);
}

/** A colour token's ink as `#rrggbb`: its variable's value, or the literal it points at. */
function inkOf(theme: Theme, token: string): string | undefined {
	const value = theme.colors[token];
	if (typeof value !== "string" || value === "") return undefined;
	return value.startsWith("#") ? value : (theme.vars[value] ?? value);
}

/** One palette's problems, in the words a reader can act on. */
function themeProblems(page: string, theme: Theme): string[] {
	const problems: string[] = [];
	for (let index = 1; index < HOT.length; index++) {
		const below = HOT[index - 1] ?? "";
		const above = HOT[index] ?? "";
		const [low, high] = [inkOf(theme, below), inkOf(theme, above)];
		if (low === undefined || high === undefined) {
			problems.push(`${page}: ${low === undefined ? below : above} is painted by the terminal, not the theme`);
			continue;
		}
		const apart = distance(low, high);
		if (apart < RAMP)
			problems.push(`${page}: ${below} ${low} → ${above} ${high} reads ${apart.toFixed(1)} apart, under ${RAMP}`);
	}
	// A token pointed at a neighbour's variable is a plateau declared rather than drawn.
	const named = LEVELS.map((token) => theme.colors[token]);
	const distinct = new Set(named.filter((value) => value !== undefined)).size;
	if (distinct !== LEVELS.length)
		problems.push(`${page}: the seven level tokens name ${distinct} inks, not ${LEVELS.length}`);
	const canvas = theme.vars[CANVAS];
	const tail = inkOf(theme, "thinkingOff");
	const first = inkOf(theme, "thinkingMinimal");
	if (canvas === undefined || tail === undefined || first === undefined) {
		problems.push(`${page}: the canvas, the tail or the first step is not a colour this theme names`);
	} else {
		const share = contrastRatio(tail, canvas) / contrastRatio(first, canvas);
		if (share > QUIET)
			problems.push(
				`${page}: the grey tail reads ${share.toFixed(2)} of the first step against the canvas, over ${QUIET}`,
			);
	}
	return problems;
}

export const themeRamp: Law = {
	id: "theme-ramp",
	why: "seven level inks stay seven OKLab steps apart in both palettes, with the grey tail quieter than the first step",
	check(tree: Tree): string[] {
		const problems: string[] = [];
		// The metric itself, against a fact anyone can check: if it stopped spanning black to white,
		// every step below would pass by measuring nothing.
		const span = distance("#000000", "#ffffff");
		if (Math.abs(span - 100) > 1)
			problems.push(`the ramp metric spans ${span.toFixed(1)}, not 100: the step checks below prove nothing`);
		for (const name of THEMES) {
			const page = themePath(tree, name);
			const raw = tree.text(page);
			if (raw === undefined) {
				problems.push(`${page}: the palette is gone`);
				continue;
			}
			problems.push(...themeProblems(page, JSON.parse(raw) as Theme));
		}
		return problems;
	},
	broken(tree: Tree): Tree {
		// Two neighbouring steps drawn in one ink: the plateau a reader cannot tell from a tier.
		const name = "bytefly-dark";
		const page = themePath(tree, name);
		const theme = JSON.parse(tree.text(page) ?? "{}") as Theme;
		const first = theme.colors.thinkingMinimal;
		if (first !== undefined) theme.colors.thinkingLow = first;
		return withFiles(tree, { [page]: JSON.stringify(theme) });
	},
};
