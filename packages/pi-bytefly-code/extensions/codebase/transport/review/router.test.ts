/**
 * The review router's two envelopes: the standalone handler keeps its own guard, while the
 * page-mounted routes trust the page's one envelope and answer the route itself.
 */

import { describe, expect, test } from "bun:test";
import type { LoopbackRequest } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import { wireSide } from "../../diff/scope.ts";
import { openedPage, request, reply, reviewRoute } from "../../../../fixtures/review-route.ts";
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

describe("the review page's whole-file rename side", () => {
	test("reads the source path on the comparison's from side and the new path on its to side", async () => {
		const asked: Array<{ rel: string; side: string }> = [];
		const stage = reviewRoute({
			files: [
				{
					rel: "after.ts",
					oldRel: "before.ts",
					status: "R",
					add: 1,
					del: 1,
					binary: false,
					truncated: false,
					lines: [
						{ kind: "hunk", text: "@@ -1 +1 @@" },
						{ kind: "del", text: "old", oldNo: 1 },
						{ kind: "add", text: "new", newNo: 1 },
					],
				},
			],
			text: async (rel, side) => {
				asked.push({ rel, side: wireSide(side) });
				return {
					kind: "text",
					lines: [{ kind: "ctx", text: `body ${rel}`, oldNo: 1, newNo: 1 }],
					binary: false,
					truncated: false,
					totalLines: 1,
				};
			},
		});
		await openedPage(stage);
		const from = await reply(stage.handler, request("GET", "/new?scope=branch&file=after.ts&whole=1&side=main"));
		expect(from.status).toBe(200);
		expect(from.body).toContain("body before.ts");
		const to = await reply(stage.handler, request("GET", "/new?scope=branch&file=after.ts&whole=1&side=HEAD"));
		expect(to.status).toBe(200);
		expect(to.body).toContain("body after.ts");
		expect(asked).toEqual([
			{ rel: "before.ts", side: "main" },
			{ rel: "after.ts", side: "HEAD" },
		]);
	});
});

describe("the review page's stale id address", () => {
	test("renders a problem page rather than raw JSON when the review is no longer open", async () => {
		const stage = reviewRoute();
		await openedPage(stage);
		const stale = await reply(stage.handler, request("GET", "/deadbeef?token=tok-1"));
		expect(stale.status).toBe(403);
		expect(stale.headers["Content-Type"]).toContain("text/html");
		expect(stale.body).toContain("No review to show");
		expect(stale.body).toContain("that review is not open on this session");
		expect(stale.body).toContain("Back to the review");
	});
});
