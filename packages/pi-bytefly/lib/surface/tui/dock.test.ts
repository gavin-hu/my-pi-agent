/**
 * The dock's process-global chrome registry: re-registering replaces a surface's own rows, and a
 * stale unregister cannot remove the registration that replaced it.
 */

import { describe, expect, test } from "bun:test";
import { chromeBelow, registerChromeBelow } from "./dock.ts";

describe("registerChromeBelow", () => {
	test("replaces a surface's own rows and ignores a stale unregister", () => {
		const baseline = chromeBelow();
		const firstKey = "dock-test-first";
		const secondKey = "dock-test-second";
		const first = registerChromeBelow(firstKey, 2);
		const second = registerChromeBelow(secondKey, 1);
		try {
			expect(chromeBelow()).toBe(baseline + 3);
			const replacement = registerChromeBelow(firstKey, 4);
			try {
				expect(chromeBelow()).toBe(baseline + 5);
				first();
				expect(chromeBelow()).toBe(baseline + 5);
			} finally {
				replacement();
			}
			expect(chromeBelow()).toBe(baseline + 1);
			second();
			expect(chromeBelow()).toBe(baseline);
		} finally {
			registerChromeBelow(firstKey, 0)();
			registerChromeBelow(secondKey, 0)();
		}
	});
});
