/**
 * The terminal e2e package's preload: install the case budget and restore env vars after each file.
 */

import { afterAll, setDefaultTimeout } from "bun:test";
import { CASE_TIMEOUT_MS } from "./config.ts";

export const TRACKED_ENV = [
	"PI_BYTE_FLY_E2E",
	"PI_CHROME",
	"PI_CODING_AGENT_DIR",
	"PI_WORKTREE_ROOT",
	"PI_WORKTREE_MAIN",
] as const;

const baseline = new Map(TRACKED_ENV.map((key) => [key, process.env[key]]));

setDefaultTimeout(CASE_TIMEOUT_MS);

afterAll(() => {
	for (const key of TRACKED_ENV) {
		const value = baseline.get(key);
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
});
