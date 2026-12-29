/**
 * The input-modality bootstrap and the one ring selector that reads it.
 *
 * The attribute is stated once, in one module, and the head script composes the body that writes
 * it; the reset's ring reads the same attribute so a script focus after a key shows the ring.
 */

import { describe, expect, test } from "bun:test";
import { MODALITY_ATTR, WEB_RESET_CSS } from "../web/reset.ts";
import { INPUT_MODALITY_JS } from "./modality.ts";
import { themeScript } from "./theme.ts";

const THEME_JS = themeScript();

describe("input modality", () => {
	test("names the attribute once on the document element", () => {
		expect(MODALITY_ATTR).toBe("data-modality");
		expect(INPUT_MODALITY_JS).toContain(`"${MODALITY_ATTR}"`);
	});

	test("starts as a pointer page and follows the reader's input", () => {
		expect(INPUT_MODALITY_JS).toContain('"pointer"');
		expect(INPUT_MODALITY_JS).toContain('"keyboard"');
		expect(INPUT_MODALITY_JS).toContain('addEventListener("keydown"');
		expect(INPUT_MODALITY_JS).toContain('addEventListener("pointerdown"');
		expect(INPUT_MODALITY_JS).toContain('addEventListener("mousedown"');
		expect(INPUT_MODALITY_JS).toContain('addEventListener("touchstart"');
		expect(() => new Function(INPUT_MODALITY_JS)).not.toThrow();
	});

	test("is composed into the head bootstrap, and the reset ring reads it", () => {
		expect(THEME_JS).toContain(INPUT_MODALITY_JS);
		expect(THEME_JS).toContain(`"${MODALITY_ATTR}"`);
		expect(WEB_RESET_CSS).toContain(`html[${MODALITY_ATTR}="keyboard"] :focus`);
		expect(WEB_RESET_CSS).toContain(":focus-visible");
		expect(() => new Function(THEME_JS)).not.toThrow();
	});
});
