/**
 * What the reader's device says: the two answers every page inherits, and the three a page asks
 * for where it applies.
 *
 * The two shipped blocks are asserted by what they must hide and keep — a printed app is the
 * document, not the chrome — and each builder by the query it must word, because a page that
 * answered the reader's own preference twice, two ways, is exactly what moving them here prevents.
 */

import { describe, expect, test } from "bun:test";
import { docHead, markIcon } from "../page/atoms.ts";
import { THEME_TOGGLE_JS, themeScript } from "../page/theme.ts";

const THEME_JS = themeScript();
import { THEME_JS_PATH } from "../page/paths.ts";
import { coarsePointer, hoverless, motionAllowed, reducedMotion, WEB_MEDIA_CSS } from "./media.ts";
import { WEB_COMPONENTS_CSS } from "./components.ts";

describe("the tab's own answer", () => {
	test("follows the appearance the page shows, not the one the system is in", () => {
		// The markup answers a reader with no script: the dark icon plain, the light one behind the
		// system query. A saved choice is a different fact, so both scripts settle the pair through the
		// ids — and the icon that loses says `not all`, because an empty media attribute means apply.
		const icon = markIcon();
		expect(icon).toContain('id="tab-mark-dark"');
		expect(icon).toContain('id="tab-mark-light"');
		expect(icon).toContain("data-mark=");
		for (const script of [THEME_JS, THEME_TOGGLE_JS]) {
			expect(script).toContain("tab-mark-dark");
			expect(script).toContain("tab-mark-light");
			expect(script).toContain("not all");
			expect(script).toContain('getPropertyValue("--accent")');
			expect(script).toContain('getPropertyValue("--signature")');
		}
		// The bootstrap can only settle a head it already has: the icons are written above the script,
		// in docHead's own order and not by luck.
		const head = docHead({ title: "board" });
		expect(head.indexOf('id="tab-mark-dark"')).toBeLessThan(head.indexOf(THEME_JS_PATH));
		// One click paints the glyph, its label and the tab together, so the three answers cannot disagree.
		expect(THEME_TOGGLE_JS).toContain("markIcons(theme)");
	});
});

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
		// A gradient is not a colour a forced-colours mode or a printer can restate. So the rules that
		// wear it draw a hairline instead, and the glow goes — a fallback that ships is the proof the
		// ornament was never the only way to read the thing. The wordmark is the page's ink in both, so it
		// asks for no rule of its own: a fallback for a clip it no longer wears would be dead CSS.
		expect(WEB_MEDIA_CSS).not.toContain(".bf-wordmark");
		expect(WEB_MEDIA_CSS).toContain(
			'.bf-md hr,.bf-record[data-rule="brand"]::before{background:var(--border)!important}',
		);
		// Paper draws two of the three, and the third is not a near miss: the rule under the mark sits in
		// the head this block has already hidden, so naming it here was a selector no print could match.
		// High Contrast draws it on screen, which is why the block below keeps it.
		const printStart = WEB_MEDIA_CSS.indexOf("@media print{");
		const printBlock = WEB_MEDIA_CSS.slice(printStart, WEB_MEDIA_CSS.indexOf("\n}", printStart));
		expect(printBlock).not.toContain(".bf-brand__rule");
		expect(WEB_MEDIA_CSS).toContain(".bf-dialog__panel{box-shadow:var(--shadow-2)!important}");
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

	test("and the kit answers a finger for its own icon button", () => {
		// The rule a finger needs sits in the components layer beside the rule a mouse needs, because a
		// layer beats specificity: no shell or page rule can widen the 30px box, so the 44 is stated
		// where the 30 is (#1691). Every page that draws an icon button inherits it — browse's
		// disclosure, the team card's closes, and the chrome's key sheet and theme toggle — and the
		// mouse's own target is not touched by it.
		expect(WEB_COMPONENTS_CSS).toContain("@media (pointer:coarse){\n.bf-btn--icon{min-width:44px;min-height:44px}\n}");
		expect(WEB_COMPONENTS_CSS).toContain(".bf-btn--icon{min-width:30px;text-align:center;line-height:1}");
	});

	test("and states one target for the family, at both pointers", () => {
		// The icon rule above fixed one variant. The switch, the boxed action and the prompt line were
		// left at their type's own height — 21 for the prompt line, 26 for a tab — so the floor is the
		// family's: a pointer's 24 skips the inline variants to keep the row's line height, while a
		// finger's 44 includes every button, ghost and small included.
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-btn:not(.bf-btn--sm,.bf-btn--ghost),.bf-tabs__item,.bf-field--button{min-height:24px}",
		);
		expect(WEB_COMPONENTS_CSS).toContain(
			"@media (pointer:coarse){\n.bf-btn,.bf-tabs__item,.bf-field--button{min-height:44px}\n}",
		);
		// The reload is the smallest control a page draws — 14px of word with no padding — and the one
		// action a stale page offers, so it takes the same pair beside its own rule.
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-reload{appearance:none;color:var(--warn);cursor:pointer;min-height:24px}",
		);
		expect(WEB_COMPONENTS_CSS).toContain("@media (pointer:coarse){\n.bf-reload{min-height:44px}\n}");
	});
});
