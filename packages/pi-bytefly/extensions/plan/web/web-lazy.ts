/**
 * The plan review server, loaded when a review first asks for it.
 *
 * The browser review owns the served-page kit, the web kit, and the plan page; none of it
 * is needed to register `/plan` or the plan tools. `index.ts`, `commands.ts`, and
 * `tools/register.ts` therefore share this proxy over `lib/lazy`: the first review loads
 * `server.ts` once, and `closeAll` on shutdown only closes a review that was already
 * opened, so a session that never reviewed a plan imports none of the server.
 *
 * The synchronous reads (`openPaths`, `parkedFor`) answer from what is already loaded, which is the
 * truth: no review can be open before a load.
 *
 * `start` forwards the answer unchanged — a `refused` arm is the loaded module's reason, and a
 * load that throws is still a throw, so this proxy neither swallows nor renames either one. Every
 * member is a line of the spec (`lazySeam`), so a member the seam grows is a spec that cannot
 * compile until it says how it is answered.
 */

import { lazy, lazySeam } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import type { PlanFiles, PlanLedger, PlanReviewStore } from "../plans.ts";
import type { PlanWebReview, PlanWebReviewDeps } from "./server.ts";

/** The review module, as the proxy loads it. */
export type PlanWebModule = typeof import("./server.ts");

/** How the proxy reaches the review module; production uses the dynamic import. */
export type PlanWebLoader = () => Promise<PlanWebModule>;

/**
 * The deps a caller that injects its own review leaves out.
 *
 * A review needs a place on the session's server, so a caller with no wiring says so
 * rather than binding a socket of its own: the start is refused with a sentence.
 */
export const NO_SERVER_DEPS: PlanWebReviewDeps = {
	mount: async () => ({ kind: "refused", reason: "this review has no server wired" }),
	session: () => "",
};

/**
 * The review's narrow store view, read lazily so registration never dereferences a runtime surface
 * a caller's stub does not carry.
 */
export function reviewStoreOf(
	plans: Pick<PlanFiles, "read">,
	ledger: Pick<PlanLedger, "saveFeedback">,
): PlanReviewStore {
	return {
		get read() {
			return plans.read;
		},
		get saveFeedback() {
			return ledger.saveFeedback;
		},
	};
}

export function createLazyPlanWebReview(
	store: PlanReviewStore,
	deps: PlanWebReviewDeps,
	load: PlanWebLoader = () => import("./server.ts"),
): PlanWebReview {
	const review = lazy(async () => (await load()).createPlanWebReview(store, deps));
	return lazySeam(review, {
		start: (r) => async (cwd, plan, options) => (await r.get()).start(cwd, plan, options),
		openPaths: (r) => () => r.peek()?.openPaths() ?? new Set(),
		// The fact the ask routes on, and the reason this spec exists: a parked page is a reader
		// waiting for the revision, so answering "none" sends `present` to the terminal screen behind
		// their back. Peek, because an ask before any review must not import the server to learn that
		// no page is open.
		parkedFor: (r) => (path) => r.peek()?.parkedFor(path) === true,
		// A closed page is a decided review: a plan's pages end with the decision, so this one
		// reaches the loaded review the same way the shutdown does — never a load of its own.
		closeFor: (r) => async (path) => {
			await r.peek()?.closeFor(path);
		},
		// Shutdown must not start a load: a review that never opened has nothing to close.
		closeAll: (r) => async () => {
			await r.peek()?.closeAll();
		},
	});
}
