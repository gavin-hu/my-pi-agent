/**
 * The review's route table, driven from the table itself.
 *
 * A route declares its access, whether it reads a body, and the sentence another role reads,
 * and the dispatcher checks all three in one place. So these cases iterate the table instead
 * of naming paths: an eighth route is covered the moment it is listed, which is what the
 * split buys — the alternative was the eighth hand-written `if` the chain used to invite,
 * with its author remembering the order of four guards.
 */

import { describe, expect, test } from "bun:test";
import { HOST, router } from "../../../../../test/helpers/fixtures/plan-web.ts";
import { handleReviewRequest, REVIEW_ROUTES } from "./web-router.ts";

/**
 * A body each route reads, by path: a route whose body is a list of notes, one whose body is a
 * single draft, and the refine whose body carries the direction beside its notes.
 */
const BODY_OF: Readonly<Record<string, string>> = {
	"/api/draft": JSON.stringify({ note: { at: "2026-12-09T10:00:00.000Z", section: "steps", text: "x" } }),
	"/api/refine": JSON.stringify({ notes: [], rev: "0123456789ab", refinement: "tighten it" }),
};

/** A POST the page's way: every body-taking route is sent JSON. */
const postFrom = (
	ctx: Parameters<typeof handleReviewRequest>[0],
	path: string,
	body: string = BODY_OF[path] ?? JSON.stringify({ annotations: [], rev: "0123456789ab" }),
) => handleReviewRequest(ctx, "POST", `${path}?token=tok`, { ...HOST, "content-type": "application/json" }, body);

describe("the route table", () => {
	test("names each path once", () => {
		const paths = REVIEW_ROUTES.map((route) => route.path);
		// A duplicate would shadow the second row, and the shadowed route would answer with the
		// first one's guard: the exact drift the table exists to stop.
		expect(new Set(paths).size).toBe(paths.length);
	});

	test("refuses a method it does not serve, and says which verb to use", async () => {
		for (const route of REVIEW_ROUTES) {
			const response = await handleReviewRequest(router().ctx, "GET", `${route.path}?token=tok`, HOST);
			expect(response.status, route.path).toBe(405);
			expect(response.body, route.path).toContain(`Use POST to ${route.phrase}.`);
		}
	});

	test("refuses a body a form could send, on every route that reads one", async () => {
		const readers = REVIEW_ROUTES.filter((route) => route.body === "json");
		expect(readers.length).toBeGreaterThan(0);
		for (const route of readers) {
			for (const contentType of ["text/plain", "application/x-www-form-urlencoded", undefined]) {
				const headers = contentType === undefined ? HOST : { ...HOST, "content-type": contentType };
				const response = await handleReviewRequest(
					router().ctx,
					"POST",
					`${route.path}?token=tok`,
					headers,
					"annotations=[]",
				);
				expect(response.status, `${route.path} ${String(contentType)}`).toBe(415);
				expect(response.body, route.path).toContain("The request body must be JSON.");
			}
		}
	});

	test("answers an owner on the page's own server", async () => {
		const { ctx, drafted } = router();
		for (const route of REVIEW_ROUTES) {
			const response = await postFrom(ctx, route.path);
			expect(response.status, route.path).toBe(200);
		}
		// The draft route is the one that writes without settling: it stored its note and fired no
		// callback that would end the round.
		expect(drafted.map((note) => note.text)).toEqual(["x"]);
	});

	test("answers 404 for a path the table does not name", async () => {
		const response = await postFrom(router().ctx, "/api/nonexistent");
		expect(response.status).toBe(404);
	});
});
