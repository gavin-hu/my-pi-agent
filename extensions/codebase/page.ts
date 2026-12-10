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
import { BROWSE, clientHref, CODEBASE, REVIEW, viewHref, type View } from "./shell/views.ts";
import { createFileIndex } from "./tree/files.ts";
import type { GitDiffProvider, GitStatusProvider } from "./diff/repo.ts";
import type { ReviewComment, ReviewStore } from "./comment/store.ts";
import type { ReviewScope } from "./diff/scope.ts";
import { createReviewHandler } from "./transport/review/router.ts";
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
	readonly root: string;
	/** The diff, when this page serves one. */
	review?: { store: ReviewStore; current: ReviewCurrent; scope(): ReviewScope | undefined };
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
	config: ServeConfig;
	mount: MountSource;
	/** The Pi session asking, so the prefixes land on this session's socket. */
	session: string;
	git?: GitStatusProvider;
	diff?: GitDiffProvider;
	/** The diff's state; omitted, the page is the tree alone. */
	review?: ReviewPart;
	/** The page is over because its last tab went; the session ends it through this. */
	onAbandoned?: () => void;
	/** The timer the grace is armed on. */
	schedule?: ArmTimer;
	/** How long the page may be gone before it ends; `PAGE_GRACE_MS` by default. */
	dropGraceMs?: number;
	/** Override the tree's router (tests). */
	handler?: BrowseRoute;
}

/** A view's path inside the page, so no caller joins a prefix by hand. */
function href(view: View, rest = ""): string {
	return viewHref(view, rest);
}

/**
 * Where an old address lands: the same path translated under the page, and nothing dropped.
 *
 * The translations are the two renames this card makes — the tree's file page and the page's
 * scripts — plus the diff's bare `/new`, which is the page itself. Everything else, the query
 * included, is carried across verbatim, which is what keeps a review's token working.
 */
function translated(view: View, rest: string): string {
	const path = rest.replace(/^\/+/, "").replace(/\/+$/, "");
	if (view.id === BROWSE.id) {
		if (path === "app.js") return clientHref(BROWSE);
		if (path.startsWith("view/")) return href(BROWSE, `file/${path.slice("view/".length)}`);
		if (path.startsWith("browse/")) return href(BROWSE, path);
		if (path === "events") return EVENTS_PATH;
		return href(BROWSE, path);
	}
	if (path === "new" || path === "new/") return href(REVIEW);
	if (path === "client.js") return clientHref(REVIEW);
	if (path === "events") return EVENTS_PATH;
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
	const part = options.review;
	const reviewHandler =
		part === undefined
			? undefined
			: createReviewHandler({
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
	const tree: BrowseRoute =
		options.handler ??
		((method: string, url: string, headers: Record<string, string | string[] | undefined>) =>
			handleRequest(context, method, url, headers));
	const events = (request: LoopbackRequest): LoopbackReply => {
		if (request.method.toUpperCase() !== "GET") {
			return {
				result: { ...jsonError(405, "Use GET to follow this page."), headers: { ...jsonHeaders(), Allow: "GET" } },
			};
		}
		const parsed = parseRequestUrl(request.url);
		const token = parsed?.search.get("token") ?? "";
		const held = part?.store.current();
		// A page serving a review is the review's: a subscriber without its token learns nothing,
		// which is the rule the diff's own stream had. Without a review, anybody local may watch
		// the status frames a tree page draws.
		if (held !== undefined && !tokenMatches(held.token, token)) {
			return { result: jsonError(403, "Invalid or missing token.") };
		}
		const record = held === undefined ? { key: BROWSE.id } : { key: REVIEW.id, token: held.token };
		return {
			result: { status: 200, headers: eventHeaders(), body: "", stream: true },
			openSink: (sink) => {
				streams.add(sink, record);
				return () => streams.remove(sink);
			},
		};
	};
	const handler = createPageHandler({
		browse: async (method, url, headers) => {
			requests += 1;
			try {
				return await tree(method, url, headers);
			} catch {
				return { status: 500, headers: {}, body: "Internal error" };
			}
		},
		review: reviewHandler ?? (async () => ({ result: jsonError(404, "This page serves no review.") }) as LoopbackReply),
		events,
	});

	const mounted: MountOutcome = await options.mount({
		session: options.session,
		prefix: CODEBASE.prefix,
		handler,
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
	return {
		kind: "served",
		page: {
			base: CODEBASE.prefix,
			port: mounted.mount.port,
			get root() {
				return current.root;
			},
			get url() {
				const held = part?.store.current();
				return held === undefined ? `${origin}${href(BROWSE)}/` : `${origin}${href(REVIEW)}/new`;
			},
			...(part === undefined
				? {}
				: {
						review: {
							store: part.store,
							current: part.current,
							scope: () => part.store.current()?.scope,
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
			close: async () => {
				if (closed) return;
				closed = true;
				streams.cancelDrop();
				streams.end("closed");
				streams.clear();
				for (const release of released) await release();
			},
		},
	};
}
