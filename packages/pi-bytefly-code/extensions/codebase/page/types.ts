/**
 * The page contract both doors, the comments, and the page lifecycle share.
 *
 * The page itself and the page holder live above this leaf; keeping the shapes here lets each
 * depend on the contract without either importing the other.
 */

import type { ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import type { MountSource } from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import type { ReviewComment, ReviewStore } from "../comment/store.ts";
import type { ServeConfig } from "../config/browse.ts";
import type { GitDiffProvider, GitStatusProvider } from "../diff/repo.ts";
import type { ReviewScope } from "../diff/scope.ts";
import type { ReviewCurrent } from "../transport/review/current.ts";
import type { BrowseRoute } from "../transport/router.ts";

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

/** Why the session's shared page ended, as a door's own cleanup sees it. */
export type PageEnd = "release" | "stop" | "abandoned";

/** The close seam's warning line, when a door has a context to show it in. */
export interface PageStopOptions {
	notify?: (line: string) => void;
}

/** A session's page: one at a time, whichever door asked for it first. */
export interface PageHolder {
	/** The page this session is serving, or undefined. */
	current(): Page | undefined;
	/**
	 * The page, opening it when this session has none. Both doors call this, so `/browse` and
	 * `/review` are one page rather than two mounts that would refuse each other; the second
	 * caller's options are ignored but for the diff's state, which is late-bound.
	 */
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
