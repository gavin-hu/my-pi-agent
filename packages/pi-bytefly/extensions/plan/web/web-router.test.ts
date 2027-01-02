/**
 * The review router's request contract: the history reads, the owner doors and the refusals
 * that sit in front of them. A context double answers each member the router may call, so the
 * cases read the response and the order the router touched the session.
 */

import { describe, expect, test } from "bun:test";
import type { RevisionChain, RevisionText } from "./history/revisions.ts";
import type { ReviewPageData } from "./web-page.ts";
import { handleReviewRequest, REVISIONS_PATH, type ReviewContext, type SaveResult } from "./web-router.ts";

const HOST = "127.0.0.1:4310";
const JSON_HEADERS = { host: HOST, "content-type": "application/json" };

function context(overrides: Partial<ReviewContext> = {}): ReviewContext {
	return {
		caller: (token) => (token === "tok" ? { role: "owner" } : token === "view" ? { role: "viewer" } : undefined),
		canApprove: () => true,
		page: async () => ({}) as ReviewPageData,
		save: async (): Promise<SaveResult> => ({ ok: true, rev: "rev-2" }),
		draft: async (): Promise<SaveResult> => ({ ok: true, rev: "rev-2" }),
		discardDrafts: async (): Promise<SaveResult> => ({ ok: true, rev: "rev-1" }),
		onAnswer: () => {},
		revisions: async (): Promise<RevisionChain> => ({ revs: [] }),
		revision: async (): Promise<RevisionText | undefined> => undefined,
		...overrides,
	};
}

const bodyOf = (response: { body?: string | Buffer }): unknown => JSON.parse(String(response.body));

describe("the history reads", () => {
	test("a comparison names its revision with against alone", async () => {
		const asked: Array<string | undefined> = [];
		const ctx = context({
			page: async (_caller, _token, against) => {
				asked.push(against);
				return { title: "old plan" } as unknown as ReviewPageData;
			},
		});
		const response = await handleReviewRequest(ctx, "GET", `${REVISIONS_PATH}?token=tok&against=p-r001`, {
			host: HOST,
		});
		expect(response.status).toBe(200);
		expect(bodyOf(response)).toEqual({ id: "p-r001", page: { title: "old plan" } });
		expect(asked).toEqual(["p-r001"]);
	});

	test("answers the chain, one revision's text, and 404 for a missing one", async () => {
		const ctx = context({
			revisions: async () => ({
				revs: [{ id: "p-r001", at: "2026-12-13T00:00:00.000Z", bytes: 12 }],
			}),
			revision: async (id) => (id === "p-r001" ? { id, text: "# Plan\n\nold" } : undefined),
			page: async (_caller, _token, against) =>
				against === "p-r001" ? ({ title: "old" } as unknown as ReviewPageData) : undefined,
		});

		expect(bodyOf(await handleReviewRequest(ctx, "GET", `${REVISIONS_PATH}?token=tok`, { host: HOST }))).toEqual({
			revs: [{ id: "p-r001", at: "2026-12-13T00:00:00.000Z", bytes: 12 }],
		});
		expect(
			bodyOf(await handleReviewRequest(ctx, "GET", `${REVISIONS_PATH}?token=tok&id=p-r001`, { host: HOST })),
		).toEqual({ id: "p-r001", text: "# Plan\n\nold" });
		expect(
			(await handleReviewRequest(ctx, "GET", `${REVISIONS_PATH}?token=tok&id=p-r009`, { host: HOST })).status,
		).toBe(404);
		expect(
			(await handleReviewRequest(ctx, "GET", `${REVISIONS_PATH}?token=tok&against=p-r009`, { host: HOST })).status,
		).toBe(404);
	});

	test("is a read: refuses another method and a missing token, and a viewer may compare", async () => {
		const ctx = context({
			caller: (token) => (token === "view" ? { role: "viewer" } : undefined),
			page: async () => ({ title: "old" }) as unknown as ReviewPageData,
		});
		expect((await handleReviewRequest(ctx, "POST", `${REVISIONS_PATH}?token=view`, { host: HOST })).status).toBe(405);
		expect((await handleReviewRequest(ctx, "GET", `${REVISIONS_PATH}`, { host: HOST })).status).toBe(403);
		expect(
			(await handleReviewRequest(ctx, "GET", `${REVISIONS_PATH}?token=view&against=p-r001`, { host: HOST })).status,
		).toBe(200);
	});
});

