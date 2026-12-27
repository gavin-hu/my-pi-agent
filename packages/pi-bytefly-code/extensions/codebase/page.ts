/**
 * The codebase page: one mount, one stream, one lifetime.
 *
 * The tree and the diff used to be two pages on the session's socket — two prefixes, two stream
 * registries, two ways to end. They are one page now: `/code` is the address, the tree owns the
 * root and the diff owns `review`, and a single registry carries both views' frames on one stream.
 *
 * **The lifetime is the page's, not a view's, and the mount owns it.** Streams and in-flight
 * requests both count as a reader, so a view switch or reload has the navigation grace to parse
 * its HTML and attach its module before the last tab counts as gone; a closed tab ends the page.
 *
 * **One address, and no alias.** The page mounts `CODEBASE.prefix` and nothing else, so the prefixes
 * it used to answer on — `/codebase`, `/files`, `/review` — are unclaimed paths now, answered by
 * nobody. A URL is not kept alive by the code that moved it; the page states where it is.
 */

import { realpathSync } from "node:fs";
import type { ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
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
} from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import { tokenMatches } from "@gavin-hu/pi-bytefly/lib/surface/http/token.ts";
import { createStreams, type StreamRegistry } from "@gavin-hu/pi-bytefly/lib/surface/stream/server.ts";
import { LIVE_MAX_CLIENTS } from "./config/browse.ts";
import { BROWSE, CODEBASE, REVIEW, switchHref, viewHref, type View } from "./shell/views.ts";
import { createFileIndex } from "./tree/files.ts";
import type { GitDiffProvider, GitStatusProvider } from "./diff/repo.ts";
import type { ReviewComment, ReviewStore } from "./comment/store.ts";
import type { ReviewScope } from "./diff/scope.ts";
import { createReviewHandler } from "./transport/review/router.ts";
import { newHref } from "./transport/review/links.ts";
import type { ReviewCurrent } from "./transport/review/current.ts";
import { handleRequest, type ServeContext } from "./transport/browse/router.ts";
import { createLiveStatus } from "./transport/browse/live.ts";
import { createPageHandler, type BrowseRoute } from "./transport/router.ts";
import type { ServeConfig } from "./config/browse.ts";

/** How long the page may be gone before it ends: long enough to parse a view switch and its module. */
export const PAGE_GRACE_MS = 10_000;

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

/**
 * The diff's half as its owner answers it: read per request, and creatable on demand.
 *
 * `read` is what routing asks and never loads a module — a session that never reviews pays nothing
 * for a page it opened to read the tree. `ready` is what a tree-first page asks once: the page was
 * mounted by `/browse`, and a request for `review` is the fact that makes it a diff's page too.
 */
export interface ReviewSeam {
	/** The part this session holds already, or nothing. Synchronous, and never a load. */
	read(): ReviewPart | undefined;
	/** Create the part if this session can, for a page that was mounted without one. */
	ready(): Promise<ReviewPart | undefined>;
}

/**
 * A seam that answers one part to both questions.
 *
 * What a caller mounts when the diff's state is already in hand — a suite's stub, a shot's fixture —
 * rather than the session's, which makes the part on the first request for one.
 */
export function heldReview(part: ReviewPart): ReviewSeam {
	return { read: () => part, ready: async () => part };
}

