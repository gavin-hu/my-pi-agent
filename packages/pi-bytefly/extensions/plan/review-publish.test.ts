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
import { INTERACTION_TURN_KEY } from "@gavin-hu/pi-bytefly/lib/host/interaction.ts";
import type { PlanReviewOptions, PlanReviewSession, PlanWebReview } from "./web/server.ts";
import { type BrowserReviewOptions, reviewPlan, runBrowserReview } from "./review.ts";
import type { ReviewSurface } from "./render/dialog.ts";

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
		openPaths: () => new Set([PLAN.path]),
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

	test("the browser review forwards the session's language", async () => {
		let seen: PlanReviewOptions | undefined;
		const web_ = web(async (_cwd, _plan, options) => {
			seen = options;
			return { kind: "open", session: session("cancelled") };
		}, false);
		const run = await runBrowserReview(web_, "/repo", PLAN as never, { canApprove: false, language: "zh" });
		expect(run.kind).toBe("reviewed");
		expect(seen?.language).toBe("zh");
		await reviewPlan({
			ctx: {
				cwd: "/repo",
				mode: "tui",
				hasUI: true,
				ui: {
					notify: () => {},
					[INTERACTION_TURN_KEY]: {
						isActive: () => true,
						language: () => "zh",
						request: async () => ({ kind: "cancelled" }),
					},
				},
			} as never,
			web: web(async (_cwd, _plan, options) => {
				seen = options;
				return { kind: "open", session: session("approved") };
			}, false),
			plans: { read: async () => PLAN } as never,
			baselines: { reviewed: () => undefined, markReviewed: () => {} } as never,
			plan: PLAN as never,
			surfaceFor: () => "browser",
		});
		expect(seen?.language).toBe("zh");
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

describe("the remembered review surface", () => {
	const web_ = {
		start: async () => ({ kind: "refused" as const, reason: "unused" }),
		openPaths: () => new Set<string>(),
		parkedFor: () => false,
		closeFor: async () => {},
		closeAll: async () => {},
	};

	test("a terminal refine sends plain multi-line text, with no fabricated note or timestamp", async () => {
		const remembered: Array<{ path: string; surface: ReviewSurface }> = [];
		const decision = await reviewPlan({
			ctx: {
				cwd: "/repo",
				mode: "tui",
				hasUI: true,
				ui: {
					select: async () => "Terminal",
					custom: async () => ({ action: "refine", refinement: "first line\nsecond line" }),
					notify: () => {},
				},
			} as never,
			web: web_ as never,
			plans: { read: async () => PLAN } as never,
			baselines: { reviewed: () => undefined, markReviewed: () => {} } as never,
			plan: PLAN as never,
			rememberSurface: (path, surface) => remembered.push({ path, surface }),
		});
		expect(decision.action).toBe("refine");
		if (decision.action !== "refine") return;
		expect(decision.refinement).toBe("first line\nsecond line");
		expect(decision.notes).toEqual([]);
		expect(decision.direction).toBe(true);
		expect(decision.refinement).not.toContain("[refine");
		expect(remembered).toEqual([{ path: PLAN.path, surface: "terminal" }]);
	});

	test("an empty saved round closes the parked page and lands on the terminal screen", async () => {
		let closed = false;
		let started = false;
		let asked = 0;
		const remembered: Array<{ path: string; surface: ReviewSurface }> = [];
		const saved = {
			url: "http://127.0.0.1:7/plan/abcd/tok",
			port: 7,
			path: PLAN.path,
			done: Promise.resolve({ status: "saved" as const, plan: PLAN, notes: [] }),
			parked: true,
			close: async () => {
				closed = true;
			},
		};
		const decision = await reviewPlan({
			ctx: {
				cwd: "/repo",
				mode: "tui",
				hasUI: true,
				ui: {
					select: async () => {
						asked += 1;
						return "Browser page";
					},
					custom: async () => ({ action: "keep" }),
					notify: () => {},
				},
			} as never,
			web: {
				start: async () => {
					started = true;
					return { kind: "open" as const, session: saved };
				},
				openPaths: () => new Set(started && !closed ? [PLAN.path] : []),
				parkedFor: (path: string) => started && !closed && path === PLAN.path,
				closeFor: async () => {
					closed = true;
				},
				closeAll: async () => {},
			} as never,
			plans: { read: async () => PLAN } as never,
			baselines: { reviewed: () => undefined, markReviewed: () => {} } as never,
			plan: PLAN as never,
			rememberSurface: (path, surface) => remembered.push({ path, surface }),
		});
		expect(decision.action).toBe("keep");
		expect(closed).toBe(true);
		expect(asked).toBe(1);
		expect(remembered.at(-1)).toEqual({ path: PLAN.path, surface: "terminal" });
	});

	test("reuses the remembered surface on the next present instead of asking again", async () => {
		let asked = 0;
		let shown = 0;
		const surfaces = new Map<string, ReviewSurface>();
		const options = {
			ctx: {
				cwd: "/repo",
				mode: "tui",
				hasUI: true,
				ui: {
					select: async () => {
						asked += 1;
						return "Terminal";
					},
					custom: async () => {
						shown += 1;
						return { action: "refine", refinement: `round ${shown}` };
					},
					notify: () => {},
				},
			} as never,
			web: web_ as never,
			plans: { read: async () => PLAN } as never,
			baselines: { reviewed: () => undefined, markReviewed: () => {} } as never,
			plan: PLAN as never,
			surfaceFor: (path: string) => surfaces.get(path),
			rememberSurface: (path: string, surface: ReviewSurface) => {
				surfaces.set(path, surface);
			},
		};
		await reviewPlan(options);
		await reviewPlan(options);
		expect(asked).toBe(1);
		expect(shown).toBe(2);
	});
});
