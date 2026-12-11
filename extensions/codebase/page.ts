/**
 * The codebase page: one mount, one stream, one lifetime.
 *
 * The tree and the diff used to be two pages on the session's socket — two prefixes, two stream
 * registries, two ways to end. They are one page now: `/codebase` is the address, the tree owns the
 * root and the diff owns `review`, and a single registry carries both views' frames on one stream.
 *
 * **The lifetime is the page's, not a view's.** A static page had no abandonment signal, which is
 * why the tree used to stop after a mount-level idle grace; with a stream per page, the registry's
 * grace is that signal, and it is the one the diff already used. A reload fits inside it and a
 * closed tab ends the page.
 *
 * **The old prefixes still land.** `/files` and `/review` are mounted as translators that answer
 * `302` to the one page, keeping the query — and so the review's token — because moving a URL means
 * the old one keeps working, not that a person's scrollback rots. They are released with the page.
 */

import { realpathSync } from "node:fs";
import { type ArmTimer, defaultTimer } from "../../lib/host/timer.ts";
import type { PageHolder } from "./doors/browse.ts";
import {
	eventHeaders,
	jsonError,
	jsonHeaders,
	type LoopbackHandler,
	type LoopbackReply,
	type LoopbackRequest,
	type MountOutcome,
	type MountSource,
	parseRequestUrl,
	redirectResponse,
} from "../../lib/surface/http/index.ts";
import { tokenMatches } from "../../lib/surface/http/token.ts";
import { createStreams, type StreamRegistry } from "../../lib/surface/stream/server.ts";
import { LIVE_MAX_CLIENTS } from "./config/browse.ts";
import { BROWSE, clientHref, CODEBASE, REVIEW, viewHref, type View } from "./shell/views.ts";
import { createFileIndex } from "./tree/files.ts";
import type { GitDiffProvider, GitStatusProvider } from "./diff/repo.ts";
import type { ReviewComment, ReviewStore } from "./comment/store.ts";
import type { ReviewScope } from "./diff/scope.ts";
import { createReviewHandler } from "./transport/review/router.ts";
import { newHref } from "./transport/review/links.ts";
import type { ReviewCurrent } from "./transport/review/current.ts";
import { handleRequest, type ServeContext } from "./transport/browse/router.ts";
import { createLiveStatus } from "./transport/browse/live.ts";
import { createPageHandler, EVENTS_PATH, type BrowseRoute } from "./transport/router.ts";
import type { ServeConfig } from "./config/browse.ts";

/** How long the page may be gone before it ends; the diff's grace, which the tree now shares. */
export const PAGE_GRACE_MS = 1500;

/** Largest request body the page accepts: the diff's writes are the only ones. */
const MAX_BODY_BYTES = 256 * 1024;

/** The readers a root has, swapped together when the page follows the session to another one. */
export interface PageReaders {
	git?: GitStatusProvider;
	diff?: GitDiffProvider;
}

/** The diff's half of the page: its state, which outlives one mount, and its reader. */
export interface ReviewPart {
	store: ReviewStore;
	current: ReviewCurrent;
	/** Told after a send, so the session reads the comments at its next turn. */
	onSent?: (sent: ReadonlyArray<ReviewComment>, id: string) => void;
}

/** A running page. */
export interface Page extends PageReaders {
	/** The address to open: the tree's root, or the diff's comparison when one is open. */
	url: string;
	base: string;
	port: number;
	/** `http://127.0.0.1:<port>`, the session's one origin. */
	origin: string;
	readonly root: string;
	/** The diff, when this page serves one. */
	review?: {
		store: ReviewStore;
		current: ReviewCurrent;
		scope(): ReviewScope | undefined;
		snapshot(): ReturnType<ReviewCurrent["snapshot"]>;
		close(): Promise<void>;
	};
	/**
	 * Serve `root` from the same address instead, and tell every open page: the tree reloads onto
	 * it, and the diff's next read follows. Throws when `root` cannot be resolved.
	 */
	reroot(root: string, readers?: PageReaders): void;
	/** Release every prefix this page holds; idempotent. */
	close(): Promise<void>;
}

