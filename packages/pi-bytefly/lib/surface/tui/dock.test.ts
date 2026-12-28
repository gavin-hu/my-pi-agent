/**
 * The dock's process-global chrome registry: re-registering replaces a surface's own rows, and a
 * stale unregister cannot remove the registration that replaced it.
 */

import { describe, expect, test } from "bun:test";
import { chromeBelow, registerChromeBelow } from "./dock.ts";

describe("registerChromeBelow", () => {
	test("replaces a surface's own rows and ignores a stale unregister", () => {
		const firstKey = "dock-test-first";
		const secondKey = "dock-test-second";
		const first = registerChromeBelow(firstKey, 2);
		const second = registerChromeBelow(secondKey, 1);
		try {
			expect(chromeBelow()).toBe(3);
			const replacement = registerChromeBelow(firstKey, 4);
			expect(chromeBelow()).toBe(5);
			first();
			expect(chromeBelow()).toBe(5);
			replacement();
			second();
			expect(chromeBelow()).toBe(0);
		} finally {
			first();
			second();
			// Both test keys are removed by the replacements or originals above.
			const cleanup = registerChromeBelow(firstKey, 0);
			cleanup();
			const cleanupSecond = registerChromeBelow(secondKey, 0);
			cleanupSecond();
		}
	});
});
