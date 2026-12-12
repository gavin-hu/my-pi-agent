/**
 * The review's owner routes: what only the plan's author may do from the page.
 *
 * Each is a row in `web-router.ts`'s table and holds only what happens once the guards have
 * passed. The guards are the dispatcher's, so a route here declares its access, whether it
 * reads a body, and the sentence another role reads — and never composes a check of its own.
 *
 * Three routes: cancel carries no body at all, and save and approve settle the notes — the two
 * ways a review returns to Pi.
 */

import { jsonError, jsonResponse, type ServeResponse } from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import type { RouteRequest, ReviewRoute } from "./web-router.ts";

export const OWNER_ROUTES: readonly ReviewRoute[] = [
	{
		path: "/api/cancel",
		phrase: "cancel",
		access: "owner",
		refusal: "Only the plan owner can close this review.",
		body: "none",
		run: cancelReview,
	},
	{
		path: "/api/draft",
		phrase: "store a draft",
		access: "owner",
		refusal: "Only the plan owner writes notes here.",
		body: "json",
		run: storeDraft,
	},
	{
		path: "/api/feedback",
		phrase: "save feedback",
		access: "owner",
		refusal: "Only the plan owner saves this review.",
		body: "json",
		run: saveFeedback,
	},
	{
		path: "/api/approve",
		phrase: "approve",
		access: "owner",
		refusal: "Only the plan owner approves this review.",
		body: "json",
		run: approvePlan,
	},
];

/** Ending the review is the owner's decision. */
async function cancelReview({ ctx }: RouteRequest): Promise<ServeResponse> {
	ctx.onAnswer("exit", []);
	return jsonResponse(200, { ok: true });
}

/**
 * A draft is written when the reader makes it and settles nothing: the round is still theirs, and the
 * only thing that ends one is a save, an approve or a cancel.
 */
async function storeDraft({ draft }: RouteRequest): Promise<ServeResponse> {
	const stored = await draft();
	if ("response" in stored) return stored.response;
	return jsonResponse(200, { ok: true, rev: stored.rev });
}

/**
 * Returning to the model is the owner's decision; a viewer has no write route at all, so this is
 * the only page route that settles the notes besides approve.
 */
async function saveFeedback({ ctx, settle }: RouteRequest): Promise<ServeResponse> {
	const settled = await settle();
	if ("response" in settled) return settled.response;
	ctx.onAnswer("saved", settled.notes);
	return jsonResponse(200, { ok: true, rev: settled.result.rev });
}

/**
 * Only the owner's own page approves, and only the `present` flow owns the side effects: a
 * review opened any other way refuses the browser whatever the caller posts.
 */
async function approvePlan({ ctx, settle }: RouteRequest): Promise<ServeResponse> {
	if (!ctx.canApprove) return jsonError(403, "This review cannot be approved from the browser.");
	const settled = await settle();
	if ("response" in settled) return settled.response;
	ctx.onAnswer("approved", settled.notes);
	return jsonResponse(200, { ok: true });
}
