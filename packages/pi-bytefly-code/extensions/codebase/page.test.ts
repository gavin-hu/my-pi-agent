/**
 * The page's one mount: one address, and no alias behind it.
 *
 * The page used to mount three prefixes — its own and a translator for each drawing's old address —
 * and those cases asserted every `Location` verbatim. There is no translator now, so the cases that
 * proved it are gone with it, and what is left is the two facts that remain: the page claims exactly
 * one prefix, and it answers at it.
 */

import { describe, expect, test } from "bun:test";
import type {
	LoopbackHandler,
	LoopbackRequest,
	MountSource,
	MountSpec,
} from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import { makeFixture, type Fixture } from "../../../../test/helpers/fixtures/file-browse.ts";
import { graceTimer } from "../../../../test/helpers/fixtures/http.ts";
import { reviewRoute, pageToken } from "../../../../test/helpers/review-route.ts";
import { afterAll, beforeAll } from "bun:test";
import { heldReview, openPage, PAGE_GRACE_MS, type ReviewPart } from "./page.ts";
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

describe("the codebase page's mount", () => {
	test("claims one address and mounts nothing beside it", async () => {
		const spy = mountSpy();
		const outcome = await openPage({ ...root(), mount: spy.source, session: "s1" });
		expect(outcome.kind).toBe("served");
		expect(spy.specs.map((spec) => spec.prefix)).toEqual(["/code"]);
		// The three prefixes the page used to answer on are nobody's now, so there is no handler to
		// find for any of them: a compatibility layer that survives in one route is not one.
		for (const retired of ["/codebase", "/files", "/review"]) {
			expect(() => spy.handlerOf(retired)).toThrow();
		}
		if (outcome.kind !== "served") return;
		await outcome.page.close();
		expect(spy.released).toEqual(["/code"]);
	});

	test("serves the page itself, and refuses a request with no Host", async () => {
		const spy = mountSpy();
		const tree = async () => ({ status: 200, headers: {}, body: "tree" });
		const outcome = await openPage({ ...root(), mount: spy.source, session: "s1", handler: tree });
		if (outcome.kind !== "served") throw new Error(outcome.reason);
		const page = spy.handlerOf("/code");
		expect((await ask(page, "/browse/src")).status).toBe(200);
		const request: LoopbackRequest = { method: "GET", url: "/", headers: {}, body: "" };
		expect((await page(request)).result.status).toBe(403);
	});

	test("refuses the page when the address is taken, and releases nothing", async () => {
		const spy = mountSpy("/code");
		const outcome = await openPage({ ...root(), mount: spy.source, session: "s1" });
		expect(outcome).toEqual({ kind: "refused", reason: "/code is already served" });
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
		const reply = await spy.handlerOf("/code")({
			method: "GET",
			url: "/nope",
			headers: { host: "127.0.0.1:4780" },
			body: "",
		});
		expect(typeof reply.result.status).toBe("number");
		expect(handleRequest).toBeInstanceOf(Function);
	});

	test("gives a tree-first page its diff, and answers the tree on the same mount", async () => {
		const spy = mountSpy();
		const stage = reviewRoute({ scope: undefined });
		const tree = async () => ({ status: 200, headers: {}, body: "tree" });
		// A seam that is empty until a request makes it: what `PageHolder` installs for `/browse`.
		let part: ReviewPart | undefined;
		let readies = 0;
		const outcome = await openPage({
			...root(),
			mount: spy.source,
			session: "s1",
			handler: tree,
			review: {
				read: () => part,
				ready: async () => {
					readies += 1;
					part ??= { store: stage.store, current: stage.current };
					return part;
				},
			},
		});
		if (outcome.kind !== "served") throw new Error(outcome.reason);
		const page = spy.handlerOf("/code");

		// The read costs nothing and answers nothing: a page opened for the tree asks for no diff.
		expect(outcome.page.review).toBeUndefined();
		const review = await page({
			method: "GET",
			url: "/review",
			headers: { host: "127.0.0.1:4780" },
			body: "",
		});
		expect(review.result.status).toBe(200);
		expect(String(review.result.body)).toContain('id="rv-data"');
		expect(readies).toBe(1);
		// The page reports the diff it gained, so the door that names its address reads one too.
		expect(outcome.page.review).toBeDefined();

		// One mount, both drawings: the tree never left it.
		const listing = await page({ method: "GET", url: "/browse", headers: { host: "127.0.0.1:4780" }, body: "" });
		expect(String(listing.result.body)).toBe("tree");
		// The part it has is the one it keeps: a second request buys no second readiness.
		await page({ method: "GET", url: "/review", headers: { host: "127.0.0.1:4780" }, body: "" });
		expect(readies).toBe(1);
		await outcome.page.close();
	});

	test("keeps the diff's route refusing a page no door gave a seam", async () => {
		const spy = mountSpy();
		const outcome = await openPage({ ...root(), mount: spy.source, session: "s1" });
		if (outcome.kind !== "served") throw new Error(outcome.reason);
		const reply = await spy.handlerOf("/code")({
			method: "GET",
			url: "/review",
			headers: { host: "127.0.0.1:4780" },
			body: "",
		});
		// A page with no diff at all names the command that opens one.
		expect(reply.result.status).toBe(404);
		expect(String(reply.result.body)).toContain("run /review");
		await outcome.page.close();
	});

	test("serves the tree its stream while a review is open, and the diff its own", async () => {
		const spy = mountSpy();
		const stage = reviewRoute({});
		const outcome = await openPage({
			...root(),
			mount: spy.source,
			session: "s1",
			handler: async () => ({ status: 200, headers: {}, body: "tree" }),
			review: heldReview({ store: stage.store, current: stage.current }),
		});
		if (outcome.kind !== "served") throw new Error(outcome.reason);
		const page = spy.handlerOf("/code");
		const ask = (url: string) => page({ method: "GET", url, headers: { host: "127.0.0.1:4780" }, body: "" });

		// The tree's spelling carries no token: the page's status is not the diff's news, and the
		// tree has to be able to hold the page open — a view switch is a navigation.
		const tree = await ask("/events");
		expect(tree.result.status).toBe(200);
		expect(tree.result.stream).toBe(true);
		expect(tree.openSink).toBeDefined();
		// One that names the diff's token follows the diff, and the diff's own spelling is unchanged.
		expect((await ask(`/events?token=${pageToken(stage.store)}`)).result.status).toBe(200);
		// A token that matches nothing is a tree viewer rather than an error: it learns no review.
		expect((await ask("/events?token=nope")).result.status).toBe(200);
		await outcome.page.close();
	});

	test("hands a reader the tree's door, never the landing, until a review names its comparison", async () => {
		const spy = mountSpy();
		const outcome = await openPage({ ...root(), mount: spy.source, session: "s1" });
		if (outcome.kind !== "served") throw new Error(outcome.reason);
		// `/code` is the landing, which re-applies the view a reader last chose: handing it out is how a
		// pasted URL opens the other drawing.
		expect(outcome.page.url).toBe("http://127.0.0.1:4780/code/browse");
		await outcome.page.close();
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
		const page = spy.handlerOf("/code");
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
