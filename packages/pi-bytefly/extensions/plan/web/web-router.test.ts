/**
 * The browser review's request surface: the router that serves the page, the client, and the
 * feedback routes behind its token, Host, and origin guards.
 */

import { describe, expect, test } from "bun:test";
import { THEME_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/theme.ts";
import { get, HOST, post, router } from "../../../../../test/helpers/fixtures/plan-web.ts";
import { postedNote } from "../../../../../test/helpers/fixtures/plan-web.ts";
import { REVIEW_CLIENT_JS, REVIEW_MODULE_FILES } from "./web-client.ts";
import { handleReviewRequest } from "./web-router.ts";
describe("review router", () => {
	test("serves the review page with the page policy and no framing", async () => {
		const response = await get("/?token=tok");

		expect(response.status).toBe(200);
		expect(response.body).toContain('id="review-data"');
		expect(response.headers["Content-Security-Policy"]).toContain("default-src 'none'");
		expect(response.headers["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
		expect(response.headers["X-Frame-Options"]).toBe("DENY");
	});

	test("rejects the page without the session token", async () => {
		expect((await get("/")).status).toBe(403);
		expect((await get("/?token=nope")).status).toBe(403);
	});

	test("serves the first-party client and the shared theme without a token", async () => {
		const client = await get("/client.js");
		expect(client.status).toBe(200);
		expect(client.body).toBe(REVIEW_CLIENT_JS);
		expect(client.headers["Content-Type"]).toContain("text/javascript");

		const theme = await get("/theme.js");
		expect(theme.status).toBe(200);
		expect(theme.body).toBe(THEME_JS);
		expect(theme.headers["Content-Type"]).toContain("text/javascript");
	});

	test("serves the kit the page imports, at the paths it names, without a token", async () => {
		// A module that 403s leaves the page inert; the block itself is pinned in `web-client.test.ts`.
		for (const path of Object.keys(REVIEW_MODULE_FILES))
			expect(await get(path).then((kit) => [kit.status, kit.body]), path).toEqual([200, REVIEW_MODULE_FILES[path]]);
	});

	test("opens the event stream only with the token", async () => {
		const stream = await get("/events?token=tok");
		expect(stream.status).toBe(200);
		expect(stream.stream).toBe(true);
		expect(stream.headers["Content-Type"]).toContain("text/event-stream");
		expect((await get("/events")).status).toBe(403);
	});

	test("answers a favicon without a content type and an unknown route with 404", async () => {
		// No stub: the head links the mark itself, so the browser never asks for the file.
		// A page's own request gets the same 404 as every other path the review does not serve.
		expect((await get("/favicon.ico?token=tok")).status).toBe(404);
		expect((await get("/nope?token=tok")).status).toBe(404);
	});

	test("answers a malformed request target with 400", async () => {
		const response = await get("http://[");
		expect(response.status).toBe(400);
		expect(response.body).toContain("Malformed request URL.");
	});

	test("serves only GET, HEAD, and POST", async () => {
		const response = await handleReviewRequest(router().ctx, "PUT", "/?token=tok", HOST);
		expect(response.status).toBe(405);
		expect(response.headers.Allow).toBe("GET, HEAD, POST");
	});

	test("rejects a missing, foreign, or non-string Host header", async () => {
		for (const headers of [{}, { host: "evil.example" }, { host: ["127.0.0.1"] }]) {
			expect((await handleReviewRequest(router().ctx, "GET", "/?token=tok", headers)).status).toBe(403);
		}
	});

	test("saves valid notes and signals the save", async () => {
		let resolved = 0;
		const { ctx, saved } = router({ onAnswer: () => (resolved += 1) });
		const note = postedNote("steps", "note");
		const response = await post(ctx, "/api/feedback?token=tok", JSON.stringify({ notes: [note] }));

		expect(response.status).toBe(200);
		expect(saved).toEqual([[note]]);
		expect(resolved).toBe(1);
	});

	test("settles a refine with the direction typed and the notes beside it", async () => {
		// A refine is a door, not a note: the typed direction travels beside the answers, and the notes
		// the reader wrote on the way are still written first, so a direction never costs them.
		const answers: unknown[][] = [];
		const { ctx, saved } = router({
			onAnswer: (answer, notes, refinement) => answers.push([answer, notes, refinement]),
		});
		const note = postedNote("steps", "note");
		const response = await post(
			ctx,
			"/api/refine?token=tok",
			JSON.stringify({ notes: [note], refinement: " tighten it " }),
		);

		expect(response.status).toBe(200);
		expect(saved).toEqual([[note]]);
		expect(answers).toEqual([["refined", [note], "tighten it"]]);
	});

	test("refuses a refine with no direction, before anything is written", async () => {
		for (const body of [{ notes: [] }, { notes: [], refinement: "   " }, { notes: [], refinement: 7 }]) {
			const answers: unknown[][] = [];
			const { ctx, saved } = router({ onAnswer: (answer) => answers.push([answer]) });
			const response = await post(ctx, "/api/refine?token=tok", JSON.stringify(body));

			expect(response.status, JSON.stringify(body)).toBe(400);
			expect(response.body).toContain("direction to take");
			expect(saved).toEqual([]);
			expect(answers).toEqual([]);
		}
	});

	test("answers a refine from a viewer's token with the route's own refusal", async () => {
		const response = await handleReviewRequest(
			{ ...router().ctx, caller: () => ({ role: "viewer" }) },
			"POST",
			"/api/refine?token=tok",
			{ host: "127.0.0.1", "content-type": "application/json" },
			JSON.stringify({ notes: [], refinement: "tighten it" }),
		);
		expect(response.status).toBe(403);
		expect(response.body).toContain("Only the plan owner refines this review.");
	});

	test("rejects a bad token before touching the plan", async () => {
		const { ctx, saved } = router();
		const response = await post(ctx, "/api/feedback?token=nope", JSON.stringify({ notes: [] }));

		expect(response.status).toBe(403);
		expect(saved).toEqual([]);
	});

	test("rejects a malformed feedback body", async () => {
		const { ctx } = router();
		expect((await post(ctx, "/api/feedback?token=tok", "not json")).status).toBe(400);
		expect((await post(ctx, "/api/feedback?token=tok", JSON.stringify({ notes: 1 }))).status).toBe(400);
		expect((await handleReviewRequest(ctx, "GET", "/api/feedback?token=tok", HOST)).status).toBe(405);
	});

	test("refuses a body a form could send, on every route that reads one", async () => {
		const { ctx, saved, approved, cancelled } = router();
		const routes = ["/api/feedback", "/api/approve"];
		for (const route of routes) {
			for (const contentType of ["text/plain", "application/x-www-form-urlencoded", undefined]) {
				const headers = contentType === undefined ? HOST : { ...HOST, "content-type": contentType };
				const response = await handleReviewRequest(ctx, "POST", `${route}?token=tok`, headers, "notes=[]");
				expect(response.status, `${route} ${String(contentType)}`).toBe(415);
				expect(response.body).toContain("The request body must be JSON.");
			}
		}
		expect(saved).toEqual([]);
		expect(approved).toEqual([]);
		expect(cancelled).toEqual([]);
	});

	test("reports a save conflict from the store", async () => {
		const { ctx, setSave } = router();
		setSave({ ok: false, status: 409, message: "The plan changed." });
		const response = await post(ctx, "/api/feedback?token=tok", JSON.stringify({ notes: [] }));

		expect(response.status).toBe(409);
		expect(response.body).toContain("The plan changed.");
	});

	test("cancels on request and refuses a non-POST cancel", async () => {
		const { ctx, cancelled } = router();
		expect((await post(ctx, "/api/cancel?token=tok")).status).toBe(200);
		expect(cancelled).toHaveLength(1);
		expect((await handleReviewRequest(ctx, "GET", "/api/cancel?token=tok", HOST)).status).toBe(405);
	});

	test("saves the notes and signals an approve", async () => {
		const { ctx, saved, approved } = router();
		const note = postedNote("steps", "note");
		const response = await post(ctx, "/api/approve?token=tok", JSON.stringify({ notes: [note] }));

		expect(response.status).toBe(200);
		expect(saved).toEqual([[note]]);
		expect(approved).toEqual([[note]]);
	});

	test("refuses approve when the review is comment-only", async () => {
		const { ctx, approved } = router({ canApprove: () => false });
		const response = await post(ctx, "/api/approve?token=tok");

		expect(response.status).toBe(403);
		expect(approved).toEqual([]);
	});

	test("rejects a non-POST approve and reports its conflict", async () => {
		const { ctx, approved, setSave } = router();
		expect((await handleReviewRequest(ctx, "GET", "/api/approve?token=tok", HOST)).status).toBe(405);

		setSave({ ok: false, status: 409, message: "The plan changed." });
		const response = await post(ctx, "/api/approve?token=tok", JSON.stringify({ notes: [] }));
		expect(response.status).toBe(409);
		expect(approved).toEqual([]);
	});

	test("the owner saves the review", async () => {
		const { ctx, saved, ownerSaves } = router();
		const note = postedNote("steps", "m");

		expect((await post(ctx, "/api/feedback?token=tok", JSON.stringify({ notes: [note] }))).status).toBe(200);
		expect(saved).toEqual([[note]]);
		expect(ownerSaves).toHaveLength(1);
	});

	test("refuses a Host header the server was not bound on", async () => {
		const { ctx } = router();
		const response = await handleReviewRequest(ctx, "GET", "/?token=tok", { host: "evil.example" });
		expect(response.status).toBe(403);
		expect(response.body).toContain("Unexpected Host header");
	});

	test("refuses a cross-origin POST and accepts the page's own", async () => {
		const { ctx, saved } = router();
		const crossSite = await handleReviewRequest(ctx, "POST", "/api/feedback?token=tok", {
			...HOST,
			origin: "https://evil.example",
		});
		expect(crossSite.status).toBe(403);
		expect(saved).toEqual([]);

		const crossSiteFetch = await handleReviewRequest(ctx, "POST", "/api/feedback?token=tok", {
			...HOST,
			"sec-fetch-site": "cross-site",
		});
		expect(crossSiteFetch.status).toBe(403);

		const own = await handleReviewRequest(
			ctx,
			"POST",
			"/api/feedback?token=tok",
			{
				...HOST,
				origin: "http://127.0.0.1:1234",
				"sec-fetch-site": "same-origin",
				"content-type": "application/json",
			},
			JSON.stringify({ notes: [], rev: "0123456789ab" }),
		);
		expect(own.status).toBe(200);
	});

	test("stores a draft without settling the round", async () => {
		const { ctx, drafted, saved, ownerSaves, cancelled } = router();
		const note = postedNote("steps", "half written");

		const response = await post(ctx, "/api/draft?token=tok", JSON.stringify({ note }));

		expect(response.status).toBe(200);
		expect(drafted).toEqual([{ ...note, at: expect.any(String) }]);
		// Nothing that ends a round fired: a draft is written while the review is still the reader's.
		expect({ saved, ownerSaves, cancelled }).toEqual({ saved: [], ownerSaves: [], cancelled: [] });
	});

	test("a draft is the owner's, and a viewer is refused it", async () => {
		const response = await handleReviewRequest(
			router().ctx,
			"POST",
			"/api/draft?token=nope",
			{ ...HOST, "content-type": "application/json" },
			JSON.stringify({ note: postedNote("steps", "half written") }),
		);

		expect(response.status).toBe(403);
	});

	test("refuses a draft the record cannot hold, and a plan that moved under it", async () => {
		const { ctx, setSave } = router();
		const malformed = await post(
			ctx,
			"/api/draft?token=tok",
			JSON.stringify({ note: { at: "2026-12-09T10:00:00.000Z" } }),
		);
		expect(malformed.status).toBe(400);

		setSave({ ok: false, status: 409, message: "The plan changed while you were reading it." });
		const moved = await post(
			ctx,
			"/api/draft?token=tok",
			JSON.stringify({ note: postedNote("steps", "half written") }),
		);
		expect(moved.status).toBe(409);
		expect(moved.body).toContain("The plan changed");
	});
});
