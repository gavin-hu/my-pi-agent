/**
 * Publishing a revision into the page a reader is already in.
 *
 * A save parks the page: it stays open, on its stream, and the model is told it has comments to
 * work from. The next `present` for that file is the revision it was waiting for, so the ask goes
 * to the parked tab — same URL, same token, one `plan` frame — instead of opening the terminal
 * screen a reader would have to leave to get back. What this suite pins is the decision and its
 * report: the screen is not drawn, the round is still awaited (an approval on the page is not
 * dropped on the floor), and the verdict says which revision went where.
 */

import { describe, expect, test } from "bun:test";
import type { PlanReviewSession, PlanWebReview } from "./web.ts";
import { type BrowserReviewOptions, reviewPlan, runBrowserReview } from "./review.ts";

/** A plan as the store hands it back. */
const PLAN = {
	path: "/plans/2026-12-10-1500-demo.md",
	relativePath: "~/.pi/agent/plans/demo.md",
	content: "# Plan\n",
	bytes: 8,
};

/** A session that answers the round it was asked with, once. */
function session(answer: "approved" | "cancelled"): PlanReviewSession {
	return {
		url: "http://127.0.0.1:7/plan/abcd/tok",
		port: 7,
		path: PLAN.path,
		done: Promise.resolve(
			answer === "approved" ? { status: "approved" as const, plan: PLAN, notes: [] } : { status: "cancelled" as const },
		),
		close: async () => {},
	};
}

/** A review server that answers `start` with the arm this case is about. */
function web(start: PlanWebReview["start"], parked = true): PlanWebReview {
	return {
		start,
		current: () => undefined,
		parkedFor: (path: string) => parked && path === PLAN.path,
		closeFor: async () => {},
		closeAll: async () => {},
	};
}

describe("publishing into the open page", () => {
	test("a parked page is asked itself, and the verdict names the revision it published", async () => {
		const notified: string[] = [];
		const web_ = web(async () => ({ kind: "open", session: session("approved"), revived: { rev: "rev-2" } }));
		const decision = await reviewPlan({
			ctx: {
				cwd: "/repo",
				mode: "tui",
				hasUI: true,
				ui: { notify: (text: string) => notified.push(text) },
			} as never,
			web: web_,
			plans: { read: async () => PLAN } as never,
			baselines: { reviewed: () => undefined, markReviewed: () => {} } as never,
			plan: PLAN as never,
		});
		expect(decision.action).toBe("approve");
		if (decision.action !== "approve") return;
		expect(decision.published).toEqual({ rev: "rev-2", url: "http://127.0.0.1:7/plan/abcd/tok" });
		// One line, and it names the page the reader stayed on rather than an URL to open.
		expect(notified).toEqual(["Plan review: rev rev-2 published to http://127.0.0.1:7/plan/abcd/tok"]);
	});

	test("the round is still awaited, so an approval on the page is the answer", async () => {
		// A publish that returned on arrival would leave the person's Approve resolving a promise
		// nobody reads: the decision has to come from the same round the page is answering.
		const options: BrowserReviewOptions = { canApprove: true };
		const run = await runBrowserReview(
			web(async () => ({ kind: "open", session: session("approved"), revived: { rev: "rev-2" } })),
			"/repo",
			PLAN as never,
			options,
		);
		expect(run.kind).toBe("reviewed");
		if (run.kind !== "reviewed") return;
		expect(run.result.status).toBe("approved");
		expect(run.published).toEqual({ rev: "rev-2", url: "http://127.0.0.1:7/plan/abcd/tok" });
	});

	test("a page that was opened, not revived, publishes nothing", async () => {
		const opened: boolean[] = [];
		const run = await runBrowserReview(
			web(async () => ({ kind: "open", session: session("cancelled") })),
			"/repo",
			PLAN as never,
			{ canApprove: false, onOpened: (_session, published) => opened.push(published !== undefined) },
		);
		expect(run.kind).toBe("reviewed");
		if (run.kind !== "reviewed") return;
		expect(run.published).toBeUndefined();
		expect(opened).toEqual([false]);
	});
});
