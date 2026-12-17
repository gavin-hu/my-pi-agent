/**
 * The browser e2e package's preload: install the case budget and restore env vars after each file.
 */

import { afterAll, setDefaultTimeout } from "bun:test";
import { CASE_TIMEOUT_MS } from "./playwright.config.ts";

export const TRACKED_ENV = ["PI_CHROME", "PI_BYTE_FLY_E2E"] as const;

const baseline = new Map(TRACKED_ENV.map((key) => [key, process.env[key]]));

setDefaultTimeout(CASE_TIMEOUT_MS);

afterAll(() => {
	for (const key of TRACKED_ENV) {
		const value = baseline.get(key);
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
});
