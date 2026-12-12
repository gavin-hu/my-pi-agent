/**
 * The palette's copies outside `themes/`: the icon and the served stylesheet, held to the inks they copy.
 *
 * A theme states its colours once, in `themes/bytefly-*.json`, and three files restate some of them —
 * a poster, a cover and the site's stylesheet — because the medium cannot import the theme: a page
 * opened from `file://` has no module loader. Those three restatements are held by the suites beside
 * them, against the kit's tokens. The favicon had no such reader: `docs/assets/favicon.svg` pinned
 * the brand's two inks and a plate of its own, so a palette change left the icon on the old one.
 *
 * Two things a copy can get wrong and no suite could see:
 *  - **Whose ink it is.** A hex that no palette states is a second design wearing the brand's shape.
 *    The plate is the *dark* canvas rather than undrawn, and that is deliberate: the brand blue reads
 *    10.98:1 on it and 1.80:1 bare on white, so one asset serves both a light and a dark tab.
 *  - **Whether it can be read at all**, which a copied value can lose when the theme moves under it.
 *    The same holds for the site's five tiers that no role owns a floor for — a status ink read as UI,
 *    and a code span read as words.
 *
 * The arithmetic is this file's own, like `palette-distinctness`'s and for the same reason: a law that
 * imported `lib/base/colour.ts` could be broken by editing the tree it judges. The floors are WCAG 2's
 * and are stated here as numbers, so a pair is measured against a promise rather than against a value.
 */

import { themePath } from "../graph.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** A theme document, as far as a copy reads it. */
interface Theme {
	vars: Record<string, string>;
	colors: Record<string, string | number>;
}

/** The palette the icon copies: a tab has one appearance, and the plate is the dark canvas. */
const THEME = "bytefly-dark";

/** The icon, whose three hexes are the theme's canvas, brand and mark inks. */
const ICON = "docs/assets/favicon.svg";

/** The site's stylesheet: one palette per appearance, served as written. */
const SITE = "docs/assets/css/site.css";

/** The site's blocks, as the selector that opens each one: light first, then the explicit dark. */
const SITE_BLOCKS: ReadonlyArray<readonly [appearance: string, selector: string]> = [
	["light", ":root"],
	["dark", ':root[data-theme="dark"]'],
];

/** An ink read as UI — a status colour, the mark — owes WCAG's 3:1 for a graphical object. */
const UI = 3;

/** A value read as words owes WCAG AA's 4.5:1. */
const WORDS = 4.5;

/**
 * The site's tiers that no role floors, and what each is read as.
 *
 * `--success`, `--warning` and `--danger` are the statuses the kit's `PAIRS` holds as UI; `--mark` is
 * the mark, drawn rather than read; `--code-text` is the ink of a code span, which is words. The six
 * `SITE_TOKENS` rows a floor already covers — `text`, `muted`, `dim`, `accent` and the two planes —
 * stay where they are, in `test/theme.test.ts`.
 */
const SITE_TIERS: ReadonlyArray<readonly [token: string, floor: number, read: string]> = [
	["--success", UI, "a status colour read as UI"],
	["--warning", UI, "a status colour read as UI"],
	["--danger", UI, "a status colour read as UI"],
	["--mark", UI, "the mark, drawn rather than read"],
	["--code-text", WORDS, "a code span's ink, read as words"],
];

/** One `#rrggbb` literal, wherever a file states it. */
const HEX = /#[0-9a-fA-F]{6}/g;

/** The two planes a page's own words and marks can sit on. */
const PLANES = ["--canvas", "--canvas-subtle"] as const;

