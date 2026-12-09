/**
 * The contrast maths and the table it feeds: a ratio, an alpha over a plane, and the floors.
 *
 * The kit promises ratios rather than hexes, so the arithmetic is the thing that must be right:
 * a ratio is the WCAG one (luminance, 1..21), `over` is the compositing a lane's tinted paper is,
 * and every floor is at least 1 by definition. The palette suite reads {@link PAIRS}; this holds
 * the instrument that answers for it, so a broken formula fails here rather than as a palette that
 * looks tuned.
 */

import { describe, expect, test } from "bun:test";
import { AA, AA_LARGE, PAIRS, QUIET, STEP, over, ratio } from "./palette-contrast.ts";

describe("the contrast maths", () => {
	test("answers the WCAG ratio between two colours, and is symmetric", () => {
		expect(ratio("#ffffff", "#000000")).toBeCloseTo(21, 0);
		expect(ratio("#000000", "#000000")).toBeCloseTo(1, 5);
		expect(ratio("#123456", "#abcdef")).toBeCloseTo(ratio("#abcdef", "#123456"), 10);
		// The thresholds the floors are written in, on a pair either side of AA.
		expect(ratio("#ffffff", "#ffffff")).toBeLessThan(AA);
	});

	test("reads a three-digit hex the way a six-digit one would", () => {
		expect(ratio("#fff", "#000")).toBeCloseTo(ratio("#ffffff", "#000000"), 10);
	});

	test("lays a translucent colour over an opaque one", () => {
		// Nothing over a plane is the plane; all of a colour over a plane is the colour.
		expect(over("rgba(0,0,0,0)", "#123456")).toBe("#123456");
		expect(over("rgba(18,52,86,1)", "#ffffff")).toBe("#123456");
		expect(over("rgba(255,255,255,0.5)", "#000000")).toBe("#808080");
	});

	test("hands the floor only hex, because a tint is composited before it is measured", () => {
		// `ratio` is the floor's and reads hex; the kit's translucent tokens never reach it directly,
		// which is what `over` is for — a lane's paper is measured as the opaque colour it reads as.
		for (const translucent of ["rgba(53,208,224,0.08)", "rgba(0,0,0,0)", "rgba(255,255,255,1)"]) {
			expect(over(translucent, "#0d1117")).toMatch(/^#[0-9a-f]{6}$/);
		}
	});

	test("states floors that a pair can be held to", () => {
		// A floor under 1 asks nothing, a pair with no floor is a promise nobody checks, and a quiet
		// step at or above one is not quieter than what it sits under.
		expect([AA, AA_LARGE, STEP]).toEqual([...[AA, AA_LARGE, STEP]].filter((floor) => floor >= 1));
		expect(QUIET).toBeLessThan(1);
		expect(AA * QUIET).toBeLessThan(AA);
	});

	test("names every pair once, and only with floors the maths can answer", () => {
		// A repeated name is two entries a reader cannot tell apart in a refusal.
		const names = PAIRS.map((pair) => pair.on);
		expect(new Set(names).size).toBe(names.length);
		expect(PAIRS.length).toBeGreaterThan(10);
		expect(PAIRS.every((pair) => pair.floor >= 1 && pair.fg.startsWith("--") && pair.bg.startsWith("--"))).toBe(true);
	});
});