/** A running page. */
export interface Page extends PageReaders {
	/** The address to open: the tree's door, or the diff's comparison when one is open. */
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
	review?: ReviewSeam;
	/** The page is over because its last reader went; the session ends it through this. */
	onAbandoned?: () => void;
	/** The timer the mount's idle grace is armed on. */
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

/**
 * Open the page, or say why the session's server has no place for it.
 *
 * Refusals are honest: a prefix the socket already serves refuses the page, and the one mount a
 * page makes is the one thing it can be refused for.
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
	// One registry for the page: both views' frames ride it, so the cadence is one answer to
	// "is anybody reading", and the mount's idle grace ends the page and not a view of it.
	const streams: StreamRegistry = createStreams({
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
	const reviewPart = (): ReviewPart | undefined => options.review?.read();
	/**
	 * The part a tree-first page asks for, once.
	 *
	 * A page mounted by `/browse` reads an empty slot here and this is what fills it, so the door
	 * that opened the address stops deciding what the address serves. A session that cannot answer —
	 * no session at all, a load that failed — leaves the page the tree alone rather than failing the
	 * request.
	 */
	const partOnDemand = async (): Promise<ReviewPart | undefined> => {
		const seam = options.review;
		if (seam === undefined) return undefined;
		try {
			return await seam.ready();
		} catch {
			return undefined;
		}
	};
	/** The diff's handler, built once per state: a page that gains a review gains it here. */
	let reviewHandler: LoopbackHandler | undefined;
	let builtFor: ReviewPart | undefined;
	const diff: LoopbackHandler = async (request) => {
		const part = reviewPart() ?? (await partOnDemand());
		if (part === undefined) return { result: jsonError(404, "This page serves no review yet — run /review.") };
		if (reviewHandler === undefined || builtFor !== part) {
			builtFor = part;
			reviewHandler = createReviewHandler({
				store: part.store,
				current: part.current,
				base: href(REVIEW),
				pageBase: href(BROWSE),
				streams,
				notify: {
					review: (review) => streams.broadcast(JSON.stringify({ review }), { event: "review", key: REVIEW.id }),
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
			// One request reads one root: a reroot landing mid-request must not mix the old path with
			// the new index or the other way around, so the context is snapshotted when the request starts.
			handleRequest({ ...context }, method, url, headers));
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
		// The subscriber decides what it is, not the page: one that names the diff's token follows the
		// diff and hears its news, and one that does not follows the tree — the page's status, and
		// nothing a review wrote. Refusing the second is what left the tree view unable to hold the
		// page at all, and a view switch is a navigation: the moment the page most needs a holder.
		const record =
			page !== undefined && tokenMatches(page.token, token)
				? { key: REVIEW.id, token: page.token }
				: { key: BROWSE.id };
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
		// The mount owns the page's lifetime: streams and in-flight requests both count as a
		// reader, and a view switch has the navigation grace to parse and attach its own.
		...(options.onAbandoned === undefined
			? {}
			: {
					idle: {
						ms: options.dropGraceMs ?? PAGE_GRACE_MS,
						onIdle: () => options.onAbandoned?.(),
					},
				}),
		...(options.schedule === undefined ? {} : { timer: options.schedule }),
	});
	if (mounted.kind === "refused") return { kind: "refused", reason: mounted.reason };
	const origin = mounted.mount.origin;
	/** End the prefix this page holds, once: the one close both views and the session share. */
	const closeAll = async (): Promise<void> => {
		if (closed) return;
		closed = true;
		// A page serving a review is told why it stopped, because its client paints that word; a
		// tree page has nothing to paint and is simply ended, which is what its own stop always did.
		if (reviewPart() === undefined) streams.end();
		else streams.end("closed");
		streams.clear();
		await mounted.mount.release();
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
				// The tree's door, never the page's root: the root is the landing, which re-applies the view a
				// reader last chose — an address a page hands out must not be one that can be undone.
				if (open === undefined) return `${origin}${switchHref(BROWSE)}`;
				// The comparison rides the address, so a tab opened from it lands on this page rather
				// than asking for the default pair — which a page reads as a scope change. The link is
				// already the page's own, because the diff's links are built from `viewHref`.
				return `${origin}${newHref(open.scope, open.preset)}`;
			},
			// Read off the seam, not off the mount: a page the tree's door opened reports its diff the
			// moment the first review request creates one.
			get review() {
				const part = reviewPart();
				if (part === undefined) return undefined;
				return {
					store: part.store,
					current: part.current,
					scope: () => part.store.current()?.scope,
					snapshot: () => part.current.snapshot(),
					close: async () => {
						if (options.page === undefined) {
							await closeAll();
							return;
						}
						await options.page.release();
					},
				};
			},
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
