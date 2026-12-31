/**
 * The bounds a launcher hands a daemon, and the fallback it keeps when the envelope is not usable.
 *
 * The daemon runs outside the session that read the `job` section, so this is the one place the
 * section and the daemon's own defaults meet; the last case is the ratchet that keeps them equal.
 */

import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG } from "../config.ts";
import { LIMITS_ENV } from "../protocol.ts";
import { DAEMON_LIMITS, limitsFromEnv } from "./server.ts";

describe("the launcher's limits", () => {
	test("keeps every fallback for an absent or unreadable envelope", () => {
		expect(limitsFromEnv({})).toEqual(DAEMON_LIMITS);
		expect(limitsFromEnv({ [LIMITS_ENV]: "{not json" })).toEqual(DAEMON_LIMITS);
		expect(limitsFromEnv({ [LIMITS_ENV]: JSON.stringify(["not", "an", "object"]) })).toEqual(DAEMON_LIMITS);
	});

	test("reads each field on its own, falling back on the rest", () => {
		const limits = limitsFromEnv({
			[LIMITS_ENV]: JSON.stringify({ maxRunning: 3, daemonIdleMs: "soon", maxJobs: 1.5 }),
		});
		expect(limits.maxRunning).toBe(3);
		expect(limits.daemonIdleMs).toBe(DAEMON_LIMITS.daemonIdleMs);
		expect(limits.maxJobs).toBe(DAEMON_LIMITS.maxJobs);
	});

	test("rejects values outside the section's bounds and keeps the fallback", () => {
		const limits = limitsFromEnv({
			[LIMITS_ENV]: JSON.stringify({
				maxRunning: 0,
				maxJobs: 501,
				maxLogLines: 0,
				maxLogBytes: 2 ** 40,
				killGraceMs: -1,
				daemonIdleMs: 4_999,
			}),
		});
		expect(limits).toEqual(DAEMON_LIMITS);
	});

	test("carries the log-line bound and the two booleans the section sets", () => {
		const limits = limitsFromEnv({
			[LIMITS_ENV]: JSON.stringify({
				maxLogLines: 500,
				detachedByDefault: true,
				wakeOnFinish: true,
			}),
		});
		expect(limits.maxLogLines).toBe(500);
		expect(limits.detachedByDefault).toBe(true);
		expect(limits.wakeOnFinish).toBe(true);
	});

	test("the fallback matches the job section's defaults", () => {
		expect({
			maxRunning: DAEMON_LIMITS.maxRunning,
			maxJobs: DAEMON_LIMITS.maxJobs,
			maxLogLines: DAEMON_LIMITS.maxLogLines,
			maxLogBytes: DAEMON_LIMITS.maxLogBytes,
			killGraceMs: DAEMON_LIMITS.killGraceMs,
			daemonIdleMs: DAEMON_LIMITS.daemonIdleMs,
			detachedByDefault: DAEMON_LIMITS.detachedByDefault,
			wakeOnFinish: DAEMON_LIMITS.wakeOnFinish,
		}).toEqual({
			maxRunning: DEFAULT_CONFIG.maxRunning,
			maxJobs: DEFAULT_CONFIG.maxJobs,
			maxLogLines: DEFAULT_CONFIG.maxLogLines,
			maxLogBytes: DEFAULT_CONFIG.maxLogBytes,
			killGraceMs: DEFAULT_CONFIG.killGraceMs,
			daemonIdleMs: DEFAULT_CONFIG.daemonIdleMs,
			detachedByDefault: DEFAULT_CONFIG.detachedByDefault,
			wakeOnFinish: DEFAULT_CONFIG.wakeOnFinish,
		});
	});
});
