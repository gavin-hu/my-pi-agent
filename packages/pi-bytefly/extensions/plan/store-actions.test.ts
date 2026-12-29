/**
 * The plan store's browser-page protection: every open page path, not only the newest, is spared
 * by a delete or a sweep.
 *
 * A session can hold several pages at once — a review page and one or more read-only views — so
 * the store's protection reads the whole set of open paths and hands it to both sweep scopes.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { StoredPlan } from "./plans.ts";
import { deleteRefusal, sweepAnswer, type StoreDoor } from "./store-actions.ts";

const A = "/store/plans/a.md";
const B = "/store/plans/b.md";

function plan(path: string): StoredPlan {
	return { path, relativePath: path, content: "# Plan\n", bytes: 7 };
}

/** A door whose pages serve `open` and whose prune pass records the paths it was handed. */
function doorFor(
	open: readonly string[],
	captured: { machine?: ReadonlySet<string>; store?: ReadonlySet<string> } = {},
): StoreDoor {
	const report = {
		stores: 1,
		removed: 0,
		spared: 0,
		kept: 0,
		bytes: 0,
		heldBytes: 0,
		planBytes: 0,
		artefacts: [],
		orphanStores: 0,
		orphanBytes: 0,
	};
	return {
		pi: {} as ExtensionAPI,
		ctx: { cwd: "/repo" } as ExtensionContext,
		web: { openPaths: () => new Set(open) } as never,
		runtime: {
			plans: { dirFor: async () => "/store/plans" },
			deferred: {
				prune: {
					get: async () => ({
						pruneAll: async (
							_pi: unknown,
							_cwd: string,
							options: { reviews?: ReadonlySet<string> },
						) => {
							captured.machine = options.reviews;
							return report;
						},
						sweepOne: async (_dir: string, options: { reviews?: ReadonlySet<string> }) => {
							captured.store = options.reviews;
							return report;
						},
						pruneText: () => "report",
						sweepQuestion: () => "question",
					}),
				},
				planConfig: {
					get: async () => ({
						loadPlanConfig: () => ({ enabled: true, keep: 1, maxAgeDays: 1, enter: "manual" }),
					}),
				},
			},
		} as never,
	} as unknown as StoreDoor;
}

describe("the plan store's browser-page protection", () => {
	test("a delete refuses every path an open page serves, not only the newest", () => {
		const door = doorFor([A, B]);
		expect(deleteRefusal(door, plan(A), "a.md")).toContain("a.md stays");
		expect(deleteRefusal(door, plan(B), "b.md")).toContain("b.md stays");
		expect(deleteRefusal(door, plan("/store/plans/c.md"), "c.md")).toBeUndefined();
	});

	test("both sweep scopes spare every open path", async () => {
		const captured: { machine?: ReadonlySet<string>; store?: ReadonlySet<string> } = {};
		const door = doorFor([A, B], captured);
		await sweepAnswer(door, "store");
		await sweepAnswer(door, "machine");
		expect([...(captured.store ?? [])]).toEqual([A, B]);
		expect([...(captured.machine ?? [])]).toEqual([A, B]);
	});
});
