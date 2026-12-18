/**
 * The browser e2e package's Playwright Test configuration and its shared geometry/timeout source.
 *
 * Playwright Test drives every `.e2e.ts` spec under `tests/` on its own pinned Chromium; the
 * constants below are what the fixtures and specs read for the viewport and budgets.
 */

import { defineConfig } from "@playwright/test";

/** The window every page case opens at: wide enough for the five lanes and the dialog. */
export const VIEWPORT = { width: 1280, height: 900 } as const;

/** One case's budget, handed to Playwright Test. */
export const CASE_TIMEOUT_MS = 30_000;

/** How long one web-first assertion retries before it reds. */
export const EXPECT_TIMEOUT_MS = 5_000;

export default defineConfig({
	testDir: "./tests",
	testMatch: "**/*.e2e.ts",
	timeout: CASE_TIMEOUT_MS,
	expect: { timeout: EXPECT_TIMEOUT_MS },
	forbidOnly: true,
	fullyParallel: true,
	retries: process.env.CI ? 1 : 0,
	use: {
		viewport: VIEWPORT,
		reducedMotion: "reduce",
		trace: "on-first-retry",
		screenshot: "only-on-failure",
	},
	projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