export type PageOutcome = { kind: "served"; page: Page } | { kind: "refused"; reason: string };

export interface PageOptions {
	root: string;
	/** The tree's config; omitted, the holder reads it from `cwd`. */
	config?: ServeConfig;
	/** The directory a page with no config reads its one from. */
	cwd?: string;
	mount: MountSource;
	/** The Pi session asking, so the prefixes land on this session's socket. */
	session: string;
	git?: GitStatusProvider;
	diff?: GitDiffProvider;
	/** The diff's state; omitted, the page is the tree alone. */
	/**
	 * The diff's state, read when a request needs it: the page may be opened by `/browse` first and
	 * serve a review later, and one page serving both is the whole point of the address.
	 */
	review?: () => ReviewPart | undefined;
	/** The page is over because its last tab went; the session ends it through this. */
	onAbandoned?: () => void;
	/** The timer the grace is armed on. */
	schedule?: ArmTimer;
	/** How long the page may be gone before it ends; `PAGE_GRACE_MS` by default. */
	dropGraceMs?: number;
	/** Override the tree's router (tests). */
	handler?: BrowseRoute;
	/** The holder this page belongs to, so a diff that closes does it through one close. */
	page?: PageHolder;
}

/** A view's path inside the page, so no caller joins a prefix by hand. */
function href(view: View, rest = ""): string {
	return viewHref(view, rest);
}

/** The page's one stream, at the page's own address: an old prefix's `/events` lands here. */
const PAGE_EVENTS = `${CODEBASE.prefix}${EVENTS_PATH}`;

/**
 * Where an old address lands: the same path translated under the page, and nothing dropped.
 *
 * Three things move, and each to an address the page **actually answers off**: the tree's file page
 * stays `/view/` (the page serves it, so the alias keeps the segment), the stream moves to the
 * page's own `/events`, and a view's script is served from the page that owns it — the diff's from
 * inside its namespace, because the page is that drawing's base. Everything else, the query
 * included, is carried across verbatim, which is what keeps a review's token working.
 *
 * The first cut of this table translated `/view/` to `/file/`, a script to a name nothing served,
 * and both streams to a bare `/events`; each `Location` was asserted and never followed, so three
 * aliases shipped landing on a 404. Those cases now assert where each one lands.
 */
function translated(view: View, rest: string): string {
	const path = rest.replace(/^\/+/, "").replace(/\/+$/, "");
	if (path === "events") return PAGE_EVENTS;
	if (view.id === BROWSE.id) {
		if (path === "app.js") return clientHref(BROWSE);
		return href(BROWSE, path);
	}
	if (path === "new" || path === "new/") return href(REVIEW);
	if (path === "client.js") return `${href(REVIEW)}${REVIEW.client}`;
	return href(REVIEW, path);
}

/** The handler an old prefix mounts: translate the path, then say where it went. */
function aliasFor(view: View): LoopbackHandler {
	return (request: LoopbackRequest): LoopbackReply => {
		const parsed = parseRequestUrl(request.url);
		if (parsed === undefined) return { result: jsonError(400, "Malformed request URL.") };
		// `serve` has already stripped the mount prefix: the path here is the old address's own.
		const rest = parsed.pathname;
		const query = parsed.search.toString();
		const target = `${translated(view, rest)}${query === "" ? "" : `?${query}`}`;
		return { result: redirectResponse(302, target) };
	};
}

/**
 * Open the page, or say why the session's server has no place for it.
 *
 * Refusals are honest all the way down: a prefix the socket already serves refuses the page, and a
 * page whose second alias cannot be mounted releases the first rather than serving half of itself.
 */
