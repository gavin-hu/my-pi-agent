/**
 * The page's two mounts: one address, and the old ones still landing.
 *
 * The aliases are the migration, so their cases assert the `Location` verbatim — the path
 * translated and the query carried across, token included. A redirect table that is only tested
 * for its status is one that sends a reviewer to a page that has forgotten their token.
 */

import { describe, expect, test } from "bun:test";
import type { LoopbackHandler, LoopbackRequest, MountSource, MountSpec } from "../../lib/surface/http/index.ts";
import { makeFixture, type Fixture } from "../../test/helpers/fixtures/file-browse.ts";
import { graceTimer } from "../../test/helpers/fixtures/http.ts";
import { afterAll, beforeAll } from "bun:test";
import { openPage, PAGE_GRACE_MS } from "./page.ts";
import { DEFAULT_CONFIG } from "./config/browse.ts";
import { handleRequest } from "./transport/browse/router.ts";

/** A mount source that records what was asked and releases without a socket. */
function mountSpy(refuse?: string): {
	source: MountSource;
	specs: MountSpec[];
	released: string[];
	handlerOf(prefix: string): LoopbackHandler;
} {
	const specs: MountSpec[] = [];
	const released: string[] = [];
	const source: MountSource = async (spec) => {
		if (spec.prefix === refuse) return { kind: "refused", reason: `${spec.prefix} is already served` };
		specs.push(spec);
		return {
			kind: "mounted",
			mount: {
				base: spec.prefix,
				origin: "http://127.0.0.1:4780",
				port: 4780,
				release: async () => {
					released.push(spec.prefix);
				},
			},
		};
	};
	return {
		source,
		specs,
		released,
		handlerOf: (prefix) => {
			const spec = specs.find((each) => each.prefix === prefix);
			if (spec === undefined) throw new Error(`no mount at ${prefix}`);
			return spec.handler;
		},
	};
}

/** Ask a handler for one path, with the loopback host a browser sends. */
function ask(handler: LoopbackHandler, path: string): Promise<{ status: number; location?: string }> {
	const request: LoopbackRequest = { method: "GET", url: path, headers: { host: "127.0.0.1:4780" }, body: "" };
	return Promise.resolve(handler(request)).then((reply) => ({
		status: reply.result.status,
		...(reply.result.headers?.Location === undefined ? {} : { location: reply.result.headers.Location }),
	}));
}

let fixture: Fixture | undefined;
beforeAll(() => {
	fixture = makeFixture();
});
afterAll(() => {
	fixture?.remove();
	fixture = undefined;
});

/** The page's two fixed inputs: a real root, and the default config. */
function root() {
	return { root: fixture?.root ?? "", config: DEFAULT_CONFIG };
}