/** A colour's channels, linearized: IEC 61966-2-1's knee at 0.04045. */
function linear(hex: string): [number, number, number] {
	const raw = hex.slice(1);
	return [1, 3, 5].map((at) => {
		const channel = Number.parseInt(raw.slice(at - 1, at + 1), 16) / 255;
		return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
}

/** WCAG 2 relative luminance. */
function luminance(hex: string): number {
	const [red, green, blue] = linear(hex);
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG 2 contrast ratio, 1-21. */
function contrast(one: string, other: string): number {
	const [lighter, darker] = [luminance(one), luminance(other)].sort((left, right) => right - left) as [number, number];
	return (lighter + 0.05) / (darker + 0.05);
}

/** The hex a value names, or `undefined` when it is not one a floor can measure. */
function hexOf(value: string | undefined): string | undefined {
	const trimmed = (value ?? "").trim();
	return new RegExp(`^${HEX.source}$`, "i").test(trimmed) ? trimmed : undefined;
}

/** Every `--name: value;` declaration in one block of a stylesheet, as the value each states. */
function tokensOf(css: string, selector: string): Map<string, string> {
	const at = css.indexOf(`${selector} {`);
	if (at < 0) return new Map();
	const body = css.slice(at, css.indexOf("}", at));
	return new Map(
		[...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((match) => [`--${match[1] ?? ""}`, (match[2] ?? "").trim()]),
	);
}

/** The icon's problems: whose inks it wears, and whether they are readable on its plate. */
function iconProblems(svg: string | undefined, theme: Theme): string[] {
	if (svg === undefined) return [`${ICON}: the icon is gone`];
	const problems: string[] = [];
	const plate = /fill="(#[0-9a-fA-F]{6})"/.exec(svg)?.[1];
	const strokes = [...svg.matchAll(/stroke="(#[0-9a-fA-F]{6})"/g)].map((match) => match[1] ?? "");
	const canvas = theme.vars.canvas ?? "";
	const brand = theme.vars.accent ?? "";
	const mark = theme.vars.signature ?? "";
	if (plate !== canvas) {
		problems.push(`${ICON}: the plate is ${plate ?? "unstated"}, the theme's canvas is ${canvas}`);
	}
	const wanted: ReadonlyArray<readonly [name: string, ink: string]> = [
		["the brand stroke", brand],
		["the mark's stroke", mark],
	];
	if (strokes.length !== wanted.length) {
		problems.push(`${ICON}: the icon strokes ${strokes.length} inks, not ${wanted.length}: the brand and the mark`);
	}
	for (const [at, [name, ink]] of wanted.entries()) {
		const stated = strokes[at];
		if (stated === undefined) continue;
		if (stated !== ink) problems.push(`${ICON}: ${name} is ${stated}, the theme's ink is ${ink}`);
	}
	// A hex the theme does not state is a second design: the plate and the two inks are the whole file.
	const known = new Set([canvas.toLowerCase(), brand.toLowerCase(), mark.toLowerCase()]);
	for (const hex of svg.match(HEX) ?? []) {
		if (!known.has(hex.toLowerCase())) {
			problems.push(`${ICON}: ${hex} is no palette's colour; the icon wears the canvas, the brand and the mark`);
		}
	}
	// The plate exists so the bright inks stay readable wherever a tab is drawn: bare on paper, the
	// brand blue reads 1.80:1.
	if (plate !== undefined) {
		for (const [name, ink] of wanted) {
			const got = contrast(ink, plate);
			if (got < UI) problems.push(`${ICON}: ${name} reads ${got.toFixed(2)}:1 on the plate, under ${UI}`);
		}
	}
	return problems;
}

/** The site's problems: each unfloored tier, on the page's own two planes, in both palettes. */
function siteProblems(css: string | undefined): string[] {
	if (css === undefined) return [`${SITE}: the stylesheet is gone`];
	const problems: string[] = [];
	for (const [appearance, selector] of SITE_BLOCKS) {
		const tokens = tokensOf(css, selector);
		if (tokens.size === 0) {
			problems.push(`${SITE}: the ${appearance} palette's ${selector} block is gone`);
			continue;
		}
		for (const [token, floor, read] of SITE_TIERS) {
			const ink = hexOf(tokens.get(token));
			if (ink === undefined) {
				problems.push(
					`${SITE}: ${appearance} ${token} is ${tokens.get(token) ?? "unstated"}, which no floor can measure`,
				);
				continue;
			}
			for (const plane of PLANES) {
				const ink2 = hexOf(tokens.get(plane));
				if (ink2 === undefined) {
					problems.push(`${SITE}: ${appearance} ${plane} is not a colour this law can measure`);
					continue;
				}
				const got = contrast(ink, ink2);
				if (got < floor) {
					problems.push(
						`${SITE}: ${appearance} ${token} is ${got.toFixed(2)}:1 on ${plane}, under ${floor} for ${read}`,
					);
				}
			}
		}
	}
	return problems;
}

export const paletteCopies: Law = {
	id: "palette-copies",
	why: "every palette copy outside `themes/` wears the inks it copies, and every tier a role does not floor stays readable on the page's own planes",
	check(tree: Tree): string[] {
		const problems: string[] = [];
		const page = themePath(tree, THEME);
		const raw = tree.text(page);
		if (raw === undefined) {
			problems.push(`${page}: the palette is gone`);
		} else {
			problems.push(...iconProblems(tree.text(ICON), JSON.parse(raw) as Theme));
		}
		problems.push(...siteProblems(tree.text(SITE)));
		return problems;
	},
	broken(tree: Tree): Tree {
		// The brand's ink replaced by a status colour: the copy that is still a hex, still on a plate,
		// and no longer the palette's.
		const theme = JSON.parse(tree.text(themePath(tree, THEME)) ?? "{}") as Theme;
		const ink = theme.vars?.danger ?? "#ff6b6b";
		return withFiles(tree, { [ICON]: (tree.text(ICON) ?? "").replace(/stroke="#[0-9a-fA-F]{6}"/, `stroke="${ink}"`) });
	},
};
