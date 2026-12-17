/**
 * The browser e2e package's shared options, on Playwright's `defineConfig` shape.
 *
 * The runner is Bun test (the repository's budget, preload and lock model), so `testMatch`, the
 * viewport and the timeouts below are the one source the preload and fixtures read; Playwright
 * supplies the locators, the auto-retrying `expect` and the Chromium launcher.
 */

import { defineConfig } from "@playwright/test";

/** The window every page case opens at: wide enough for the five lanes and the dialog. */
export const VIEWPORT = { width: 1280, height: 900 } as const;

/** One case's budget, handed to Bun test by the verify:e2e runner. */
export const CASE_TIMEOUT_MS = 30_000;

/** Hook budget: setup and teardown spend most of their time on a browser boot and a temp store. */
export const HOOK_TIMEOUT_MS = 30_000;

/** How long one web-first assertion retries before it reds. */
export const EXPECT_TIMEOUT_MS = 5_000;

export default defineConfig({
	testDir: "./tests",
	testMatch: "**/*.e2e.ts",
	timeout: CASE_TIMEOUT_MS,
	expect: { timeout: EXPECT_TIMEOUT_MS },
	forbidOnly: true,
	fullyParallel: false,
	use: {
		viewport: VIEWPORT,
		reducedMotion: "reduce",
		trace: "retain-on-failure",
		screenshot: "only-on-failure",
	},
	projects: [{ name: "chromium", use: { browserName: "chromium" } }],
});
