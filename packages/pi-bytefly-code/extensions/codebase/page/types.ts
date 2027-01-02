/**
 * The page contract both doors, the comments, and the page lifecycle share.
 *
 * Types only, and leaf imports only: the base kit, the comparison vocabulary, the page's config,
 * and the other leaf type modules (`comment/types.ts`, `diff/model.ts`, `diff/provider.ts`). The
 * page, the holder, and every concrete piece import these shapes without importing an
 * implementation module.
 */

import type { ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import type { ServeResponse } from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import type { HttpMount, MountSource } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import type { ReviewComment, ReviewPageState, ReviewStore } from "../comment/types.ts";
import type { ServeConfig } from "../config/browse.ts";
import type { ReviewReader, SnapshotOutcome } from "../diff/model.ts";
import type { GitDiffProvider, GitStatusProvider } from "../diff/provider.ts";
import type { ReviewPreset, ReviewScope } from "../diff/scope.ts";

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

/** The review as one request reads it: the root, its reader, and its page. */
export interface ReviewCurrent {
	/** The checkout this request reads, and the repository's name. */
	place(): { root: string; repo: string };
	/** The reader for the root this request reads — rebuilt when the root moved. */
	reader(): ReviewReader;
	/** The session's page, or undefined when no review is open. */
	page(): ReviewPageState | undefined;
	/** One page's snapshot, or the sentence a scope with no answer owes. */
	snapshotOf(page: ReviewPageState): Promise<SnapshotOutcome>;
	/**
	 * Drop the marks naming a file this page's diff no longer holds.
	 *
	 * The reader is the authority on what a path names now, so the prune lives here rather than in
	 * each refusal: a read that fails prunes nothing, which leaves the caller's answer exactly as it
	 * was before the marks could be checked.
	 */
	pruneMarks(page: ReviewPageState): Promise<void>;
	/** The open page's snapshot, or the sentence a session with no page owes. */
	snapshot(): Promise<SnapshotOutcome>;
	/** Mint the page for a scope — and the preset that names it, when one does. */
	openPage(scope: ReviewScope, preset?: ReviewPreset): Promise<ReviewPageState>;
}

/** The tree's request router, with the mount's prefix already stripped by `serve`. */
export type BrowseRoute = (
	method: string,
	url: string,
	headers: Record<string, string | string[] | undefined>,
) => Promise<ServeResponse>;

/** The diff's half as the page exposes it to a door: the session's store and reader plus its hooks. */
export interface PageReview extends Pick<ReviewPart, "store" | "current"> {
	scope(): ReviewScope | undefined;
	snapshot(): ReturnType<ReviewCurrent["snapshot"]>;
	/** Release the shared page; a door's stop path. */
	close(): Promise<void>;
	/** End the review streams opened with `token`, leaving the page and its tree streams alive. */
	retire(token: string): void;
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
	review?: PageReview;
	/** The live mount handle, when the page has one; lets a workspace entry rebuild over it. */
	mount?: HttpMount;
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
	/** Where a fresh page asks for its prefix. */
	mount?: MountSource;
	/** An existing mount to replace the handler on instead of asking for a new prefix. */
	mountHandle?: HttpMount;
	/** The Pi session asking, so the prefixes land on this session's socket. */
	session: string;
	/** Whether the page survives session replacement (`workspace`) or ends with it (`session`). */
	scope?: "session" | "workspace";
	git?: GitStatusProvider;
	diff?: GitDiffProvider;
	/** The diff's state for a session review page, fixed when the page is mounted. */
	review?: ReviewSeam;
	/** The page is over because its last reader went; the session ends it through this. */
	onAbandoned?: () => void;
	/** The timer the mount's idle grace is armed on. */
	schedule?: ArmTimer;
	/** How long the page may be gone before it ends; `PAGE_GRACE_MS` by default. */
	dropGraceMs?: number;
	/** How long the page may stand with no tab ever attached; `PAGE_FIRST_MS` by default. */
	firstGraceMs?: number;
	/** Override the tree's router (tests). */
	handler?: BrowseRoute;
	/** The holder this page belongs to, so a diff that closes does it through one close. */
	page?: PageHolder;
}

/** Why the session's shared page ended, as a door's own cleanup sees it. */
export type PageEnd = "release" | "stop" | "abandoned";

/** The close seam's warning line, when a door has a context to show it in. */
export interface PageStopOptions {
	notify?: (line: string) => void;
}

/** A session's review page: one at a time, closed when the session ends. */
export interface PageHolder {
	/** The page this session is serving, or undefined. */
	current(): Page | undefined;
	/** The review page, opening it when this session has none. */
	ensure(options: PageOptions): Promise<PageOutcome>;
	/**
	 * Install the diff's half. The door that owns it does this at registration, so the seam is
	 * here before any mount can ask, and the options a door passes to {@link PageHolder.ensure}
	 * stop deciding what the address serves.
	 */
	attachReview(seam: ReviewSeam): void;
	/** The seam a page should be opened with, or nothing when no door owns a diff. */
	review(): ReviewSeam | undefined;
	/**
	 * Register a door's cleanup for any end of the shared page. Every door sharing the page
	 * clears its own running handle and subscriptions here, whichever door started or stopped it.
	 */
	onPageEnd(cleanup: (reason: PageEnd) => void | Promise<void>): () => void;
	/** End the session's page without running the stop cleanups (a re-mount between views). */
	release(): Promise<void>;
	/** End the session's page and run every door cleanup: stop, abandonment, or shutdown. */
	stop(reason?: "stop" | "abandoned", options?: PageStopOptions): Promise<void>;
}
