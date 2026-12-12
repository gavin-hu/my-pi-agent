/**
 * The lazy plan review: the command and tool paths load `web.ts` once, the
 * synchronous reads answer before a load, and shutdown closes only an opened review.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { PATH, pagePost, postedNote, reviewSuite } from "../../../../../test/helpers/fixtures/plan-web.ts";
import type { PlanStore, StoredPlan } from "../plans.ts";
import { createPlanWebReview, type PlanWebReview } from "../web.ts";
import { createLazyPlanWebReview, type PlanWebModule } from "./web-lazy.ts";

function fakeReview(calls: string[]): PlanWebReview {
	return {
		start: async () => {
			calls.push("start");
			return {
				kind: "open",
				session: {
					url: "http://127.0.0.1:1/?token=t",
					port: 1,
					path: PATH,
					done: Promise.resolve({ status: "cancelled" as const }),
					parked: false,
					close: async () => {},
				},
			};
		},
		current: () => undefined,
		parkedFor: (path) => path === PATH,
		closeFor: async () => {},
		closeAll: async () => {
			calls.push("closeAll");
		},
	};
}

function moduleOf(review: PlanWebReview): PlanWebModule {
	return { createPlanWebReview: () => review } as unknown as PlanWebModule;
}

/**
 * The production module with only its dynamic import replaced.
 *
 * A suite that stubbed the factory as well would prove the proxy forwards to a double, which is
 * exactly the gap this file exists to close: the seam between them is where the fact went missing.
 */
const PRODUCTION = { createPlanWebReview } as unknown as PlanWebModule;

const store = {} as PlanStore;
const plan = {} as StoredPlan;
const deps = { mount: async () => ({ kind: "refused" as const, reason: "no server" }), session: () => "" };

/** Every proxy a case opened, so the socket behind it closes whatever the case did. */
const opened: PlanWebReview[] = [];

afterEach(async () => {
	for (const proxy of opened) await proxy.closeAll();
	opened.length = 0;
});

const { parts } = reviewSuite();

describe("the lazy plan review", () => {
	test("loads nothing until a review asks", async () => {
		const calls: string[] = [];
		let loads = 0;
		const review = createLazyPlanWebReview(store, deps, async () => {
			loads += 1;
			return moduleOf(fakeReview(calls));
		});
		expect(review.current()).toBeUndefined();
		await review.closeAll();
		expect(loads).toBe(0);
		await review.start("/repo", plan);
		expect(loads).toBe(1);
		await review.closeAll();
		expect(loads).toBe(1);
		expect(calls).toEqual(["start", "closeAll"]);
	});

	test("answers the parked-page fact through the review behind it", async () => {
		// The bug this pins: the proxy forwarded four of the seam's five members, and the one it
		// dropped is the fact `present` routes on — so every ask after a browser save drew the
		// terminal screen while the tab it was meant for sat on "Pi is revising". The whole page
		// here is the shipped one: store, mount, routes and all, with only the import replaced.
		const made = parts("# Plan\n\n## Steps\n- [ ] one\n");
		const proxy = createLazyPlanWebReview(made.store, made.deps, async () => PRODUCTION);
		opened.push(proxy);
		// Before a load the answer is the truth rather than a guess: no review can be open yet.
		expect(proxy.parkedFor(PATH)).toBe(false);

		const started = await proxy.start("/repo", made.plan, { canApprove: true });
		if (started.kind !== "open") throw new Error(started.reason);
		const { session } = started;
		// A page that is open and asking is not a page waiting for a revision.
		expect(proxy.parkedFor(PATH)).toBe(false);

		await pagePost(session, "/api/feedback", { notes: [postedNote("steps", "say how")] });
		expect((await session.done).status).toBe("saved");
		// The save parks it: this is the fact the ask routes on, and it is this plan's alone.
		expect(proxy.parkedFor(PATH)).toBe(true);
		expect(proxy.parkedFor("/plans/another.md")).toBe(false);
	});
});
