/**
 * The review router's two envelopes: the standalone handler keeps its own guard, while the
 * page-mounted routes trust the page's one envelope and answer the route itself.
 */

import { describe, expect, test } from "bun:test";
import type { LoopbackRequest } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import { request, reply } from "../../../../fixtures/review-route.ts";
import { createReviewStore } from "../../comment/store.ts";
import { DEFAULT_REVIEW_CONFIG } from "../../config/review.ts";
import { createReviewCurrent } from "./current.ts";
import { createReviewHandler, createReviewRoutes } from "./router.ts";

function deps() {
	const store = createReviewStore({ mint: () => "tok-1", now: () => 1 });
	const current = createReviewCurrent({
		store,
		exec: { exec: async () => ({ stdout: "", stderr: "", code: 1, killed: false, truncated: false }) },
		config: DEFAULT_REVIEW_CONFIG,
		cwd: () => "/tmp/repo",
	});
	return { store, current, base: "/code/review", pageBase: "/code" };
}

describe("the review router's envelope", () => {
	test("the standalone handler refuses a missing or foreign Host before any route", async () => {
		const handler = createReviewHandler(deps());
		const missing: LoopbackRequest = { method: "GET", url: "/rev", headers: {}, body: "" };
		const noHost = await reply(handler, missing);
		expect(noHost.status).toBe(403);
		expect(noHost.body).toContain("Unexpected Host header.");

		const foreign = await reply(handler, request("GET", "/rev", undefined, { host: "evil.example" }));
		expect(foreign.status).toBe(403);
		expect(foreign.body).toContain("Unexpected Host header.");

		const crossOrigin = await reply(
			handler,
			request("POST", "/api/comment", {}, { origin: "http://evil.example", "sec-fetch-site": "cross-site" }),
		);
		expect(crossOrigin.status).toBe(403);
		expect(crossOrigin.body).toContain("Cross-origin request refused.");
	});

	test("the page-mounted routes answer without re-running the Host guard", async () => {
		const routes = createReviewRoutes(deps());
		const bare: LoopbackRequest = { method: "GET", url: "/rev", headers: {}, body: "" };
		const answer = await reply(routes, bare);
		// `/rev` is the first route that reads the store: no page answers with NO_PAGE, not Host refusal.
		expect(answer.status).toBe(403);
		expect(answer.body).toContain("this session has no review page open");
		expect(answer.body).not.toContain("Unexpected Host header.");
	});
});
