/**
 * The landing page's screenshot run: one Chromium, the `shots/` directory, no snapshots.
 *
 * The shots are committed assets rather than baselines — `bun run capture:site` rewrites
 * `site/assets/screens/` in place. Each case opens a surface at 1280×720 CSS and 1.5x
 * (1920×1080 pixels, displayed full-width on the page) and writes one WebP per palette.
 */

import { defineConfig } from "@playwright/test";

/** The viewport every shot opens at: the full desktop layout on the shipped web surfaces at 16:9. */
export const SHOT_VIEWPORT = { width: 1280, height: 720 } as const;

/** The device pixel ratio every shot captures at, so 1280 CSS wide exports 1920 pixels. */
export const SHOT_DPR = 1.5;

export default defineConfig({
	testDir: "./shots",
	testMatch: "**/*.shots.ts",
	timeout: 180_000,
	fullyParallel: false,
	workers: 1,
	retries: 0,
	forbidOnly: true,
	use: {
		browserName: "chromium",
		viewport: SHOT_VIEWPORT,
		deviceScaleFactor: SHOT_DPR,
		reducedMotion: "reduce",
	},
});
