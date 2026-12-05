/**
 * The reasoning ramp: seven level inks that have to stay seven steps apart.
 *
 * `thinkingOff`…`thinkingMax` are Pi's own scale rather than a design role, and they
 * paint one cell of the editor's border — `getThinkingBorderColor`, whose only caller is
 * `updateEditorBorderColor`. This pack's footer also prints the level's word; the border
 * has nothing else, so two tiers drawn in inks a reader cannot tell apart are one tier.
 *
 * Contrast cannot say that. It measured `thinkingMax` 8.29:1 on the canvas against
 * `thinkingXhigh`'s 7.51:1 while the two were 3.1 apart, because a ratio ladder reads a
 * paler colour as an escalation. So this suite is distance rather than ratio, and the
 * distance is OKLab — the space a perceptual step is measured in — where {@link RAMP} is
 * the floor a neighbouring pair owes and {@link QUIET} is the ordering the grey tail owes
 * instead of a distance.
 *
 * The arithmetic lives here rather than in `test/helpers/`: one suite reads it, and a
 * module a single suite reaches belongs with that suite.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** A theme document, as far as a palette reads it. */
interface Theme {
	vars: Record<string, string>;
	colors: Record<string, string | number>;
}

/** The variable that names the terminal canvas, which no color token stands for. */
const CANVAS = "canvas";

/**
 * The six tokens that colour a step of the ramp, coldest first. `thinkingOff` is not one
 * of them: it is the grey tail, and {@link QUIET} is what it owes.
 */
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

/**
 * The floor a neighbouring pair of step inks owes, in OKLab distance ×100.
 *
 * The tightest pair the palette ships is 12.0 (`thinkingXhigh` → `thinkingMax` in light)
 * and 13.2 in dark, so the floor sits four under what the palette earns rather than on
 * it: a landing runs neither this suite nor the formatter, and a branch trimmed to the
 * bar exactly sums over it with the next one.
 */
const RAMP = 8;

/**
 * The share of the next step's contrast the grey tail may reach.
 *
 * `thinkingOff` is a stage quieter than `thinkingMinimal`, not a colour further from it:
 * two greys a lane apart is the design, so distance would price the wrong thing. The
 * palette splits them at 5.07 against 6.15 on the dark canvas and 4.55 against 6.39 on
 * the light one, well under the share.
 */
const QUIET = 0.95;

const THEMES = ["bytefly-dark", "bytefly-light"] as const;

function loadTheme(name: string): Theme {
	return JSON.parse(readFileSync(fileURLToPath(new URL(`../themes/${name}.json`, import.meta.url)), "utf8")) as Theme;
}

/** A color token's ink as `#rrggbb`: its variable's value, or the literal it points at. */
function inkOf(theme: Theme, token: string): string {
	const value = theme.colors[token];
	if (typeof value !== "string" || value === "") throw new Error(`${token} is painted by the terminal, not the theme`);
	return value.startsWith("#") ? value : (theme.vars[value] ?? value);
}

/** The channels of a `#rrggbb` color, linearized for the spaces below. */
function linear(hex: string): [number, number, number] {
	const raw = hex.slice(1);
	return [1, 3, 5].map((at) => {
		const channel = Number.parseInt(raw.slice(at - 1, at + 1), 16) / 255;
		return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
}

/** A color in OKLab, whose euclidean distance is the perceptual one. */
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

/** How far apart two colors read, in OKLab distance ×100: 100 is black against white. */
function distance(one: string, other: string): number {
	const [a, b] = [oklab(one), oklab(other)];
	return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 100;
}

/** WCAG 2 relative luminance of a hex color. */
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

/**
 * The metric itself, against facts anyone can check: black on white is the whole range,
 * the two arguments commute, and — the reason this suite exists — the pair that shipped
 * as one tier measures under {@link RAMP} while a pair a reader separates measures over it.
 */
describe("the ramp metric", () => {
	test("spans black to white", () => {
		expect(distance("#000000", "#ffffff")).toBeCloseTo(100, 1);
		expect(distance("#ffffff", "#ffffff")).toBeCloseTo(0, 5);
	});

	test("is symmetric, so the argument order never matters", () => {
		expect(distance("#ff7b72", "#58a6ff")).toBeCloseTo(distance("#58a6ff", "#ff7b72"), 5);
	});

	test("separates a collapse from a step", () => {
		// `coral` against `redBright` was the top two levels of the dark ramp: one tier, drawn twice.
		expect(distance("#ff7b72", "#ff8a80")).toBeLessThan(RAMP / 2);
		// `thinkingLow` against `thinkingMedium`, which nobody has ever mistaken for one ink.
		expect(distance("#58a6ff", "#bc8cff")).toBeGreaterThan(RAMP);
	});
});

for (const name of THEMES) {
	const theme = loadTheme(name);

	describe(`theme ramp ${name}`, () => {
		test("every step of the ramp is a distinct ink", () => {
			for (let i = 1; i < HOT.length; i++) {
				const [below, above] = [HOT[i - 1] as string, HOT[i] as string];
				const [low, high] = [inkOf(theme, below), inkOf(theme, above)];
				expect(distance(low, high), `${below} ${low} → ${above} ${high}`).toBeGreaterThanOrEqual(RAMP);
			}
		});

		test("seven levels name seven variables", () => {
			// A token pointed at a neighbour's variable is a plateau declared rather than
			// drawn: the border cannot say which of the two the session is on.
			const named = LEVELS.map((token) => theme.colors[token]);
			expect(new Set(named).size, LEVELS.join(", ")).toBe(LEVELS.length);
		});

		test("the grey tail is quieter than the first step", () => {
			const canvas = theme.vars[CANVAS] as string;
			const tail = contrastRatio(inkOf(theme, "thinkingOff"), canvas);
			const first = contrastRatio(inkOf(theme, "thinkingMinimal"), canvas);
			expect(tail / first, "thinkingOff against thinkingMinimal").toBeLessThanOrEqual(QUIET);
		});
	});
}
