/**
 * Pricing the dock's slot: the rows a docked screen may fill, after the pack's registered chrome and
 * the host's own footer. Every case that registers clears its entry again, so one suite cannot price
 * another suite's screen through the process registry.
 */

import { describe, expect, test } from "bun:test";
import { chromeBelow, dockSlot, registerChromeBelow } from "./dock.ts";

describe("dockSlot", () => {
	test("keeps the host's two footer rows when nothing is registered", () => {
		// The regression this suite exists for: an unregistered height is Pi's own footer, not nothing,
		// so a 36-row terminal still spends the path row, the status row and the dock's edge.
		expect(chromeBelow()).toBe(0);
		expect(dockSlot(36)).toBe(33);
		expect(dockSlot(24)).toBe(21);
		expect(dockSlot(18)).toBe(15);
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
