/**
 * Pricing the dock's slot: the rows a docked screen may fill, after the pack's registered chrome and
 * the host's own footer. Every case that registers clears its entry again, and the price is read from a
 * cleared chip record: a writer that painted a chip and left it up would otherwise price this suite's
 * terminal one row short, in whatever order the files ran.
 */

import { beforeEach, describe, expect, test } from "bun:test";
import { clearChips } from "../../../../../test/helpers/chips.ts";
import { chromeBelow, dockSlot, registerChromeBelow } from "./dock.ts";
import { chipRows, setChip, STATUS_KEYS } from "./glyphs.ts";

/** A target that draws nothing: these cases are about the price, not the host's status line. */
const QUIET = { setStatus: (): void => undefined };

describe("dockSlot", () => {
	beforeEach(() => clearChips());
	test("keeps the host's two footer rows when nothing is registered", () => {
		// The regression this suite exists for: an unregistered height is Pi's own footer, not nothing,
		// so a 36-row terminal still spends the path row, the status row and the dock's edge.
		expect(chromeBelow()).toBe(0);
		// A suite that painted a chip gives the record back, so this price cannot be read off it.
		expect(chipRows()).toBe(0);
		expect(dockSlot(36)).toBe(33);
		expect(dockSlot(24)).toBe(21);
		expect(dockSlot(18)).toBe(15);
	});

	test("prices the host's third row while a chip is up, and gives it back on the clear", () => {
		// Pi draws one more row under its footer while any extension chip is up (#1401): a board that
		// does not price it draws over its own closing rule, which is what the live sweep measures.
		setChip(QUIET, STATUS_KEYS.planMode, "≡ plan");
		try {
			expect(chipRows()).toBe(1);
			expect(dockSlot(36)).toBe(32);
			expect(dockSlot(24)).toBe(20);
			expect(dockSlot(18)).toBe(14);
		} finally {
			setChip(QUIET, STATUS_KEYS.planMode, undefined);
		}
		expect(dockSlot(36)).toBe(33);
	});

	test("one row however many chips are up", () => {
		setChip(QUIET, STATUS_KEYS.planMode, "≡ plan");
		setChip(QUIET, STATUS_KEYS.jobs, "▸ 2");
		try {
			expect(chipRows()).toBe(1);
			expect(dockSlot(36)).toBe(32);
		} finally {
			setChip(QUIET, STATUS_KEYS.planMode, undefined);
			setChip(QUIET, STATUS_KEYS.jobs, undefined);
		}
	});

	test("a bar replaces the host's rows whole, chip or no chip", () => {
		// bytefly's bar is drawn in the footer's place, and the sweep reads `bar 2` with a chip up: a
		// registered bar must not be charged for a host row it covers (#1401).
		const clear = registerChromeBelow("test.footer", 2);
		setChip(QUIET, STATUS_KEYS.planMode, "≡ plan");
		try {
			expect(dockSlot(36)).toBe(33);
		} finally {
			setChip(QUIET, STATUS_KEYS.planMode, undefined);
			clear();
		}
	});

	test("prices the same slot for a bar as tall as the host's footer", () => {
		// bytefly's bar replaces Pi's footer rather than adding to it, so the bytefly-on shape is
		// unchanged by the floor.
		const clear = registerChromeBelow("test.footer", 2);
		try {
			expect(dockSlot(36)).toBe(33);
			expect(dockSlot(24)).toBe(21);
			expect(dockSlot(18)).toBe(15);
		} finally {
			clear();
		}
	});

	test("moves the slot up for a bar taller than the host's footer", () => {
		const clear = registerChromeBelow("test.footer", 4);
		try {
			expect(dockSlot(36)).toBe(31);
		} finally {
			clear();
		}
	});

	test("replaces one owner's registration instead of stacking a second one", () => {
		const first = registerChromeBelow("test.footer", 3);
		const second = registerChromeBelow("test.footer", 5);
		try {
			expect(chromeBelow()).toBe(5);
		} finally {
			second();
			first();
		}
		expect(chromeBelow()).toBe(0);
	});

	test("restores the host's footer when the last bar is deregistered", () => {
		const clear = registerChromeBelow("test.footer", 6);
		expect(dockSlot(36)).toBe(29);
		clear();
		expect(dockSlot(36)).toBe(33);
	});

	test("floors a registered height at zero rows", () => {
		const clear = registerChromeBelow("test.footer", -3);
		try {
			expect(chromeBelow()).toBe(0);
			expect(dockSlot(36)).toBe(33);
		} finally {
			clear();
		}
	});

	test("answers undefined for an unmeasured terminal and never prices below one row", () => {
		expect(dockSlot(undefined)).toBeUndefined();
		expect(dockSlot(Number.NaN)).toBeUndefined();
		expect(dockSlot(2)).toBe(1);
		expect(dockSlot(4.9)).toBe(1);
	});
});
