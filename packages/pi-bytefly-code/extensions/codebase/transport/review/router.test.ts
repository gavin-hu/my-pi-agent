/**
 * The review's routes, driven as the server drives them: the envelope first, the
 * token, then one operation.
 *
 * The store and the reader are the real ones over a stub snapshot, so a case
 * reads the state a refusal left alone rather than a mock's promise.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { newHref, REVIEW_BASE } from "./links.ts";
import { REVIEW } from "../../shell/views.ts";
import { compareName } from "../../view/review/compare.ts";
import { NO_PAGE } from "../../comment/store.ts";
import { makeTempTracker } from "../../../../../../test/helpers/git.ts";
import {
	openedPage,
	pageToken,
	request,
	reply,
	reviewRoute as harness,
	stubFile,
} from "../../../../../../test/helpers/review-route.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

describe("the page's GETs", () => {
	test("serves the page at /new, minting the token it will write with", async () => {
		const harnessed = harness();
		const result = await reply(harnessed.handler, request("GET", "/new?scope=staged"));
		expect(result.status).toBe(200);
		expect(result.body).toContain('id="rv-data"');
		expect(harnessed.store.current()?.preset).toBe("staged");
	});

	test("answers the address the page itself advertises, so a reported address is no scope change", async () => {
		const harnessed = harness();
		const opened = await reply(harnessed.handler, request("GET", "/new?scope=staged"));
		expect(opened.status).toBe(200);
		const held = harnessed.store.current();
		if (held === undefined) throw new Error("the page was not opened");
		const token = pageToken(harnessed.store);
		const written = await reply(
			harnessed.handler,
			request("POST", "/api/comment", {
				token,
				rev: "rev-1",
				comment: { rel: "a.ts", line: 1, side: "new", body: "hi" },
			}),
		);
		expect(written.status).toBe(200);
		// The address a page advertises is the one its own builder makes, and a draft is on it now,
		// so a GET that disagreed with the page would be refused or would replace it. The mount's
		// prefix is the server's, so the handler is asked for what follows it.
		const advertised = newHref(held.scope, held.preset).slice(REVIEW_BASE.length);
		const again = await reply(harnessed.handler, request("GET", advertised));
		expect(again.status).toBe(200);
		expect(again.body).toContain(`"token":"${token}"`);
		expect(harnessed.store.current()?.review?.comments.length).toBe(1);
	});

	test("draws one file when the address names it, on both page routes", async () => {
		const harnessed = harness();
		// The back link only renders on a focused page, so it is the tell that `file` reached
		// the renderer — the router decides nothing about the snapshot either way.
		const focused = await reply(harnessed.handler, request("GET", "/new?scope=staged&file=a.ts"));
		expect(focused.status).toBe(200);
		expect(focused.body).toContain('id="rv-all-files"');
		const unknown = await reply(harnessed.handler, request("GET", "/new?scope=staged&file=gone.ts"));
		expect(unknown.body).not.toContain('id="rv-all-files"');

		const token = pageToken(harnessed.store);
		await reply(
			harnessed.handler,
			request("POST", "/api/comment", {
				token,
				rev: "rev-1",
				comment: { rel: "a.ts", line: 1, side: "new", body: "hi" },
			}),
		);
		const id = harnessed.store.current()?.review?.id;
		if (id === undefined) throw new Error("no review");
		const resumed = await reply(harnessed.handler, request("GET", `/${id}?token=${token}&file=a.ts`));
		expect(resumed.status).toBe(200);
		expect(resumed.body).toContain('id="rv-all-files"');
	});

	test("serves the page at / too, and at the review's own id", async () => {
		const harnessed = harness();
		const root = await reply(harnessed.handler, request("GET", "/"));
		expect(root.status).toBe(200);
		const token = pageToken(harnessed.store);
		const comment = await reply(
			harnessed.handler,
			request("POST", "/api/comment", {
				token,
				rev: "rev-1",
				comment: { rel: "a.ts", line: 1, side: "new", body: "hi" },
			}),
		);
		expect(comment.status).toBe(200);
		const id = harnessed.store.current()?.review?.id;
		if (id === undefined) throw new Error("no review");
		const resumed = await reply(harnessed.handler, request("GET", `/${id}?token=${token}`));
		expect(resumed.status).toBe(200);
		const refused = await reply(harnessed.handler, request("GET", `/${id}?token=nope`));
		expect(refused.status).toBe(403);
	});

	test("accepts a write a focused page posts about a file it does not draw", async () => {
		const harnessed = harness({ files: [stubFile("a.ts"), stubFile("b.ts")] });
		await reply(harnessed.handler, request("GET", "/new?scope=branch"));
		const token = pageToken(harnessed.store);
		// The rev a focused page carries is the scope's, so the request it posts is the same
		// one the full page would have posted — which is what keeps a hidden file writable.
		const focused = await reply(harnessed.handler, request("GET", "/new?scope=branch&file=a.ts"));
		const island = typeof focused.body === "string" ? focused.body : "";
		const rev = /"rev":"([^"]+)"/.exec(island)?.[1];
		if (rev === undefined) throw new Error("no rev in the island");
		const comment = await reply(
			harnessed.handler,
			request("POST", "/api/comment", { token, rev, comment: { rel: "b.ts", line: 1, side: "new", body: "hi" } }),
		);
		expect(comment.status).toBe(200);
		expect(harnessed.store.current()?.review?.comments.map((entry) => entry.rel)).toEqual(["b.ts"]);
	});

	test("refuses a scope change while a draft is on the page", async () => {
		const harnessed = harness();
		const token = await openedPage(harnessed);
		await reply(
			harnessed.handler,
			request("POST", "/api/comment", {
				token,
				rev: "rev-1",
				comment: { rel: "a.ts", line: 1, side: "new", body: "hi" },
			}),
		);
		const result = await reply(harnessed.handler, request("GET", "/new?scope=staged"));
		expect(result.status).toBe(409);
		expect(result.body).toContain("1 draft comment");
		// The refusal is the held page with a sentence on it: the review the reader is on still draws, so
		// a crossing that asked for another comparison is one hop back rather than a dead end (#1640).
		expect(result.body).toContain("rv-banner--refused");
		expect(result.body).toContain('class="rv-file"');
		expect(harnessed.store.current()?.preset).toBe("change");
	});

	test("refuses a scope change for marks alone, and keeps them", async () => {
		const harnessed = harness();
		const token = await openedPage(harnessed);
		const marked = await reply(
			harnessed.handler,
			request("POST", "/api/reviewed", { token, rev: "rev-1", rel: "a.ts", reviewed: true }),
		);
		expect(marked.status).toBe(200);
		const result = await reply(harnessed.handler, request("GET", "/new?scope=staged"));
		expect(result.status).toBe(409);
		expect(result.body).toContain("1 file marked reviewed");
		expect(harnessed.store.current()?.preset).toBe("change");
		expect(harnessed.store.current()?.review?.reviewed).toEqual(["a.ts"]);
	});

	test("names both counts when a draft and a mark are on the page", async () => {
		const harnessed = harness();
		const token = await openedPage(harnessed);
		await reply(
			harnessed.handler,
			request("POST", "/api/comment", {
				token,
				rev: "rev-1",
				comment: { rel: "a.ts", line: 1, side: "new", body: "hi" },
			}),
		);
		await reply(
			harnessed.handler,
			request("POST", "/api/reviewed", { token, rev: "rev-1", rel: "a.ts", reviewed: true }),
		);
		const result = await reply(harnessed.handler, request("GET", "/new?scope=staged"));
		expect(result.status).toBe(409);
		expect(result.body).toContain("1 draft comment");
		expect(result.body).toContain("1 file marked reviewed");
		// The page must print the same sentence the session's refusal prints, actions and all: the
		// two doors import one `scopeRefusal`, and this is the door no session case reaches.
		expect(result.body).toContain("Send the drafts and clear the marks before switching scope");
	});

	test("lets a scope change through once nothing is left to lose", async () => {
		const harnessed = harness();
		const token = await openedPage(harnessed);
		await reply(
			harnessed.handler,
			request("POST", "/api/comment", {
				token,
				rev: "rev-1",
				comment: { rel: "a.ts", line: 1, side: "new", body: "hi" },
			}),
		);
		await reply(harnessed.handler, request("POST", "/api/send", { token, rev: "rev-1" }));
		const result = await reply(harnessed.handler, request("GET", "/new?scope=staged"));
		expect(result.status).toBe(200);
		expect(harnessed.store.current()?.preset).toBe("staged");
		expect(harnessed.store.current()?.review).toBeUndefined();
		expect(harnessed.sent).toHaveLength(1);
	});

	test("prunes a mark whose file left the diff, so the page never counts past its total", async () => {
		const harnessed = harness({ files: [stubFile("a.ts"), stubFile("b.ts")] });
		const token = await openedPage(harnessed);
		await reply(harnessed.handler, request("POST", "/api/reviewed", { token, rel: "a.ts", reviewed: true }));
		// The tree moves: a.ts is committed away, so the diff lists b.ts alone and the mark names a
		// path no section can draw — a mark with no checkbox to clear it.
		harnessed.snapshot().files.splice(0, 1);
		harnessed.state.rev = "rev-2";
		// The page is read again at its own comparison, so this is a re-render and not a scope change:
		// the address names the sides it already holds, and the render is what prunes the mark.
		const held = harnessed.store.current();
		if (held === undefined) throw new Error("the page was not minted");
		const page = await reply(
			harnessed.handler,
			request("GET", newHref(held.scope, held.preset).slice(REVIEW_BASE.length)),
		);
		expect(page.status).toBe(200);
		expect(page.body).toContain("0 of 1 reviewed");
		expect(harnessed.store.current()?.review?.reviewed).toEqual([]);
	});

	test("prunes before a scope-change refusal, so a mark the page cannot show cannot hold it", async () => {
		const harnessed = harness({ files: [stubFile("a.ts"), stubFile("b.ts")] });
		const token = await openedPage(harnessed);
		await reply(harnessed.handler, request("POST", "/api/reviewed", { token, rel: "a.ts", reviewed: true }));
		harnessed.snapshot().files.splice(0, 1);
		harnessed.state.rev = "rev-2";
		// No render of the held scope in between: the refusal is the first reader of the moved diff.
		const switched = await reply(harnessed.handler, request("GET", "/new?scope=last"));
		expect(switched.status).toBe(200);
		expect(switched.body).toContain('aria-current="page">last commit');
	});

	test("keeps a mark whose file the diff still lists", async () => {
		const harnessed = harness({ files: [stubFile("a.ts"), stubFile("b.ts")] });
		const token = await openedPage(harnessed);
		await reply(harnessed.handler, request("POST", "/api/reviewed", { token, rel: "a.ts", reviewed: true }));
		// b.ts left instead, so the mark is still the page's work and the refusal still names it.
		harnessed.snapshot().files.splice(1, 1);
		harnessed.state.rev = "rev-2";
		const refused = await reply(harnessed.handler, request("GET", "/new?scope=last"));
		expect(refused.status).toBe(409);
		expect(refused.body).toContain("1 file marked reviewed");
		expect(harnessed.store.current()?.review?.reviewed).toEqual(["a.ts"]);
	});

	test("refuses a mark for a path the diff does not draw, and allows clearing one", async () => {
		const harnessed = harness();
		const token = await openedPage(harnessed);
		const refused = await reply(
			harnessed.handler,
			request("POST", "/api/reviewed", { token, rel: "gone.ts", reviewed: true }),
		);
		expect(refused.status).toBe(400);
		// Clearing is always allowed, so a page that draws a mark can always let it go.
		const cleared = await reply(
			harnessed.handler,
			request("POST", "/api/reviewed", { token, rel: "gone.ts", reviewed: false }),
		);
		expect(cleared.status).toBe(200);
	});

	test("the id route keeps the comparison the page advertised", async () => {
		const harnessed = harness();
		await reply(harnessed.handler, request("GET", "/new?scope=staged"));
		const token = pageToken(harnessed.store);
		await reply(
			harnessed.handler,
			request("POST", "/api/comment", {
				token,
				rev: "rev-1",
				comment: { rel: "a.ts", line: 1, side: "new", body: "hi" },
			}),
		);
		const held = harnessed.store.current();
		if (held?.review === undefined) throw new Error("the review was not minted");
		// The address the mount advertises is `newHref(held.scope, held.preset)` (server.ts), and the
		// page it serves at its own id has to read the same comparison as current.
		const advertised = new URL(newHref(held.scope, held.preset), "http://127.0.0.1").searchParams.get("scope");
		expect(advertised).toBe("staged");
		const resumed = await reply(harnessed.handler, request("GET", `/${held.review.id}?token=${token}`));
		expect(resumed.status).toBe(200);
		expect(resumed.body).toContain(`aria-current="page">${compareName(held.scope, held.preset)}`);
	});

	test("serves the client and the shared theme without a token", async () => {
		const harnessed = harness();
		const script = await reply(harnessed.handler, request("GET", REVIEW.client));
		expect(script.status).toBe(200);
		expect(script.body).toContain("pageBase");
		const theme = await reply(harnessed.handler, request("GET", "/theme.js"));
		expect(theme.status).toBe(200);
	});
});

describe("the page's revision", () => {
	test("answers the fingerprint a tab compares, and it moves when the tree does", async () => {
		const harnessed = harness();
		const token = await openedPage(harnessed);
		const first = await reply(harnessed.handler, request("GET", `/rev?token=${token}`));
		expect(first.status).toBe(200);
		expect(JSON.parse(String(first.body))).toEqual({ rev: "rev-1" });
		// The tree a commit moved: the same route, one value later, and nothing else to read.
		harnessed.state.rev = "rev-2";
		const moved = await reply(harnessed.handler, request("GET", `/rev?token=${token}`));
		expect(JSON.parse(String(moved.body))).toEqual({ rev: "rev-2" });
	});

	test("refuses a caller without the page, or without its token", async () => {
		const none = harness({ scope: undefined });
		const noPage = await reply(none.handler, request("GET", "/rev?token=tok-1"));
		expect(noPage.status).toBe(403);
		expect(JSON.parse(String(noPage.body)).error).toBe(NO_PAGE);
		const harnessed = harness();
		await openedPage(harnessed);
		const missing = await reply(harnessed.handler, request("GET", "/rev"));
		expect(missing.status).toBe(403);
		const wrong = await reply(harnessed.handler, request("GET", "/rev?token=not-the-token"));
		expect(wrong.status).toBe(403);
		expect(JSON.parse(String(wrong.body)).error).toBe("Invalid or missing token.");
	});

	test("is a read: a POST on it is refused, and it does not open a page", async () => {
		const harnessed = harness({ scope: undefined });
		const posted = await reply(harnessed.handler, request("POST", "/rev", {}));
		expect(posted.status).toBe(405);
		expect(harnessed.store.current()).toBeUndefined();
	});
});

describe("the envelope", () => {
	test("refuses another method, a foreign Host, and a cross-origin write", async () => {
		const harnessed = harness();
		const put = await reply(harnessed.handler, request("PUT", "/new"));
		expect(put.status).toBe(405);
		const host = await reply(harnessed.handler, request("GET", "/new", undefined, { host: "evil.example:80" }));
		expect(host.status).toBe(403);
		const origin = await reply(
			harnessed.handler,
			request("POST", "/api/comment", { token: "x" }, { origin: "http://evil.example" }),
		);
		expect(origin.status).toBe(403);
	});

	test("requires a JSON body on every write", async () => {
		const harnessed = harness();
		const result = await reply(
			harnessed.handler,
			request("POST", "/api/comment", { token: "x" }, { "content-type": "text/plain" }),
		);
		expect(result.status).toBe(415);
	});

	test("answers 405 to a GET on a write route, and 404 to an unknown API route", async () => {
		const harnessed = harness();
		const refused = await reply(harnessed.handler, request("GET", "/api/comment"));
		expect(refused.status).toBe(405);
		// The per-route refusal survives the envelope: a read of a write route is told the method
		// that route takes, not the page's whole allowlist.
		expect(refused.headers.Allow).toBe("POST");
		expect(JSON.parse(String(refused.body)).error).toBe("Use POST to change this review.");
		expect((await reply(harnessed.handler, request("POST", "/api/nope", { token: "x" }))).status).toBe(404);
	});
});
