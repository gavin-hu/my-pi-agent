/**
 * The page's one handler: the envelope once, then the view whose namespace the path names.
 *
 * The three things worth pinning here are the three a merged table can get wrong — a request with
 * no `Host` must be refused rather than routed, `/theme.js`, `/landing.js` and `/events` belong to
 * the page while `/review.js` is the diff's, and the diff is asked with its namespace stripped so
 * its table stays written against `/` and `/new`.
 */

import { describe, expect, test } from "bun:test";
import type { LoopbackRequest } from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import { PAGE_CSS_PATH } from "@gavin-hu/pi-bytefly/lib/surface/page/atoms.ts";
import { REVIEW } from "../shell/views.ts";
import { createPageHandler, EVENTS_PATH } from "./router.ts";
import { REVIEW_WRITE_PATHS } from "./review/router.ts";

/** A request as a route sees it; the host is the loopback one unless a case says otherwise. */
function asked(method: string, url: string, host = "127.0.0.1:4780"): LoopbackRequest {
	return { method, url, headers: { host }, body: "" };
}

/** The same, with no `Host` at all: the one request the page must refuse. */
function bare(method: string, url: string): LoopbackRequest {
	return { method, url, headers: {}, body: "" };
}

/** The page, with both views recording what they were asked. */
function page() {
	const seen = { tree: [] as string[], review: [] as string[], events: 0 };
	const handler = createPageHandler({
		browse: async (_method, url) => {
			seen.tree.push(url);
			return { status: url.startsWith("/kit/") ? 404 : 200, headers: {}, body: "tree" };
		},
		review: async (asked) => {
			seen.review.push(asked.url);
			return { result: { status: 200, headers: {}, body: "review" } };
		},
		events: () => {
			seen.events += 1;
			return { result: { status: 200, headers: {}, body: "", stream: true } };
		},
	});
	return { handler, seen };
}

describe("the page's handler", () => {
	test("refuses a request with no Host rather than routing it", async () => {
		const { handler, seen } = page();
		const reply = await handler(bare("GET", "/"));
		expect(reply.result.status).toBe(403);
		expect(seen.tree).toEqual([]);
	});

	test("refuses a foreign Host, and a method the page does not serve", async () => {
		const { handler, seen } = page();
		expect((await handler(asked("GET", "/", "evil.example"))).result.status).toBe(403);
		expect((await handler(asked("DELETE", "/"))).result.status).toBe(405);
		expect(seen.tree).toEqual([]);
	});

	test("serves the theme itself, for both drawings", async () => {
		const { handler, seen } = page();
		const reply = await handler(asked("GET", "/theme.js"));
		expect(reply.result.status).toBe(200);
		expect(reply.result.headers?.["Content-Type"]).toContain("javascript");
		expect(seen.tree).toEqual([]);
	});

	test("serves the toggle script a page without a client loads at its tail", async () => {
		const { handler, seen } = page();
		const reply = await handler(asked("GET", "/theme-toggle.js"));
		expect(reply.result.status).toBe(200);
		expect(reply.result.headers?.["Content-Type"]).toContain("javascript");
		expect(reply.result.body).toContain('getElementById("theme-toggle")');
		expect(seen.tree).toEqual([]);
		expect(seen.review).toEqual([]);
	});

	test("serves the shared kit modules before both views", async () => {
		const { handler, seen } = page();
		for (const name of ["base.js", "runtime.js", "inline.js", "shape.js", "code.js", "side.js", "text.js"]) {
			const reply = await handler(asked("GET", `/kit/${name}`));
			expect(reply.result.status, name).toBe(200);
			expect(reply.result.headers?.["Content-Type"], name).toContain("javascript");
			expect(reply.result.body, name).toContain("export");
		}
		expect((await handler(asked("GET", "/kit/missing.js"))).result.status).toBe(404);
		expect((await handler(asked("POST", "/kit/base.js"))).result.status).toBe(405);
		expect(seen.tree).toEqual(["/kit/missing.js"]);
		expect(seen.review).toEqual([]);
	});

	test("serves the landing script itself and delegates the review client script", async () => {
		const { handler, seen } = page();
		const landing = await handler(asked("GET", "/landing.js"));
		expect(landing.result.status).toBe(200);
		expect(landing.result.headers?.["Content-Type"]).toContain("javascript");
		expect(landing.result.body).toContain("codebase-view");
		const client = await handler(asked("GET", REVIEW.client));
		expect(client.result.status).toBe(200);
		expect(seen.tree).toEqual([]);
		expect(seen.review).toEqual([REVIEW.client]);
	});

	test("forwards the diff's stylesheet and keeps the tree's at the root", async () => {
		const { handler, seen } = page();
		await handler(asked("GET", `/review${PAGE_CSS_PATH}`));
		expect(seen.review).toEqual([PAGE_CSS_PATH]);
		await handler(asked("GET", PAGE_CSS_PATH));
		expect(seen.tree).toEqual([PAGE_CSS_PATH]);
	});

	test("owns the one stream, so neither view answers it", async () => {
		const { handler, seen } = page();
		const reply = await handler(asked("GET", `${EVENTS_PATH}?token=t`));
		expect(reply.result.status).toBe(200);
		expect(seen.events).toBe(1);
		expect(seen.tree).toEqual([]);
		expect(seen.review).toEqual([]);
	});

	test("asks the diff with its namespace stripped, and the tree with the path it was given", async () => {
		const { handler, seen } = page();
		await handler(asked("GET", "/review/new?from=main"));
		await handler(asked("GET", "/review/7?token=t"));
		await handler(asked("GET", "/review"));
		expect(seen.review).toEqual(["/new?from=main", "/7?token=t", "/"]);

		await handler(asked("GET", "/browse/src"));
		await handler(asked("GET", "/"));
		expect(seen.tree).toEqual(["/browse/src", "/"]);
	});

	test("gives the diff its four writes by name, under the page's own /api", async () => {
		const { handler, seen } = page();
		expect(REVIEW_WRITE_PATHS).toEqual(["/api/comment", "/api/drop", "/api/reviewed", "/api/send"]);
		for (const route of REVIEW_WRITE_PATHS) {
			await handler(asked("POST", route));
		}
		expect(seen.review).toEqual([...REVIEW_WRITE_PATHS]);
		// The tree's own API is the tree's.
		await handler(asked("GET", "/api/tree"));
		expect(seen.tree).toEqual(["/api/tree"]);
	});
});
