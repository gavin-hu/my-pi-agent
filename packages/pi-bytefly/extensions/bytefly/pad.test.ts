/**
 * The transcript's shared left margin: the store that follows Pi's output pad
 * and falls back until one is observed.
 */

import { describe, expect, test } from "bun:test";
import { createPadStore, DEFAULT_HOST_PAD } from "./pad.ts";

describe("createPadStore", () => {
	test("starts at the default and follows the last observed pad", () => {
		const pad = createPadStore();
		expect(pad.resolve()).toBe(DEFAULT_HOST_PAD);
		expect(pad.resolve(3)).toBe(3);
		expect(pad.resolve()).toBe(3);
	});

	test("clamps a fractional or negative observation and ignores a non-finite one", () => {
		const pad = createPadStore();
		expect(pad.resolve(2.9)).toBe(2);
		expect(pad.resolve(-1)).toBe(0);
		expect(pad.resolve(Number.NaN)).toBe(0);
		expect(pad.resolve(4)).toBe(4);
		expect(pad.resolve(Number.POSITIVE_INFINITY)).toBe(4);
	});

	test("a custom default is used until one is observed and a non-finite default falls back", () => {
		expect(createPadStore(5).resolve()).toBe(5);
		expect(createPadStore(Number.NaN).resolve()).toBe(DEFAULT_HOST_PAD);
	});
});
