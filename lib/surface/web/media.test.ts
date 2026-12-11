/**
 * What the reader's device says: the two answers every page inherits, and the three a page asks
 * for where it applies.
 *
 * The two shipped blocks are asserted by what they must hide and keep — a printed app is the
 * document, not the chrome — and each builder by the query it must word, because a page that
 * answered the reader's own preference twice, two ways, is exactly what moving them here prevents.
 */

import { describe, expect, test } from "bun:test";
import { coarsePointer, hoverless, motionAllowed, reducedMotion, WEB_MEDIA_CSS } from "./media.ts";

describe("the media every page inherits", () => {
	test("prints the document without its chrome", () => {
		expect(WEB_MEDIA_CSS).toContain("@media print{");
		expect(WEB_MEDIA_CSS).toContain(
			".bf-app__head,.bf-app__sidebar,.bf-app__foot,.bf-gauge,.skip,.bf-dialog{display:none!important}",
		);
		expect(WEB_MEDIA_CSS).toContain("overflow:visible!important}");
	});

	test("keeps the drawn controls legible in forced colours", () => {
		expect(WEB_MEDIA_CSS).toContain("@media (forced-colors:active){");
		expect(WEB_MEDIA_CSS).toContain(".bf-md .md-check:checked{forced-color-adjust:none;background:Highlight");
		expect(WEB_MEDIA_CSS).toContain("outline-color:CanvasText");
	});

	test("drops the brand's ornaments where the medium cannot draw them", () => {
		// A gradient is not a colour a forced-colours mode or a printer can restate, and a clipped one
		// prints as a ghost. So the wordmark falls back to the page's ink, the three rules that wear the
		// gradient draw a hairline instead, and the glow goes — a fallback that ships is the proof the
		// ornament was never the only way to read the thing.
		expect(WEB_MEDIA_CSS).toContain(".bf-wordmark{background:none!important;-webkit-text-fill-color:currentColor");
		expect(WEB_MEDIA_CSS).toContain(
			'.bf-brand__rule,.bf-md hr,.bf-record[data-rule="brand"]::before{background:var(--border)!important}',
		);
		expect(WEB_MEDIA_CSS).toContain(".bf-dialog__panel{box-shadow:var(--shadow-2)!important}");
		expect(WEB_MEDIA_CSS).toContain(".bf-wordmark{background:none;-webkit-text-fill-color:CanvasText");
		expect(WEB_MEDIA_CSS).toContain(
			'.bf-brand__rule,.bf-md hr,.bf-record[data-rule="brand"]::before{background:CanvasText}',
		);
		expect(WEB_MEDIA_CSS).toContain(".bf-dialog__panel{box-shadow:none}");
		// The ornament answers a pointer only where the reader has not asked for less motion.
		expect(WEB_MEDIA_CSS).toContain(
			"@media (prefers-reduced-motion:reduce){\n.bf-dialog__panel{box-shadow:var(--shadow-2)}\n}",
		);
	});
});

describe("the answers a page asks for", () => {
	test("words each preference once, and wraps the page's own rules inside it", () => {
		expect(reducedMotion(".x{transition:none}")).toBe(
			"@media (prefers-reduced-motion: reduce){\n.x{transition:none}\n}",
		);
		expect(motionAllowed(".x{transition:background}")).toBe(
			"@media (prefers-reduced-motion:no-preference){\n.x{transition:background}\n}",
		);
		expect(coarsePointer(".x{min-height:44px}")).toBe("@media (pointer:coarse){\n.x{min-height:44px}\n}");
		expect(hoverless(".x{opacity:1}")).toBe("@media (hover:none){\n.x{opacity:1}\n}");
	});

	test("carries no page's own rule, so a page cannot inherit an override it never wrote", () => {
		expect(WEB_MEDIA_CSS).not.toContain(".review-");
		expect(WEB_MEDIA_CSS).not.toContain(".board-");
		expect(WEB_MEDIA_CSS).not.toContain(".browse-");
	});
});
