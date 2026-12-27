import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG, daemonLimitsOf, normalizeConfig } from "./config.ts";

describe("job config", () => {
	test("normalize clamps each bound and keeps omitted fields at the base", () => {
		const normalized = normalizeConfig(
			{ maxRunning: 999, maxJobs: 0, maxLogLines: 9999, killGraceMs: -1, detachedByDefault: true },
			DEFAULT_CONFIG,
		);
		expect(normalized.maxRunning).toBe(32);
		expect(normalized.maxJobs).toBe(1);
		expect(normalized.maxLogLines).toBe(5000);
		expect(normalized.killGraceMs).toBe(0);
		expect(normalized.detachedByDefault).toBe(true);
		expect(normalized.wakeOnFinish).toBe(DEFAULT_CONFIG.wakeOnFinish);
	});

	test("the daemon envelope forwards every field the daemon policy reads", () => {
		const limits = daemonLimitsOf({
			...DEFAULT_CONFIG,
			maxLogLines: 250,
			detachedByDefault: true,
			wakeOnFinish: true,
		});
		expect(limits).toMatchObject({
			maxRunning: DEFAULT_CONFIG.maxRunning,
			maxJobs: DEFAULT_CONFIG.maxJobs,
			maxLogLines: 250,
			maxLogBytes: DEFAULT_CONFIG.maxLogBytes,
			killGraceMs: DEFAULT_CONFIG.killGraceMs,
			daemonIdleMs: DEFAULT_CONFIG.daemonIdleMs,
			detachedByDefault: true,
			wakeOnFinish: true,
		});
	});
});
