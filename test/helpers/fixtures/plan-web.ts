/**
 * The plan web review's fixtures: the plan and its data island, a recording router
 * context, the client-source extractors and the fake element builder a fragment's
 * document rule is driven through, and the session harness the suites that open a real
 * listener share.
 *
 * A review session owns a loopback socket, so `reviewSuite()` hands out `start` and
 * `startWithStore` — the same start, plus the store handles a case drives by hand — and
 * closes whatever they opened after every test.
 */

import { afterEach, expect } from "bun:test";
import type { RepeatTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { testMountSource } from "../serve.ts";
import { LEDGER_SCHEMA, type PlanNote, renderLedger } from "@gavin-hu/pi-bytefly/extensions/plan/ledger.ts";
import type { PlacedNote } from "@gavin-hu/pi-bytefly/extensions/plan/doc/notes.ts";
import { withPlanNotes } from "@gavin-hu/pi-bytefly/extensions/plan/plan-note.ts";
import type { PlanStore, StoredPlan } from "@gavin-hu/pi-bytefly/extensions/plan/plans.ts";
import { REVIEW_CLIENT_JS, REVIEW_MODULE_FILES } from "@gavin-hu/pi-bytefly/extensions/plan/web/web-client.ts";
import { WEB_OUTLINE_JS } from "@gavin-hu/pi-bytefly/extensions/plan/web/web-outline.ts";
import { renderReviewPage, type ReviewPageData } from "@gavin-hu/pi-bytefly/extensions/plan/web/web-page.ts";
import {
	handleReviewRequest,
	type ReviewContext,
	type SaveResult,
} from "@gavin-hu/pi-bytefly/extensions/plan/web/web-router.ts";
import type { LoopbackRequest, ServeResponse } from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import {
	createPlanWebReview,
	type PlanReviewOptions,
	type PlanReviewSession,
	type PlanWebReviewDeps,
} from "@gavin-hu/pi-bytefly/extensions/plan/web.ts";

/**
 * One note as the island carries it: the record, and the line the plan places it under.
 *
 * The page never invents a placement — `doc/notes.ts` derives it — so a fixture states both halves,
 * which is also what makes "a note whose words moved" a case a suite can set up by hand.
 */
export function reviewNote(line: number, text: string, extra: Partial<PlanNote> = {}): PlacedNote {
	return {
		note: { at: "2026-12-09T10:00:00.000Z", section: "context", text, ...extra },
		line,
	};
}

/**
 * One note as a request carries it: the record alone.
 *
 * A placement is the server's to derive, so a page never posts a line — which is also why a case can
 * post a note about a section the fixture page does not draw.
 */
export function postedNote(section: string, text: string, extra: Partial<PlanNote> = {}): PlanNote {
	return { at: "2026-12-09T10:00:00.000Z", section, text, ...extra };
}
export const PATH = "~/.pi/agent/plans/a1f9c02/2026-10-14-1600-demo.md";
const RELATIVE = "~/.pi/agent/plans/a1f9c02/2026-10-14-1600-demo.md";

interface ReviewIsland {
	title: string;
	token: string;
	role: "owner" | "viewer";
	/** Digest of the plan text the page rendered, which keys a tab's draft. */
	rev: string;
	canApprove: boolean;
	notes: PlacedNote[];
	steps: { done: number; total: number };
	outline: Array<{ id: string; line: number; level: number; text: string; changed?: boolean; removed?: number }>;
	/** Absolute start lines of the blocks that are new or edited since the previous review. */
	changed?: number[];
	/** Whether the baseline carried block digests, so `changed` means something. */
	blockMarks?: boolean;
	code: Record<string, string[]>;
	limits: { notes: number; note: number; quote: number };
	blocks: Array<{ start: number; lines: string[] }>;
}

export function islandOf(html: string): ReviewIsland {
	const match = /<script type="application\/json" id="review-data">([\s\S]*?)<\/script>/.exec(html);
	if (!match) throw new Error("review data island missing");
	return JSON.parse(match[1] ?? "") as ReviewIsland;
}

export const HOST = { host: "127.0.0.1:1234" };

/**
 * The revision a served page carries: what a tab posts back with its write.
 *
 * A case that wants the stale case reads this *before* the plan changes, then posts the
 * value it read — which is exactly what a tab left open does.
 */
export async function servedRev(url: string): Promise<string> {
	return islandOf(await (await fetch(url)).text()).rev;
}

const PAGE_DATA: ReviewPageData = {
	base: "",
	title: "T",
	path: PATH,
	round: 0,
	blocks: [{ start: 0, end: 0, kind: "paragraph", lines: ["hello"] }],
	notes: [],
	outline: [],
	promise: [],
	proof: { run: 0, judged: 0 },
	steps: { done: 0, total: 0 },
	code: {},
	limits: { notes: 200, note: 2000, quote: 500 },
	canApprove: true,
	approval: { steps: 2, setsGoal: true },
	role: "owner",
	token: "tok",
	rev: "rev-1",
};

/** A router context that records its callbacks and can fail a save on demand. */
export function router(overrides: Partial<ReviewContext> = {}) {
	const saved: PlanNote[][] = [];
	const drafted: PlanNote[] = [];
	const approved: PlanNote[][] = [];
	const ownerSaves: PlanNote[][] = [];
	const cancelled: number[] = [];
	let nextSave: SaveResult = { ok: true, rev: "rev-1" };
	const ctx: ReviewContext = {
		caller: (token) => (token === "tok" ? { role: "owner" } : undefined),
		canApprove: () => true,
		page: async () => PAGE_DATA,
		save: async (notes) => {
			saved.push([...notes]);
			return nextSave;
		},
		// A draft takes the same door a save does and settles nothing, so a double records it where a
		// case can see it, without the callbacks a settled round would fire.
		draft: async (note) => {
			drafted.push(note);
			return nextSave;
		},
		onAnswer: (answer, notes) => {
			if (answer === "saved") ownerSaves.push(notes);
			else if (answer === "approved") approved.push(notes);
			else cancelled.push(1);
		},
		// A chain the route can answer without a store: the page's history is a read, and a case that
		// cares what it holds overrides it.
		revisions: async () => ({ revs: [] }),
		revision: async () => undefined,
		...overrides,
	};
	return {
		ctx,
		saved,
		drafted,
		approved,
		ownerSaves,
		cancelled,
		setSave: (result: SaveResult) => {
			nextSave = result;
		},
	};
}

export const get = (url: string) => handleReviewRequest(router().ctx, "GET", url, HOST);
/**
 * One POST the way the page makes it: every body-taking route is sent JSON.
 *
 * A page always names the revision it rendered, so this adds one to a JSON body — a case
 * about a stale save passes its own, and the case about a body naming none calls the router
 * directly.
 */
export const post = (ctx: ReviewContext, url: string, body = "", rev = "0123456789ab") => {
	// A case may pass a body that is not JSON at all, to prove the router refuses it: that body
	// is sent exactly as given.
	const named = (() => {
		if (body === "" || rev === "") return undefined;
		try {
			return { ...(JSON.parse(body) as object), rev };
		} catch {
			return undefined;
		}
	})();
	return handleReviewRequest(
		ctx,
		"POST",
		url,
		{ ...HOST, "content-type": "application/json" },
		named === undefined ? body : JSON.stringify(named),
	);
};

/**
 * The router call a mount makes: the request's own values, peer address included.
 *
 * A mount hands the review one request object, so a suite that stands in for the server
 * spreads it the same way instead of restating the five fields and forgetting the sixth.
 */
export function reviewAt(request: LoopbackRequest, ctx: ReviewContext): Promise<ServeResponse> {
	return handleReviewRequest(ctx, request.method, request.url, request.headers, request.body);
}

export function reviewPage(overrides: Partial<ReviewPageData> = {}): string {
	return renderReviewPage({
		base: "",
		title: "Add rate limiting",
		path: "~/.pi/agent/plans/repo-key/add-rate-limiting.md",
		round: 0,
		blocks: [{ start: 0, end: 0, kind: "heading", lines: ["# Add rate limiting"] }],
		promise: [],
		proof: { run: 0, judged: 0 },
		notes: [],
		outline: [{ id: "s-0", line: 0, level: 1, text: "Add rate limiting" }],
		steps: { done: 0, total: 0 },
		code: {},
		limits: { notes: 200, note: 2000, quote: 500 },
		canApprove: true,
		approval: { steps: 2, setsGoal: true },
		role: "owner",
		token: "secret-token",
		rev: "rev-1",
		...overrides,
	});
}

const REVIEW_ORIGIN = "http://127.0.0.1:1234/?token=t";

/**
 * The source of one function in the served client, from its `function name(` to
 * its closing brace. The page is one script, so a test that inspects one function
 * slices it here instead of keeping a regex per arity.
 */
export function clientFunction(name: string): string {
	// The page is a module now, so a helper it calls may live in its own body or in the kit it
	// imports: the kit's files are served beside it and are the same text a browser evaluates.
	for (const source of [REVIEW_CLIENT_JS, ...Object.values(REVIEW_MODULE_FILES)]) {
		const start = source.indexOf(`function ${name}(`);
		if (start < 0) continue;
		const end = source.indexOf("\n  }", start);
		if (end >= 0) return source.slice(start, end + 4);
	}
	return "";
}

/**
 * The `safeHref` the page actually ships, evaluated out of the client source: a
 * string assertion cannot tell a fixed rule from a broken one.
 */
function shippedSafeHref(): (url: string, base: string) => string | null {
	return new Function(`${clientFunction("safeHref")}\nreturn safeHref;`)() as (
		url: string,
		base: string,
	) => string | null;
}

/** What a client fragment's fake element answers: the members the client's rules read. */
interface FakeClientNode {
	tag: string;
	className: string;
	textContent: string | null;
	hidden: boolean;
	href: string;
	title: string;
	id: string;
	children: FakeClientNode[];
	attributes: Map<string, string>;
	setAttribute(name: string, value: string): void;
	getAttribute(name: string): string | null;
	removeAttribute(name: string): void;
	appendChild(child: FakeClientNode): void;
	replaceChildren(): void;
	querySelector(selector: string): FakeClientNode | null;
	querySelectorAll(selector: string): FakeClientNode[];
	addEventListener(type: string, listener: () => void): void;
	/** Fire the click listeners the fragment attached, the way a page's own click would. */
	click(): void;
}

/**
 * A fake `el` for a client fragment, recording what it built and every attribute set.
 *
 * A fragment's rule is a document rule — the outline reads the reader's section mark off the
 * list it is about to replace — so the fake answers `querySelector` the way a page does:
 * descendants, first match, for the one attribute selector a suite asks about.
 */
export function fakeClientDom(): {
	/** What `build` was asked for, in order, for the assertion about the document it describes. */
	made: Array<{ tag: string; className: string }>;
	build(tag: string, className?: string): FakeClientNode;
	/** The id of the link the list marks as the reader's section, or `""` for none. */
	markedId(list: FakeClientNode): string;
} {
	const made: Array<{ tag: string; className: string }> = [];
	/** The click listeners each node attached, keyed by node: the fake's only event surface. */
	const clickers = new Map<FakeClientNode, Array<() => void>>();
	const marked = (node: FakeClientNode): FakeClientNode | null => {
		for (const child of node.children) {
			if (child.getAttribute("aria-current") !== null) return child;
			const inside = marked(child);
			if (inside) return inside;
		}
		return null;
	};
	const build = (tag: string, className?: string): FakeClientNode => {
		const node: FakeClientNode = {
			tag,
			className: className ?? "",
			textContent: null,
			hidden: false,
			href: "",
			title: "",
			id: "",
			children: [],
			attributes: new Map<string, string>(),
			setAttribute(name, value) {
				node.attributes.set(name, value);
			},
			getAttribute(name) {
				return node.attributes.get(name) ?? null;
			},
			removeAttribute(name) {
				node.attributes.delete(name);
			},
			appendChild(child) {
				node.children.push(child);
			},
			replaceChildren() {
				node.children = [];
			},
			querySelector(selector) {
				return selector === "[aria-current]" ? marked(node) : null;
			},
			querySelectorAll(selector) {
				const found: FakeClientNode[] = [];
				const walk = (at: FakeClientNode): void => {
					for (const child of at.children) {
						if (child.tag === selector) found.push(child);
						walk(child);
					}
				};
				walk(node);
				return found;
			},
			addEventListener(_type, listener) {
				const attached = clickers.get(node) ?? [];
				attached.push(listener);
				clickers.set(node, attached);
			},
			click() {
				for (const listener of clickers.get(node) ?? []) listener();
			},
		};
		made.push({ tag, className: node.className });
		return node;
	};
	return { made, build, markedId: (list) => marked(list)?.getAttribute("data-id") ?? "" };
}

/**
 * The shipped `renderOutline`, evaluated out of the fragment's source with a fake builder.
 *
 * The fragment is a `String.raw` string no compiler sees, and its body reaches `el` as a
 * free name, so a suite drives the source rather than the typed import — the same thing the
 * page does, minus the browser.
 */
export function shippedRenderOutline(): ReturnType<typeof fakeClientDom> & {
	renderOutline: typeof import("@gavin-hu/pi-bytefly/extensions/plan/web/web-outline.ts").renderOutline;
} {
	const dom = fakeClientDom();
	const runtime = new Function("el", `${WEB_OUTLINE_JS}\nreturn { renderOutline: renderOutline };`)(dom.build) as {
		renderOutline: typeof import("@gavin-hu/pi-bytefly/extensions/plan/web/web-outline.ts").renderOutline;
	};
	return { ...dom, renderOutline: runtime.renderOutline };
}

export const linkFor = (url: string): string | null => shippedSafeHref()(url, REVIEW_ORIGIN);

/** Read the next `data:` frame from an event stream, decoded. */
export async function nextFrame(body: ReadableStream<Uint8Array> | null | undefined): Promise<string> {
	if (!body) throw new Error("no stream body");
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let text = "";
	for (let read = 0; read < 40; read++) {
		const { value, done } = await reader.read();
		if (done) break;
		text += decoder.decode(value, { stream: true });
		const line = /^data: (.*)$/m.exec(text)?.[1];
		if (line !== undefined) {
			await reader.cancel();
			return line;
		}
	}
	await reader.cancel();
	return text;
}

/** A repeating timer a test fires by hand, so a poll tick is never a race. */
export function manualTick() {
	let fire: (() => void) | undefined;
	let stopped = false;
	const tick: RepeatTimer = (_ms, fn) => {
		fire = fn;
		return () => {
			stopped = true;
			fire = undefined;
		};
	};
	return {
		tick,
		fire: () => fire?.(),
		stopped: () => stopped,
		armed: () => fire !== undefined,
	};
}

/**
 * A plan file with the ledger a real one carries.
 *
 * The fixtures below write fragments of markdown, and since #1545 a plan file is a body *and* a ledger:
 * a save refuses a file with no machine half, because a note is a record rather than a quote in the
 * prose. Sealing here keeps every case written against a fragment meaningful.
 */
function sealed(text: string): string {
	const bare = text.replace(/\n*<!-- __PLAN_LEDGER__[\s\S]*-->\s*$/, "");
	return `${bare}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [] })}`;
}

function stored(content: string): StoredPlan {
	return { path: PATH, relativePath: RELATIVE, content, bytes: Buffer.byteLength(content, "utf-8") };
}

/** An in-memory plan store, so the session tests never touch the filesystem. */
function fakeStore(initial: string) {
	let content = sealed(initial);
	let gone = false;
	const store = {
		read: async (): Promise<StoredPlan | undefined> => (gone ? undefined : stored(content)),
		saveFeedback: async (_cwd: string, _path: string, notes: readonly PlanNote[]): Promise<StoredPlan> => {
			content = withPlanNotes(content, notes);
			return stored(content);
		},
	} as unknown as PlanStore;
	return {
		store,
		content: () => content,
		/** Rewrite the plan as another writer would, without announcing anything. */
		rewrite: (next: string) => {
			content = sealed(next);
		},
		/** Treat the plan as deleted, as a reader would see it. */
		remove: () => {
			gone = true;
		},
	};
}

/**
 * The session harness: a review served on an in-memory store, and the same review
 * with its store's writer and remover handed back, so the poll tests can play
 * another process. Both are closed after the test that opened them.
 */
export function reviewSuite() {
	const reviews: ReturnType<typeof createPlanWebReview>[] = [];

	afterEach(async () => {
		await Promise.all(reviews.map((review) => review.closeAll()));
		reviews.length = 0;
	});

	async function start(
		content = "# Plan\n\n- [ ] step\n",
		options: PlanReviewOptions = {},
		deps: Partial<PlanWebReviewDeps> = {},
	): Promise<PlanReviewSession> {
		const { store } = fakeStore(content);
		const opened: string[] = [];
		const review = createPlanWebReview(store, {
			open: (url) => opened.push(url),
			token: () => "tok",
			mount: testMountSource(),
			session: () => "s1",
			...deps,
		});
		reviews.push(review);
		const started = await review.start("/repo", stored(sealed(content)), options);
		// The seam answers a union; this fixture keeps its own contract of a session or a throw, so a
		// refusal becomes a rejection with serve's own reason rather than a fixed sentence.
		if (started.kind === "refused") throw new Error(started.reason);
		const session = started.session;
		expect(opened).toEqual([session.url]);
		expect(session.url).toContain("token=tok");
		return session;
	}

	/**
	 * One plan on an in-memory store, with the deps that serve it.
	 *
	 * A suite that stands something in front of the review — the lazy proxy — starts the page through
	 * that seam rather than beside it, so the store and the deps that reach a socket are handed out
	 * instead of spent inside `startWithStore`.
	 */
	function parts(plan = "# Plan\n- [ ] one\n- [ ] two\n") {
		const { store, content, rewrite, remove } = fakeStore(plan);
		const deps: PlanWebReviewDeps = {
			open: () => {},
			token: () => "tok",
			mount: testMountSource(),
			session: () => "s1",
		};
		return { store, deps, plan: stored(sealed(content())), content, rewrite, remove };
	}

	/** A started review plus the store handles its own start would hide: drive one plan twice. */
	async function startWithStore(
		deps: Partial<PlanWebReviewDeps> = {},
		options: PlanReviewOptions = {},
		plan = "# Plan\n- [ ] one\n- [ ] two\n",
	) {
		const made = parts(plan);
		const review = createPlanWebReview(made.store, { ...made.deps, ...deps });
		reviews.push(review);
		const started = await review.start("/repo", made.plan, options);
		if (started.kind === "refused") throw new Error(started.reason);
		const { session } = started;
		return {
			review,
			session,
			plan: made.plan,
			content: made.content,
			store: made.store,
			rewrite: made.rewrite,
			remove: made.remove,
		};
	}

	return { start, startWithStore, parts };
}

/** One review route, on the page's own mount: `…/plan/<id>/api/feedback?token=…`. */
const at = (session: PlanReviewSession, path: string): string => {
	const url = new URL(session.url);
	return `${url.origin}${url.pathname.replace(/\/+$/, "")}${path}${url.search}`;
};

export const feedbackUrl = (session: PlanReviewSession) => at(session, "/api/feedback");
export const approveUrl = (session: PlanReviewSession) => at(session, "/api/approve");
export const cancelUrl = (session: PlanReviewSession) => at(session, "/api/cancel");
export const eventsUrl = (session: PlanReviewSession) => at(session, "/events");

/**
 * One JSON post from the page's own buttons, which is what the client sends.
 *
 * The body carries the revision the served page renders, read from that page: a case that
 * wants a stale save says so with `rev`, and everything else posts what a real tab does.
 */
export async function pagePost(
	session: PlanReviewSession,
	path: string,
	payload: Record<string, unknown> = {},
	rev?: string,
): Promise<Response> {
	const page = await fetch(session.url).then(
		(response) => (response.ok ? response.text() : ""),
		() => "",
	);
	const named = rev ?? (page.includes('id="review-data"') ? islandOf(page).rev : undefined);
	return fetch(at(session, path), {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(named === undefined ? payload : { ...payload, rev: named }),
	});
}
