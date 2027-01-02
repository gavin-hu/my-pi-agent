/**
 * One codebase page: one mount, one stream, one lifetime.
 *
 * A review page carries both views on one address: `/code` is the prefix, the tree owns the root
 * and the diff owns `review`, and one stream registry carries both frames. The `/browse` tree is
 * a separate workspace page with no review seam, so a review never mutates its routes.
 *
 * **The lifetime is the page's, not a view's, and the mount owns it.** Streams and in-flight
 * requests both count as a reader, so a view switch or reload has the navigation grace to parse
 * its HTML and attach its module before the last tab counts as gone; a closed tab ends the page.
 * A workspace tree page also gets a first-idle grace when no tab ever attaches.
 *
 * **One address, and no alias.** The page mounts `CODEBASE.prefix` and nothing else, so the prefixes
 * it used to answer on — `/codebase`, `/files`, `/review` — are unclaimed paths now, answered by
 * nobody. A URL is not kept alive by the code that moved it; the page states where it is.
 */

import { realpathSync } from "node:fs";
import type { PageOptions, PageOutcome, PageReaders, ReviewPart } from "./page/types.ts";
import {
	eventHeaders,
	jsonError,
	jsonHeaders,
	parseRequestUrl,
	tokenMatches,
} from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import type {
	LoopbackHandler,
	LoopbackReply,
	LoopbackRequest,
	MountOutcome,
} from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import { createStreams, type StreamRegistry } from "@gavin-hu/pi-bytefly/lib/surface/stream/server.ts";
import { LIVE_MAX_CLIENTS } from "./config/browse.ts";
import { BROWSE, CODEBASE, REVIEW, switchHref, viewHref, type View } from "./shell/views.ts";
import { createFileIndex } from "./tree/files.ts";
import type { GitDiffProvider, GitStatusProvider } from "./diff/repo.ts";
import { createReviewRoutes } from "./transport/review/router.ts";
import { newHref } from "./transport/review/links.ts";
import { handleRequest, type ServeContext } from "./transport/browse/router.ts";
import { createLiveStatus } from "./transport/browse/live.ts";
import { createPageHandler, type BrowseRoute } from "./transport/router.ts";

/** How long the page may be gone before it ends: long enough to parse a view switch and its module. */
export const PAGE_GRACE_MS = 10_000;

/** How long a page may stand with no tab ever attached before its grace ends it. */
export const PAGE_FIRST_MS = 120_000;

/** Largest request body the page accepts: the diff's writes are the only ones. */
const MAX_BODY_BYTES = 256 * 1024;

export * from "./page/types.ts";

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
	const seam = options.review;
	const reviewPart = (): ReviewPart | undefined => seam?.read();
	/**
	 * The part a tree-first page asks for, once.
	 *
	 * A page mounted by `/browse` reads an empty slot here and this is what fills it, so the door
	 * that opened the address stops deciding what the address serves. A session that cannot answer
	 * says so: `ready` resolves nothing for no session, and a load failure reaches the refusal below.
	 */
	const partOnDemand = async (): Promise<ReviewPart | undefined> => {
		if (seam === undefined) return undefined;
		return await seam.ready();
	};
	const diff: LoopbackHandler = async (request) => {
		let part: ReviewPart | undefined;
		try {
			part = reviewPart() ?? (await partOnDemand());
		} catch {
			return { result: jsonError(500, "The review could not be loaded.") };
		}
		if (part === undefined) return { result: jsonError(404, "This page serves no review yet — run /review.") };
		const reviewHandler = createReviewRoutes({
			store: part.store,
			current: part.current,
			base: href(REVIEW),
			pageBase: href(BROWSE),
			notify: {
				review: (review) => streams.broadcast(JSON.stringify({ review }), { event: "review", key: REVIEW.id }),
				moved: () => streams.broadcast(JSON.stringify({ moved: true }), { event: "moved" }),
			},
			...(part.onSent === undefined ? {} : { onSent: part.onSent }),
		});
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

	const scope = options.scope ?? "session";
	// The mount owns the page's lifetime: streams and in-flight requests both count as a
	// reader, and a view switch has the navigation grace to parse and attach its own. A page
	// opened with no browser ever attaching gets the first grace too, so it cannot sit bound.
	const idle =
		options.onAbandoned === undefined
			? undefined
			: {
					ms: options.dropGraceMs ?? PAGE_GRACE_MS,
					firstMs: options.firstGraceMs ?? PAGE_FIRST_MS,
					onIdle: () => options.onAbandoned?.(),
				};
	let mounted: MountOutcome;
	if (options.mountHandle !== undefined) {
		const replaced = options.mountHandle.replaceHandler(counted, idle === undefined ? undefined : { idle });
		mounted = replaced
			? { kind: "mounted", mount: options.mountHandle }
			: { kind: "refused", reason: "the code page is no longer mounted" };
	} else if (options.mount === undefined) {
		return { kind: "refused", reason: "the code page has nowhere to mount" };
	} else {
		mounted = await options.mount({
			session: options.session,
			scope,
			...(scope === "workspace" ? { workspace: current.root } : {}),
			cwd: options.cwd ?? current.root,
			prefix: CODEBASE.prefix,
			handler: counted,
			maxBodyBytes: MAX_BODY_BYTES,
			...(idle === undefined ? {} : { idle }),
			...(options.schedule === undefined ? {} : { timer: options.schedule }),
		});
	}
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
			mount: mounted.mount,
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
					retire(token: string) {
						streams.end("closed", { key: REVIEW.id, token });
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