describe("the owner doors", () => {
	test("a cancel discards the stored drafts before it answers exit", async () => {
		const order: string[] = [];
		const ctx = context({
			discardDrafts: async () => {
				order.push("discard");
				return { ok: true, rev: "rev-1" };
			},
			onAnswer: (answer) => order.push(answer),
		});
		const response = await handleReviewRequest(ctx, "POST", "/api/cancel?token=tok", { host: HOST });
		expect(response.status).toBe(200);
		expect(order).toEqual(["discard", "exit"]);
	});

	test("a cancel whose discard fails answers the refusal and stays in the review", async () => {
		const answers: string[] = [];
		const ctx = context({
			discardDrafts: async () => ({ ok: false, status: 409, message: "The plan changed on disk." }),
			onAnswer: (answer) => answers.push(answer),
		});
		const response = await handleReviewRequest(ctx, "POST", "/api/cancel?token=tok", { host: HOST });
		expect(response.status).toBe(409);
		expect(bodyOf(response)).toEqual({ error: "The plan changed on disk." });
		expect(answers).toEqual([]);
	});

	test("a viewer is refused every write route, and the method and body guards run first", async () => {
		const ctx = context({ caller: (token) => (token === "view" ? { role: "viewer" } : undefined) });
		expect((await handleReviewRequest(ctx, "GET", "/api/feedback?token=view", { host: HOST })).status).toBe(405);
		expect((await handleReviewRequest(ctx, "POST", "/api/feedback?token=view", { host: HOST })).status).toBe(415);
		expect(
			(
				await handleReviewRequest(
					ctx,
					"POST",
					"/api/feedback?token=view",
					JSON_HEADERS,
					JSON.stringify({ notes: [], rev: "r" }),
				)
			).status,
		).toBe(403);
		expect((await handleReviewRequest(ctx, "POST", "/api/cancel?token=view", { host: HOST })).status).toBe(403);
	});

	test("a save settles the notes and answers the revision it landed in", async () => {
		const saved: Array<{ notes: unknown; rev: string }> = [];
		const answers: string[] = [];
		const ctx = context({
			save: async (notes, rev) => {
				saved.push({ notes, rev });
				return { ok: true, rev: "rev-2" };
			},
			onAnswer: (answer) => answers.push(answer),
		});
		const notes = [{ at: "2026-12-09T10:00:00.000Z", section: "outcome", text: "say more" }];
		const response = await handleReviewRequest(
			ctx,
			"POST",
			"/api/feedback?token=tok",
			JSON_HEADERS,
			JSON.stringify({ notes, rev: "rev-1" }),
		);
		expect(response.status).toBe(200);
		expect(bodyOf(response)).toEqual({ ok: true, rev: "rev-2" });
		expect(saved).toEqual([{ notes, rev: "rev-1" }]);
		expect(answers).toEqual(["saved"]);
	});

	test("a refine needs a direction before anything is written", async () => {
		let writes = 0;
		const ctx = context({
			save: async () => {
				writes += 1;
				return { ok: true, rev: "rev-2" };
			},
		});
		const missing = await handleReviewRequest(
			ctx,
			"POST",
			"/api/refine?token=tok",
			JSON_HEADERS,
			JSON.stringify({ notes: [], rev: "rev-1", refinement: "  " }),
		);
		expect(missing.status).toBe(400);
		expect(writes).toBe(0);

		const malformed = await handleReviewRequest(ctx, "POST", "/api/draft?token=tok", JSON_HEADERS, "{");
		expect(malformed.status).toBe(400);
		expect(writes).toBe(0);
	});
});
