/**
 * The done meter: the toolbar's `n/m done`, and the one colour it does not take from the kit.
 *
 * The kit's gauge fills with the page's own cyan, which says how far a page has got; this meter counts a
 * lane, so the page hands it that lane's role — the same table that paints the lane's head, its dot and a
 * finished card's marks. It is a suite of its own for `bundle.test.ts`'s reason: `pages.test.ts` holds the
 * page's own rules and is at its named height, so a new guard lands beside it rather than inside it.
 */

import { describe, expect, test } from "bun:test";
import { WEB_COMPONENTS_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/components.ts";
import { ownRules } from "../../../../../test/helpers/board-document.ts";
import { LANE_WORDS } from "../card/tone.ts";

describe("the done meter", () => {
	test("fills in the lane it counts, and leaves the kit its own cyan", () => {
		const drawn = ownRules();
		const meter = drawn.match(/\.board-progress\{([^}]*)\}/)?.[1] ?? "";
		// The role is read from the lane table rather than spelled here, so a recoloured `done`
		// recolours the meter with the lane it counts.
		expect(meter).toContain(`--lane-role:var(--${LANE_WORDS.done.role})`);
		// The kit sets the fill on one class, so the page's rule is scoped under its own: it wins
		// without an `!important`, and `/code` and `/plan` keep the cyan.
		expect(drawn).toContain(".board-progress .bf-gauge__cells{color:var(--lane-role)}");
		expect(WEB_COMPONENTS_CSS).toContain(".bf-gauge__cells{color:var(--signature");
	});
});
