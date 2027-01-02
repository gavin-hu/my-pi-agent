/**
 * The review's live stream: the route a tab follows, the frames a write sends to every tab, and
 * the grace that ends the review when the last one leaves.
 *
 * The page is driven as `serve` drives it — the registry is attached through `openSink` on a real
 * reply, the way a browser's `EventSource` lands — so a case asserts what a tab would receive
 * rather than what a mock was told. The timer and the grace are injected, because "the tab has
 * been gone for a second and a half" is a fact a case fires rather than waits for.
 */

import { describe, expect, test } from "bun:test";
import type {
	HttpMount,
	LoopbackHandler,
	LoopbackReply,
	MountOutcome,
	MountSpec,
} from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import type { EventSink } from "@gavin-hu/pi-bytefly/lib/surface/stream/server.ts";
import type { ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { comparisonOf } from "../../fixtures/review-scope.ts";
import { createReviewStore, type ReviewComment, type ReviewStore } from "./comment/store.ts";

import type { ReviewCurrent } from "./transport/review/current.ts";
import type { ReviewReader, ReviewSnapshot } from "./diff/read.ts";
import { heldReview } from "./page/holder.ts";
import { openPage, type Page } from "./page.ts";
import { DEFAULT_CONFIG } from "./config/browse.ts";
import { request } from "../../fixtures/review-route.ts";

/** One frame's payload: the registry writes `data: …\n\n`, and the page parses what is between. */
/** A frame's payload: the page names its events now, so the `event:` line comes first. */
function frameOf(raw: string | undefined): unknown {
	const text = raw ?? "";
	const at = text.indexOf("data: ");
	return JSON.parse(text.slice(at < 0 ? 0 : at + "data: ".length).trim());
}

/** A tab: the frames it was sent, and the frames it was closed with. */
function tab(): { sink: EventSink; frames: string[]; closed: string[] } {
	const frames: string[] = [];
	const closed: string[] = [];
	return {
		frames,
		closed,
		sink: {
			write: (frame) => {
				frames.push(frame);
			},
			end: (frame) => {
				closed.push(frame ?? "");
			},
		},
	};
}

/** The timer a case fires by hand: how many graces it armed, and the callback of the last one. */
function timer(): { arm: ArmTimer; armed: number[]; cancel: number; fire: () => void } {
	const pending: Array<() => void> = [];
	const armed: number[] = [];
	const state = {
		armed,
		cancel: 0,
		fire: () => {
			const run = pending.shift();
			run?.();
		},
		arm: ((ms: number, run: () => void) => {
			armed.push(ms);
			pending.push(run);
			return () => {
				state.cancel += 1;
			};
		}) as ArmTimer,
	};
	return state;
}

/** One changed file, and a snapshot whose fingerprint a case can move. */
function readerOf(state: { rev: string }): ReviewReader {
	const snapshot = (): ReviewSnapshot => ({
		scope: comparisonOf("branch"),
		label: "main...HEAD",
		files: [
			{
				rel: "a.ts",
				status: "M",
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
		omitted: 0,
		insertions: 1,
		deletions: 1,
		fingerprint: state.rev,
	});
	return {
		baseRef: async () => ({ kind: "ref", ref: "main" }),
		text: async () => ({ kind: "text", lines: [], binary: false, truncated: false }),
		snapshot: async () => ({ kind: "snapshot", snapshot: snapshot() }),
	};
}

/** The mount, keeping the handler so a case subscribes the way a browser does. */
function fakeMount() {
	let handler: LoopbackHandler | undefined;
	let releases = 0;
	const source = async (spec: MountSpec): Promise<MountOutcome> => {
		let closed = false;
		let sawStream = false;
		let activeRequests = 0;
		let openStreams = 0;
		let cancelIdle: (() => void) | undefined;
		const idle = spec.idle;
		const timer = spec.timer;
		const standDown = (): void => {
			cancelIdle?.();
			cancelIdle = undefined;
		};
		const arm = (): void => {
			if (idle === undefined || timer === undefined || closed) return;
			if (openStreams > 0 || activeRequests > 0 || cancelIdle !== undefined) return;
			const ms = sawStream ? idle.ms : idle.firstMs;
			if (ms === undefined) return;
			const reason = sawStream ? ("last" as const) : ("first" as const);
			cancelIdle = timer(ms, () => {
				cancelIdle = undefined;
				if (openStreams === 0 && activeRequests === 0) idle.onIdle(reason);
			});
		};
		const wrapped: LoopbackHandler = async (request) => {
			activeRequests += 1;
			standDown();
			const reply = await spec.handler(request);
			if (reply.openSink === undefined) {
				activeRequests -= 1;
				arm();
				return reply;
			}
			const openSink = reply.openSink;
			return {
				...reply,
				openSink(sink) {
					openStreams += 1;
					sawStream = true;
					standDown();
					const detach = openSink(sink);
					let done = false;
					return () => {
						if (done) return;
						done = true;
						detach();
						openStreams -= 1;
						activeRequests -= 1;
						arm();
					};
				},
			};
		};
		arm();
		// The page's own mount is the one a case drives; there is no prefix beside it.
		if (spec.prefix === "/code") handler = wrapped;
		const mount: HttpMount = {
			base: spec.prefix,
			origin: "http://127.0.0.1:9",
			port: 9,
			attach: () => () => {},
			release: async () => {
				closed = true;
				standDown();
				releases += 1;
			},
		};
		return { kind: "mounted", mount };
	};
	return {
		source,
		handler: (): LoopbackHandler => {
			if (handler === undefined) throw new Error("the page mounted nothing");
			return handler;
		},
		releases: () => releases,
	};
}

/** A served page over a fake mount, its store and token, and the timer a case drives. */
async function harness(options: { schedule?: ArmTimer; onAbandoned?: () => void; mint?: () => string } = {}) {
	const state = { rev: "rev-1" };
	const store: ReviewStore = createReviewStore({ mint: options.mint ?? (() => "tok-1"), now: () => 1 });
	const reader = readerOf(state);
	const current: ReviewCurrent = {
		place: () => ({ root: "/tmp/repo", repo: "repo" }),
		reader: () => reader,
		page: () => store.current(),
		snapshotOf: (page) => reader.snapshot(page.scope),
		async pruneMarks(page) {
			const outcome = await reader.snapshot(page.scope);
			if (outcome.kind !== "snapshot") return;
			store.keep(outcome.snapshot.files.map((file) => file.rel));
		},
		async snapshot() {
			const page = store.current();
			return page === undefined ? { kind: "failed" as const, message: "no page" } : reader.snapshot(page.scope);
		},
		openPage: async (scope, preset) => store.open(scope, preset),
	};
	const sent: Array<ReadonlyArray<ReviewComment>> = [];
	const mount = fakeMount();
	// The page serving this diff: the store and the reader are the fixture's, the mount is real.
	const started = await openPage({
		root: process.cwd(),
		// The diff's own stream carries the review's frames; a status tick would be a second one.
		config: { ...DEFAULT_CONFIG, live: false },
		session: "s1",
		mount: mount.source,
		review: heldReview({
			store,
			current,
			onSent: (comments) => sent.push(comments),
		}),
		...(options.schedule === undefined ? {} : { schedule: options.schedule }),
		...(options.onAbandoned === undefined ? {} : { onAbandoned: options.onAbandoned }),
	});
	if (started.kind !== "served") throw new Error(started.reason);
	const page: Page = started.page;
	store.open(comparisonOf("branch"), "branch");

	/** Subscribe the way a browser does: the stream route, then `openSink`. */
	const attach = async (token?: string): Promise<{ tab: ReturnType<typeof tab>; detach: () => void }> => {
		const held = store.current();
		const answer = (await mount.handler()(
			request("GET", `/events?token=${token ?? held?.token ?? ""}`),
		)) as LoopbackReply;
		if (answer.result.status !== 200) throw new Error(`the stream was refused: ${answer.result.status}`);
		expect(answer.result.stream).toBe(true);
		if (answer.openSink === undefined) throw new Error("the stream answered no sink");
		const opened = tab();
		const detach = answer.openSink(opened.sink);
		return { tab: opened, detach };
	};
	return {
		page,
		store,
		mount,
		sent,
		state,
		attach,
		handler: mount.handler,
		token: (): string => store.current()?.token ?? "",
	};
}

describe("the page's stream", () => {
	test("the tree follows without the diff's token, and hears nothing a review wrote", async () => {
		const page = await harness();
		const tree = await page.attach("");
		const diff = await page.attach();

		const wrote = (await page.handler()(
			request("POST", "/api/comment", {
				token: page.token(),
				rev: "rev-1",
				comment: { rel: "a.ts", line: 1, side: "new", body: "hi" },
			}),
		)) as LoopbackReply;
		expect(wrote.result.status).toBe(200);
		// The missing token is a view, not a refusal: the tree holds the page open and is never sent
		// what the review's tabs read.
		expect(tree.tab.frames).toEqual([]);
		expect(diff.tab.frames).toHaveLength(1);
		// The method rule is still the page's, whoever asked.
		const post = (await page.handler()(request("POST", `/events?token=${page.token()}`, {}))) as LoopbackReply;
		expect(post.result.status).toBe(405);
	});

	test("the tree's tab keeps the page open when the diff's tab leaves — a switch is not a closure", async () => {
		const clock = timer();
		const abandoned: number[] = [];
		const page = await harness({ schedule: clock.arm, onAbandoned: () => abandoned.push(1) });
		const diff = await page.attach();
		const tree = await page.attach("");

		// The navigation that switches views: the diff's stream detaches and the tree's holds.
		diff.detach();
		expect(clock.armed).toEqual([120_000]);
		clock.fire();
		expect(abandoned).toEqual([]);

		// The tree leaving is the page leaving, and only then does the grace arm.
		tree.detach();
		expect(clock.armed).toEqual([120_000, 10_000]);
	});

	test("answers a stream the tab can attach to, and a detached tab stops being written to", async () => {
		const page = await harness();
		const opened = (await page.handler()(request("GET", `/events?token=${page.token()}`))) as LoopbackReply;
		expect(opened.result.status).toBe(200);
		expect(opened.result.headers["Content-Type"]).toContain("text/event-stream");
		const gone = tab();
		const kept = await page.attach();
		const detach = opened.openSink?.(gone.sink);
		if (detach === undefined) throw new Error("the stream answered no detach");
		detach();

		await page.handler()(
			request("POST", "/api/comment", {
				token: page.token(),
				rev: "rev-1",
				comment: { rel: "a.ts", line: 1, side: "new", body: "hi" },
			}),
		);
		// The tab that left is not written to again, and the one that stayed is told once.
		expect(gone.frames).toEqual([]);
		expect(kept.tab.frames).toHaveLength(1);
	});

	test("a landed write reaches every open tab, and a stale one warns them all", async () => {
		const page = await harness();
		const first = await page.attach();
		const second = await page.attach();

		const wrote = (await page.handler()(
			request("POST", "/api/comment", {
				token: page.token(),
				rev: "rev-1",
				comment: { rel: "a.ts", line: 1, side: "new", body: "hi" },
			}),
		)) as LoopbackReply;
		expect(wrote.result.status).toBe(200);
		// The writer's answer and the frame carry the same review, so a tab repaints from either.
		expect(first.tab.frames).toHaveLength(1);
		expect(second.tab.frames).toHaveLength(1);
		expect(frameOf(first.tab.frames[0])).toMatchObject({
			review: { comments: [expect.objectContaining({ body: "hi" })] },
		});

		// The tree moved: one tab writes against the diff it drew and is refused, and the news is
		// for both tabs rather than only for the one that found out.
		page.state.rev = "rev-2";
		const stale = (await page.handler()(
			request("POST", "/api/comment", {
				token: page.token(),
				rev: "rev-1",
				comment: { rel: "a.ts", line: 1, side: "new", body: "again" },
			}),
		)) as LoopbackReply;
		expect(stale.result.status).toBe(409);
		expect(frameOf(first.tab.frames[1])).toEqual({ moved: true });
		expect(frameOf(second.tab.frames[1])).toEqual({ moved: true });
	});

	test("retiring a token ends only that review's stream and leaves the page and tree alive", async () => {
		let next = 0;
		const page = await harness({ mint: () => `tok-${++next}` });
		const tree = await page.attach("");
		const old = await page.attach();
		const oldToken = page.token();
		page.store.open(comparisonOf("worktree"), "worktree");
		page.page.review?.retire(oldToken);

		expect(old.tab.closed).toEqual(["data: closed\n\n"]);
		expect(tree.tab.closed).toEqual([]);
		expect(tree.tab.frames).toEqual([]);
		const fresh = await page.attach();
		await page.handler()(
			request("POST", "/api/comment", {
				token: page.token(),
				rev: "rev-1",
				comment: { rel: "a.ts", line: 1, side: "new", body: "hi" },
			}),
		);
		expect(fresh.tab.frames).toHaveLength(1);
		expect(tree.tab.frames).toEqual([]);
	});

	test("a scope switch retires the replaced review's stream and leaves the tree's tab alone", async () => {
		let next = 0;
		const page = await harness({ mint: () => `tok-${++next}` });
		const tree = await page.attach("");
		const old = await page.attach();
		const switched = (await page.handler()(request("GET", "/review/new?scope=worktree"))) as LoopbackReply;
		expect(switched.result.status).toBe(200);
		expect(old.tab.closed).toEqual(["data: closed\n\n"]);
		expect(old.tab.frames).toEqual([]);
		expect(tree.tab.closed).toEqual([]);
		expect(tree.tab.frames).toEqual([]);
		expect(page.token()).toBe("tok-2");
	});

	test("a page nobody opens is abandoned when its first grace fires", async () => {
		const clock = timer();
		const abandoned: number[] = [];
		await harness({ schedule: clock.arm, onAbandoned: () => abandoned.push(1) });
		expect(clock.armed).toEqual([120_000]);
		clock.fire();
		expect(abandoned).toEqual([1]);
	});

	test("the last tab leaving arms the grace, and firing it ends the review", async () => {
		const clock = timer();
		const abandoned: number[] = [];
		const page = await harness({ schedule: clock.arm, onAbandoned: () => abandoned.push(1) });
		const opened = await page.attach();
		opened.detach();

		expect(clock.armed).toEqual([120_000, 10_000]);
		expect(abandoned).toEqual([]);
		clock.fire();
		expect(abandoned).toEqual([1]);
	});

	test("a tab that comes back inside the grace is not a departure", async () => {
		const clock = timer();
		const abandoned: number[] = [];
		const page = await harness({ schedule: clock.arm, onAbandoned: () => abandoned.push(1) });
		const first = await page.attach();
		first.detach();
		// A reload: the page attaches again before the grace runs out, and the drop stands down.
		await page.attach();

		expect(clock.cancel).toBe(2);
		clock.fire();
		expect(abandoned).toEqual([]);
	});

	test("closing ends the streams with a frame before it releases the prefix, and arms nothing", async () => {
		const clock = timer();
		const page = await harness({ schedule: clock.arm, onAbandoned: () => {} });
		const opened = await page.attach();

		await page.page.close();

		// The reader is told why the page stopped updating, rather than finding the socket gone.
		expect(opened.tab.closed).toEqual(["data: closed\n\n"]);
		// One close gives back the one prefix the page holds.
		expect(page.mount.releases()).toBe(1);
		// The mount's first grace was stood down by the attach; closing arms no new grace.
		expect(clock.armed).toEqual([120_000]);
	});
});
