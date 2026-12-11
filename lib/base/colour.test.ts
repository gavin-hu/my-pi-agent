/**
 * The colour arithmetic: the metric that other suites measure with, held to facts anyone can check.
 *
 * A helper that quietly measured nothing would let every floor in the pack pass by default, so each
 * case here is an anchor rather than an implementation detail: black against white is 21:1 and 100 in
 * OKLab, a hue is the one the wheel says, an arc is the shorter one, and a simulation collapses the pair
 * a colour-blind reader loses while it keeps the pair they do not.
 */

import { describe, expect, test } from "bun:test";
import {
	channels,
	distance,
	hue,
	hueGap,
	linear,
	luminance,
	mix,
	oklab,
	ratio,
	simulate,
	withAlpha,
} from "./colour.ts";

describe("the colour arithmetic", () => {
	test("reads a hex as channels, in both spellings", () => {
		expect(channels("#0d1117")).toEqual([13, 17, 23]);
		expect(channels("#fff")).toEqual([255, 255, 255]);
		expect(channels(" #7bd88f ")).toEqual([123, 216, 143]);
	});

	test("linearizes on IEC's knee, so black stays black and white stays white", () => {
		expect(linear("#000000")).toEqual([0, 0, 0]);
		expect(linear("#ffffff")).toEqual([1, 1, 1]);
		expect(luminance("#ffffff")).toBeCloseTo(1, 5);
		expect(luminance("#000000")).toBeCloseTo(0, 5);
	});

	test("puts WCAG's two anchors where WCAG puts them", () => {
		expect(ratio("#ffffff", "#000000")).toBeCloseTo(21, 1);
		expect(ratio("#0d1117", "#0d1117")).toBeCloseTo(1, 5);
		// The brand's accent on its own canvas, which is the number the palette is read against.
		expect(ratio("#7aa2ff", "#0d1117")).toBeCloseTo(7.6, 1);
	});

	test("carries the ledger the palette is presented on, measured rather than quoted", () => {
		// Every role against the canvas it is drawn on, in both appearances. These are the numbers a
		// presentation cites, so they live here rather than in a hand: a retune that moves one fails
		// here instead of in prose nobody re-reads.
		const rows: ReadonlyArray<readonly [string, string, number]> = [
			["brand", "#7aa2ff", 7.61],
			["fly", "#ffd866", 13.76],
			["ok", "#7ed491", 10.56],
			["warn", "#ffab70", 10.19],
			["stop", "#ff7b72", 7.51],
		];
		const lightRows: ReadonlyArray<readonly [string, string, number]> = [
			["brand", "#0e7490", 5.36],
			["fly", "#8a6100", 5.54],
			["ok", "#1a7f4b", 5.02],
			["warn", "#9d4b00", 6.1],
			["stop", "#c81e3c", 5.67],
		];
		for (const [role, ink, on] of rows) expect(ratio(ink, "#0d1117"), `dark ${role}`).toBeCloseTo(on, 1);
		for (const [role, ink, on] of lightRows) expect(ratio(ink, "#ffffff"), `light ${role}`).toBeCloseTo(on, 1);
	});

	test("mixes toward the second colour, and returns the inputs at the ends", () => {
		expect(mix("#161b22", "#c9d1d9", 0)).toBe("#161b22");
		expect(mix("#161b22", "#c9d1d9", 1)).toBe("#c9d1d9");
		// The raised plane the web kit derives from the dark theme's surface and text.
		expect(mix("#161b22", "#c9d1d9", 0.06)).toBe("#21262d");
	});

	test("states each role's hue, as the wheel does", () => {
		expect(hue("#35d0e0")).toBeCloseTo(185.6, 1);
		expect(hue("#ffc857")).toBeCloseTo(40.4, 1);
		expect(hue("#7bd88f")).toBeCloseTo(132.9, 1);
		expect(hue("#ea7f28")).toBeCloseTo(26.9, 1);
		expect(hue("#ff6b6b")).toBeCloseTo(0, 1);
		// Grey has no hue; 0 is the answer rather than NaN.
		expect(hue("#808080")).toBe(0);
	});

	test("measures the shorter arc, never the subtraction", () => {
		// The light theme's stop sits at 349.4° and its warn at 28.7°: 39.3° apart, not 320.7°.
		expect(hueGap("#c81e3c", "#9d4b00")).toBeCloseTo(39.25, 1);
		expect(hueGap("#9d4b00", "#c81e3c")).toBeCloseTo(39.25, 1);
		// The one this card exists to separate: gold against the amber it used to sit beside.
		expect(hueGap("#ffc857", "#e3b341")).toBeCloseTo(1.87, 1);
		expect(hueGap("#ffc857", "#ea7f28")).toBeCloseTo(13.45, 1);
		expect(hueGap("#35d0e0", "#35d0e0")).toBe(0);
	});

	test("spans black to white in OKLab, so a distance is a step a reader can see", () => {
		expect(distance("#000000", "#ffffff")).toBeCloseTo(100, 0);
		expect(distance("#ffc857", "#ea7f28")).toBeGreaterThan(8);
		// Two inks a hundredth apart are one ink: the plateau a gate is for.
		expect(distance("#ffc857", "#ffc957")).toBeLessThan(1);
	});

	test("names the space it returns, so a caller can read it back", () => {
		const [lightness, , other] = oklab("#ffc857");
		expect(lightness).toBeGreaterThan(0.8);
		// A gold sits on the yellow-blue axis with a positive b, which is what survives a deutan projection.
		expect(other).toBeGreaterThan(0.1);
	});

	test("simulates a deficiency as a colour, not as a number", () => {
		expect(simulate("#ff6b6b", "deutan")).toMatch(/^#[0-9a-f]{6}$/);
		expect(simulate("#ff6b6b", "deutan")).not.toBe(simulate("#ff6b6b", "protan"));
		expect(simulate("#000000", "deutan")).toBe("#000000");
		expect(simulate("#ffffff", "deutan")).toBe("#ffffff");
	});

	test("states a translucent colour as the theme's own at a share", () => {
		// A page's tinted row and a card's paper are both one theme colour at an alpha, so the spelling
		// is `rgba()` of the same channels — in either hex spelling, and with the share as given.
		expect(withAlpha("#35d0e0", 0.08)).toBe("rgba(53,208,224,0.08)");
		expect(withAlpha("#fff", 1)).toBe("rgba(255,255,255,1)");
		expect(withAlpha("#0d1117", 0)).toBe("rgba(13,17,23,0)");
	});

	test("collapses the pair a deutan reader loses, and keeps the pair they do not", () => {
		const apart = (kind: "deutan" | "protan", one: string, other: string): number =>
			distance(simulate(one, kind), simulate(other, kind));
		// Stop against ok is the classic red-green collapse: closer once simulated than before.
		expect(apart("deutan", "#ff6b6b", "#7bd88f")).toBeLessThan(distance("#ff6b6b", "#7bd88f"));
		// Cyan against gold moves on the blue-yellow axis, which survives, so it keeps its step.
		expect(apart("deutan", "#35d0e0", "#ffc857")).toBeGreaterThan(8);
		expect(apart("protan", "#35d0e0", "#ffc857")).toBeGreaterThan(8);
	});
});
