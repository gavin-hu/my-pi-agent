/**
 * The `/plans` rows: a closed plan states what its landing left unproven in the plan's own words.
 */

import { describe, expect, test } from "bun:test";
import type { PlanSummary } from "./plans.ts";
import { formatPlanIndex } from "./plan-index.ts";

function summary(overrides: Partial<PlanSummary> = {}): PlanSummary {
	return {
		path: "/plans/2026-01-01-add-cache.md",
		relativePath: "~/.pi/agent/repos/x/plans/2026-01-01-add-cache.md",
		title: "Add cache",
		modified: 1_700_000_000_000,
		bytes: 100,
		steps: { done: 1, total: 2 },
		state: "closed",
		...overrides,
	};
}

describe("/plans closed rows", () => {
	test("name the unproven checks in their own words", () => {
		const text = formatPlanIndex(
			[
				summary({
					close: {
						merge: "a1b2c3d4",
						unproven: 2,
						checks: 3,
						unprovenClaims: ["rate limiter returns 429", "copy reads well"],
					},
				}),
			],
			"/plans",
		);
		expect(text).toContain('2/3 unproven — "rate limiter returns 429" (+1 more)');
	});

	test("say every check proven when none are left", () => {
		const text = formatPlanIndex(
			[summary({ close: { merge: "a1b2c3d4", unproven: 0, checks: 2, unprovenClaims: [] } })],
			"/plans",
		);
		expect(text).toContain("every check proven");
	});
});
