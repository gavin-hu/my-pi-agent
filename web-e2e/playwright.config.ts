/**
 * The browser e2e package's Playwright Test configuration and its shared geometry/timeout source.
 *
 * Playwright Test drives three projects over the same pinned Chromium:
 * - `smoke` — the `.e2e.ts` specs whose title carries the `@smoke` tag, one critical end-to-end
 *   case per user journey, with no retries;
 * - `journey` — every other `.e2e.ts` spec, grouped by user journey under `tests/journeys/`;
 * - `visual` — the `.visual.ts` snapshot specs over the fixed matrix in `fixtures/visual.ts`.
 *
 * A case is marked for smoke by putting `@smoke` in its title (`test("… @smoke", …)`); the grep
 * below matches that tag. Screenshot baselines live in one platform-neutral set under
 * `tests/visual/__screenshots__`, generated and compared in the pinned Playwright container named
 * by the `e2e:visual` script in the root `package.json` (see `CONTRIBUTING.md`).
 */

import { defineConfig } from "@playwright/test";

/** The window every page case opens at: wide enough for the five lanes and the dialog. */
export const VIEWPORT = { width: 1280, height: 900 } as const;

/** One case's budget, handed to Playwright Test. */
export const CASE_TIMEOUT_MS = 30_000;

/** How long one web-first assertion retries before it reds. */
export const EXPECT_TIMEOUT_MS = 5_000;

/** The tag that opts one critical case of a journey into the smoke project. */
export const SMOKE_TAG = "@smoke";

export default defineConfig({
	testDir: "./tests",
	timeout: CASE_TIMEOUT_MS,
	expect: {
		timeout: EXPECT_TIMEOUT_MS,
		toHaveScreenshot: {
			animations: "disabled",
			caret: "hide",
			scale: "css",
			maxDiffPixels: 0,
		},
	},
	snapshotPathTemplate: "{testDir}/visual/__screenshots__/{testFileName}/{arg}{ext}",
	forbidOnly: true,
	fullyParallel: true,
	retries: process.env.CI ? 1 : 0,
	use: {
		viewport: VIEWPORT,
		reducedMotion: "reduce",
		trace: "on-first-retry",
		screenshot: "only-on-failure",
	},
	projects: [
		{
			name: "smoke",
			testMatch: "**/*.e2e.ts",
			grep: /@smoke/,
			retries: 0,
			use: { browserName: "chromium" },
		},
		{
			name: "journey",
			testMatch: "**/*.e2e.ts",
			grepInvert: /@smoke/,
			use: { browserName: "chromium" },
		},
		{
			name: "visual",
			testMatch: "**/*.visual.ts",
			use: { browserName: "chromium" },
		},
	],
});