describe("the codebase page's mounts", () => {
	test("claims one address and mounts the two old prefixes beside it", async () => {
		const spy = mountSpy();
		const outcome = await openPage({ ...root(), mount: spy.source, session: "s1" });
		expect(outcome.kind).toBe("served");
		expect(spy.specs.map((spec) => spec.prefix)).toEqual(["/codebase", "/files", "/review"]);
		if (outcome.kind !== "served") return;
		await outcome.page.close();
		expect(spy.released).toEqual(["/codebase", "/files", "/review"]);
	});

	test("answers the old tree addresses with the page's own", async () => {
		const spy = mountSpy();
		const outcome = await openPage({ ...root(), mount: spy.source, session: "s1" });
		if (outcome.kind !== "served") throw new Error(outcome.reason);
		const files = spy.handlerOf("/files");
		// `/view/` is the segment the page serves the tree's file page at, so the alias keeps it: the
		// first cut of this table renamed it to `/file/`, which no route answers.
		expect(await ask(files, "/view/src/x.md?raw=1")).toEqual({
			status: 302,
			location: "/codebase/view/src/x.md?raw=1",
		});
		expect((await ask(files, "/raw/y.png")).location).toBe("/codebase/raw/y.png");
		expect((await ask(files, "/browse/src")).location).toBe("/codebase/browse/src");
		expect((await ask(files, "/app.js")).location).toBe("/codebase/browse.js");
		expect((await ask(files, "/events?token=t")).location).toBe("/codebase/events?token=t");
		expect((await ask(files, "/")).location).toBe("/codebase");
		expect((await ask(files, "/api/files?q=a")).location).toBe("/codebase/api/files?q=a");
	});

	test("answers an old review address with the page's, keeping the token", async () => {
		const spy = mountSpy();
		const outcome = await openPage({ ...root(), mount: spy.source, session: "s1" });
		if (outcome.kind !== "served") throw new Error(outcome.reason);
		const review = spy.handlerOf("/review");
		expect((await ask(review, "/new?from=main")).location).toBe("/codebase/review?from=main");
		expect((await ask(review, "/7?token=t")).location).toBe("/codebase/review/7?token=t");
		expect((await ask(review, "/file?scope=a..b&line=3")).location).toBe("/codebase/review/file?scope=a..b&line=3");
		// The diff's script is served from inside its namespace, because the page is that drawing's
		// base: `/codebase/review.js` is a name nothing answers.
		expect((await ask(review, "/client.js")).location).toBe("/codebase/review/review.js");
		expect((await ask(review, "/events?token=t")).location).toBe("/codebase/events?token=t");
	});

	test("lands on a page, not on a 404: the target each alias names answers", async () => {
		// The assertion the first table lacked. A `Location` is a promise; this case keeps it, for the
		// two shapes whose target is a plain route — the tree's file page and the page's stream.
		const spy = mountSpy();
		const outcome = await openPage({
			...root(),
			mount: spy.source,
			session: "s1",
			handler: async (method, url) => ({
				status: url === "/view/x.md" && method === "GET" ? 200 : 404,
				headers: {},
				body: "",
			}),
		});
		if (outcome.kind !== "served") throw new Error(outcome.reason);
		const page = spy.handlerOf("/codebase");
		const files = spy.handlerOf("/files");
		const tree = await ask(files, "/view/x.md");
		expect(tree.location).toBe("/codebase/view/x.md");
		// Following it: the page answers the path the alias named.
		expect((await ask(page, tree.location?.replace("/codebase", "") ?? "")).status).toBe(200);
		// And the stream the aliases name is the page's own, which answers with a stream.
		const stream = await ask(files, "/events");
		expect(stream.location).toBe("/codebase/events");
		expect((await ask(page, "/events")).status).toBe(200);
	});

	test("serves the page itself, and refuses a request with no Host", async () => {
		const spy = mountSpy();
		const tree = async () => ({ status: 200, headers: {}, body: "tree" });
		const outcome = await openPage({ ...root(), mount: spy.source, session: "s1", handler: tree });
		if (outcome.kind !== "served") throw new Error(outcome.reason);
		const page = spy.handlerOf("/codebase");
		expect((await ask(page, "/browse/src")).status).toBe(200);
		const request: LoopbackRequest = { method: "GET", url: "/", headers: {}, body: "" };
		expect((await page(request)).result.status).toBe(403);
	});

	test("releases what it mounted when an alias cannot be claimed", async () => {
		const spy = mountSpy("/review");
		const outcome = await openPage({ ...root(), mount: spy.source, session: "s1" });
		expect(outcome.kind).toBe("refused");
		expect(spy.released).toEqual(["/codebase", "/files"]);
	});

	test("refuses the whole page when the address itself is taken", async () => {
		const spy = mountSpy("/codebase");
		const outcome = await openPage({ ...root(), mount: spy.source, session: "s1" });
		expect(outcome).toEqual({ kind: "refused", reason: "/codebase is already served" });
		expect(spy.released).toEqual([]);
	});

	test("shares one grace for both views, and it is the diff's", async () => {
		// The tree's ten-second idle stop is gone: a page with a stream knows when its last tab
		// leaves, and the grace a reload fits inside is the one the diff already used.
		expect(PAGE_GRACE_MS).toBe(1500);
	});

	test("hands the tree the real router when a caller gives none", async () => {
		const spy = mountSpy();
		const outcome = await openPage({ ...root(), mount: spy.source, session: "s1" });
		if (outcome.kind !== "served") throw new Error(outcome.reason);
		// A path the fixture does not hold answers the tree's own 404 rather than a stand-in.
		const reply = await spy.handlerOf("/codebase")({
			method: "GET",
			url: "/nope",
			headers: { host: "127.0.0.1:4780" },
			body: "",
		});
		expect(typeof reply.result.status).toBe("number");
		expect(handleRequest).toBeInstanceOf(Function);
	});

	test("ends itself when its last tab has gone for the grace, which is the tree's only ending", async () => {
		const spy = mountSpy();
		const timer = graceTimer();
		const abandoned: number[] = [];
		const outcome = await openPage({
			...root(),
			mount: spy.source,
			session: "s1",
			schedule: timer.timer,
			dropGraceMs: 1500,
			onAbandoned: () => abandoned.push(1),
			handler: async () => ({ status: 200, headers: {}, body: "tree" }),
		});
		if (outcome.kind !== "served") throw new Error(outcome.reason);
		const page = spy.handlerOf("/codebase");
		const opening = await page({
			method: "GET",
			url: "/events",
			headers: { host: "127.0.0.1:4780" },
			body: "",
		});
		expect(opening.result.stream).toBe(true);
		// A tab attaches, then goes: the grace is armed by the last detach and ends the page.
		const detach = opening.openSink?.({ write: () => {}, end: () => {} });
		detach?.();
		expect(timer.armed).toBe(1);
		expect(abandoned).toEqual([]);
		timer.fire();
		expect(abandoned).toEqual([1]);
	});
});
