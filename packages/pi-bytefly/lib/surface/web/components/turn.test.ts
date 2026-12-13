/**
 * The kit's turn mark: one ring, two hosts, and the two facts it reads.
 *
 * The sheet is the component, so this suite holds it as text: the box, the ink, the cadence, and the
 * answers a reader's device and a printer get. The browser's own reading of it — a parked plan review's
 * chip wearing it — is `extensions/plan/web/web-shortcuts.test.ts`, because a mark that turns is only
 * proved against a page that turned it on.
 */

import { describe, expect, test } from "bun:test";
import { WEB_TURN_CSS } from "./turn.ts";

describe("the kit's turn mark", () => {
	test("reserves its box, and takes its ink from the host", () => {
		// The box is reserved in both states, so a turn starting never moves the word beside it, and the
		// ink is currentColor: a host says whose turn it is with a tone, never with a colour rule of its own.
		expect(WEB_TURN_CSS).toContain(
			".bf-spin{flex:0 0 auto;align-self:center;inline-size:8px;block-size:8px;border-radius:50%;border:1.5px solid transparent;border-top-color:currentColor;visibility:hidden}",
		);
		expect(WEB_TURN_CSS).not.toContain("var(--success)");
	});

	test("turns on the host's one word, at the kit's cadence", () => {
		expect(WEB_TURN_CSS).toContain(
			".bf-spin--on{visibility:visible;animation:turn-rotate var(--motion-turn) linear infinite}",
		);
		expect(WEB_TURN_CSS).toContain("@keyframes turn-rotate{to{transform:rotate(360deg)}}");
		// The keyframes name is deliberately unprefixed: a page's sheet is inlined in its document, and
		// a bf- word there reads as a class the page emits (the plan page's own class guard scans it).
		expect(WEB_TURN_CSS).not.toContain("@keyframes bf-");
	});

	test("keeps the fact and drops the movement where a reader asked for less", () => {
		expect(WEB_TURN_CSS).toContain(
			"@media (prefers-reduced-motion: reduce){\n.bf-spin--on{animation:none;border-color:currentColor}\n}",
		);
		// A frame is a snapshot, so a turn's motion says nothing on paper.
		expect(WEB_TURN_CSS).toContain("@media print{.bf-spin{display:none}}");
	});

	test("lends itself to a live chip, whose glyph keeps the slot at rest", () => {
		// The chip's part is absent until the turn is on, so four served pages pay no width for a mark
		// they never draw; and the glyph steps aside for exactly the time the ring is there.
		expect(WEB_TURN_CSS).toContain(".bf-live__spin{display:none}");
		expect(WEB_TURN_CSS).toContain(".bf-live:has(.bf-spin--on) .bf-live__spin{display:inline-block}");
		expect(WEB_TURN_CSS).toContain(".bf-live:has(.bf-spin--on) .bf-live__glyph{display:none}");
	});
});
