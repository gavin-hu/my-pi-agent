/**
 * The bounded fan-out: a non-finite/NaN width never produces a sparse result.
 */

import { describe, expect, test } from "bun:test";
import { mapConcurrent } from "./pool.ts";

describe("mapConcurrent", () => {
	test("clamps a NaN limit to one worker and keeps input order", async () => {
		const seen: number[] = [];
		const result = await mapConcurrent([1, 2, 3], Number.NaN, async (item, index) => {
			seen.push(index);
			return item * 2;
		});
		expect(result).toEqual([2, 4, 6]);
		expect(seen).toEqual([0, 1, 2]);
	});

	test("clamps infinity to the item count", async () => {
		let active = 0;
		let peak = 0;
		const result = await mapConcurrent([1, 2, 3], Number.POSITIVE_INFINITY, async (item) => {
			active += 1;
			peak = Math.max(peak, active);
			await Promise.resolve();
			active -= 1;
			return item;
		});
		expect(result).toEqual([1, 2, 3]);
		expect(peak).toBe(3);
	});
});
