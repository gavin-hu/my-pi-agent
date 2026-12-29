/**
 * The process-wide slot helper: one instance per key, created on first ask, shared
 * across every module cache that names the same key.
 */

import { describe, expect, test } from "bun:test";
import { processSlot } from "./process-state.ts";

describe("processSlot", () => {
	test("creates once per key and returns the same instance on later asks", () => {
		let created = 0;
		const make = (): { id: number } => ({ id: ++created });
		const first = processSlot("process-state-test/shared", make);
		const second = processSlot("process-state-test/shared", make);
		expect(second).toBe(first);
		expect(created).toBe(1);
	});

	test("keeps separate keys separate", () => {
		const left = processSlot("process-state-test/left", () => ({ side: "left" }));
		const right = processSlot("process-state-test/right", () => ({ side: "right" }));
		expect(left).not.toBe(right);
		expect(left.side).toBe("left");
		expect(right.side).toBe("right");
	});
});
