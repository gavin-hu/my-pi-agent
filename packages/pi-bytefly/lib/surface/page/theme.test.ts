/**
 * The page-facing `/theme.js` body: the session's live theme setting resolves to palette slots
 * per request, and an absent setting falls back to the shipped defaults.
 */

import { describe, expect, test } from "bun:test";
import { themeScript, themeScriptFor, webThemeSlots } from "./theme.ts";

describe("themeScriptFor", () => {
	test("uses the default palette when the session names no theme", () => {
		expect(themeScriptFor()).toBe(themeScript(webThemeSlots(undefined)));
		expect(themeScriptFor(() => undefined)).toBe(themeScript(webThemeSlots(undefined)));
	});

	test("reads the live setting on each request", () => {
		let setting = "bytefly-warm";
		const script = () => themeScriptFor(() => setting);
		const warm = script();
		expect(warm).toBe(themeScript(webThemeSlots("bytefly-warm")));
		setting = "bytefly-cool/bytefly-warm";
		const pair = script();
		expect(pair).toBe(themeScript(webThemeSlots("bytefly-cool/bytefly-warm")));
		expect(pair).not.toBe(warm);
	});

	test("serves both canvases for each dual single theme", () => {
		let setting = "bytefly-cool";
		expect(themeScriptFor(() => setting)).toContain('var L="cool-light",D="cool",P=null');
		setting = "bytefly-warm";
		expect(themeScriptFor(() => setting)).toContain('var L="warm-light",D="warm",P=null');
	});
});