export async function openPage(options: PageOptions): Promise<PageOutcome> {
	if (options.config === undefined) throw new Error("a page needs its config, or the holder must fill it");
	const { config } = options;
	let current: { root: string } & PageReaders = {
		root: realpathSync.native(options.root),
		git: options.git,
		diff: options.diff,
	};
	const gitReader: GitStatusProvider = () => current.git?.() ?? Promise.resolve(undefined);
	const diffReader: GitDiffProvider = {
		list: (mode) => current.diff?.list(mode) ?? Promise.resolve(undefined),
	};
	let requests = 0;
	const status = config.live
		? createLiveStatus({
				git: gitReader,
				diff: config.gitDiff ? diffReader : undefined,
				startedAt: Date.now(),
				requests: () => requests,
			})
		: undefined;
	let closed = false;
	// One registry for the page: both views' frames ride it, so the grace and the cadence are one
	// answer to "is anybody reading", and the last tab leaving ends the page and not a view of it.
	const streams: StreamRegistry = createStreams({
		lifetime: () => true,
		graceMs: options.dropGraceMs ?? PAGE_GRACE_MS,
		schedule: options.schedule ?? defaultTimer,
		settled: () => closed,
		...(options.onAbandoned === undefined ? {} : { onAbandoned: options.onAbandoned }),
		...(status === undefined
			? {}
			: {
					tick: {
						intervalMs: config.liveIntervalMs,
						event: "status",
						frame: async () => JSON.stringify(await status.snapshot()),
					},
				}),
	});
	const context: ServeContext = {
		root: current.root,
		base: href(BROWSE),
		config,
		git: gitReader,
		diff: diffReader,
		index: createFileIndex(current.root, config.maxIndexEntries),
		live: status,
	};
	const reviewPart = (): ReviewPart | undefined => options.review?.();
	/** The diff's handler, built once per state: a page that gains a review gains it here. */
	let reviewHandler: LoopbackHandler | undefined;
	let builtFor: ReviewPart | undefined;
	const diff: LoopbackHandler = (request) => {
		const part = reviewPart();
		if (part === undefined) return { result: jsonError(404, "This page serves no review yet — run /review.") };
		if (reviewHandler === undefined || builtFor !== part) {
			builtFor = part;
			reviewHandler = createReviewHandler({
				store: part.store,
				current: part.current,
				base: href(REVIEW),
				streams,
				notify: {
					review: (review) => streams.broadcast(JSON.stringify({ review }), { event: "review" }),
					moved: () => streams.broadcast(JSON.stringify({ moved: true }), { event: "moved" }),
				},
				...(part.onSent === undefined ? {} : { onSent: part.onSent }),
			});
		}
		return reviewHandler(request);
	};
	const tree: BrowseRoute =
		options.handler ??
		((method: string, url: string, headers: Record<string, string | string[] | undefined>) =>
			handleRequest(context, method, url, headers));
	const events = (request: LoopbackRequest): LoopbackReply => {
		// A HEAD asks for the head alone — the same allowance the pages' other routes make — and a
		// stream's head is its headers, with no body to hang.
		const head = request.method.toUpperCase() === "HEAD";
		if (!head && request.method.toUpperCase() !== "GET") {
			return {
				result: { ...jsonError(405, "Use GET to follow this page."), headers: { ...jsonHeaders(), Allow: "GET" } },
			};
		}
		// A page with nothing to say serves no stream: the tree's own route answered that when live
		// status was off, and a page serving a diff still has the diff's frames to write.
		if (status === undefined && reviewPart() === undefined) {
			return { result: jsonError(404, "Live status is not available.") };
		}
		// The cap is checked before the head is written: `204` is the one status an event source
		// does not reconnect after, so a page past it goes quiet instead of retrying.
		if (streams.size() >= LIVE_MAX_CLIENTS) {
			return { result: { status: 204, headers: { "Cache-Control": "no-store" }, body: "" } };
		}
		const parsed = parseRequestUrl(request.url);
		const token = parsed?.search.get("token") ?? "";
		const page = reviewPart()?.store.current();
		// A page serving a review is the review's: a subscriber without its token learns nothing,
		// which is the rule the diff's own stream had. Without a review, anybody local may watch
		// the status frames a tree page draws.
		if (page !== undefined && !tokenMatches(page.token, token)) {
			return { result: jsonError(403, "Invalid or missing token.") };
		}
		const record = page === undefined ? { key: BROWSE.id } : { key: REVIEW.id, token: page.token };
		if (head) return { result: { status: 200, headers: eventHeaders(), body: "" } };
		return {
			result: { status: 200, headers: eventHeaders(), body: "", stream: true },
			openSink: (sink) => {
				streams.add(sink, record);
				return () => streams.remove(sink);
			},
		};
	};
	const counted: LoopbackHandler = (request) => {
		requests += 1;
		return handler(request);
	};
	const handler = createPageHandler({
		browse: async (method, url, headers) => {
			try {
				return await tree(method, url, headers);
			} catch {
				return { status: 500, headers: {}, body: "Internal error" };
			}
		},
		review: diff,
		events,
	});

	const mounted: MountOutcome = await options.mount({
		session: options.session,
		prefix: CODEBASE.prefix,
		handler: counted,
		maxBodyBytes: MAX_BODY_BYTES,
	});
	if (mounted.kind === "refused") return { kind: "refused", reason: mounted.reason };
	const released: Array<() => Promise<void>> = [() => mounted.mount.release()];
	for (const view of [BROWSE, REVIEW]) {
		const alias = await options.mount({ session: options.session, prefix: view.legacy, handler: aliasFor(view) });
		if (alias.kind === "refused") {
			for (const release of released) await release();
			return { kind: "refused", reason: alias.reason };
		}
		released.push(() => alias.mount.release());
	}
	const origin = mounted.mount.origin;
	/** End every prefix this page holds, once: the one close both views and the session share. */
	const closeAll = async (): Promise<void> => {
		if (closed) return;
		closed = true;
		streams.cancelDrop();
		// A page serving a review is told why it stopped, because its client paints that word; a
		// tree page has nothing to paint and is simply ended, which is what its own stop always did.
		if (reviewPart() === undefined) streams.end();
		else streams.end("closed");
		streams.clear();
		for (const release of released) await release();
	};
	return {
		kind: "served",
		page: {
			base: CODEBASE.prefix,
			port: mounted.mount.port,
			origin,
			get root() {
				return current.root;
			},
			get url() {
				const open = reviewPart()?.store.current();
				if (open === undefined) return `${origin}${href(BROWSE)}/`;
				// The comparison rides the address, so a tab opened from it lands on this page rather
				// than asking for the default pair — which a page reads as a scope change. The link is
				// already the page's own, because the diff's links are built from `viewHref`.
				return `${origin}${newHref(open.scope, open.preset)}`;
			},
			...(reviewPart() === undefined
				? {}
				: {
						review: {
							store: reviewPart()?.store as ReviewStore,
							current: reviewPart()?.current as ReviewCurrent,
							scope: () => reviewPart()?.store.current()?.scope,
							snapshot: () => (reviewPart()?.current as ReviewCurrent).snapshot(),
							close: async () => {
								if (options.page === undefined) {
									await closeAll();
									return;
								}
								await options.page.release();
							},
						},
					}),
			get git() {
				return current.git;
			},
			get diff() {
				return current.diff;
			},
			reroot(next, readers = {}) {
				const resolved = realpathSync.native(next);
				current = { root: resolved, git: readers.git, diff: readers.diff };
				context.root = resolved;
				context.index = createFileIndex(resolved, config.maxIndexEntries);
				streams.broadcast(JSON.stringify({ root: resolved }), { event: "moved" });
			},
			close: closeAll,
		},
	};
}

/**
 * A session's page, as both doors name it: the type only, because the entry may not load this
 * module to register a command. The holder itself is made by the tree's door.
 */
export type { PageHolder } from "./doors/browse.ts";
