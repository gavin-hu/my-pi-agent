/**
 * The shipped code review page in a browser, over a snapshot a case can move.
 *
 * The page's rules are DOM facts after an interaction — a draft restored into a composer, a
 * filter that leaves the diff readable, a selection that follows a key — and none of them is
 * visible to a string assertion. This boots the reader's side: a headless Chrome, a mount of
 * the shipped router under its own prefix, and a stub reader whose fingerprint a case moves
 * the way a committed edit would.
 *
 * A machine with no browser has `REVIEW_CHROME === undefined`, which a suite hands to
 * `describe.skipIf` so `bun run check` stays green there and still says why nothing ran.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { findChrome } from "../../scripts/capture/chrome.ts";
import type { DiffLine } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/parse.ts";
import type { ReviewSnapshot } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/read.ts";
import type { ReviewCurrent } from "@gavin-hu/pi-bytefly-code/extensions/codebase/transport/review/current.ts";
import { comparisonOf } from "./review-scope.ts";
import { createReviewStore } from "@gavin-hu/pi-bytefly-code/extensions/codebase/comment/store.ts";
import { heldReview, openPage } from "@gavin-hu/pi-bytefly-code/extensions/codebase/page.ts";
import { DEFAULT_CONFIG } from "@gavin-hu/pi-bytefly-code/extensions/codebase/config/browse.ts";
import { presetHref } from "@gavin-hu/pi-bytefly-code/extensions/codebase/transport/review/links.ts";
import type { ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { suiteTab, type TestBrowser } from "./browser.ts";
import { testMountSource } from "./serve.ts";

/** The browser this machine has; absent means a browser suite is skipped, naming `PI_CHROME`. */
export const REVIEW_CHROME = findChrome();

/** How long a page gets to paint, or to answer after an interaction. */
export const REVIEW_PAINT_MS = 10_000;

/**
 * One file: a hunk head, then `lines` context rows and one added line. With `lines` absent it
 * is three numbered rows (two context and an add) — the shape the cursor cases count on. `paired`
 * replaces the context rows with one removed and one added row, so a case can select across the
 * two sides of a change.
 */
function fileRows(rel: string, start: number, lines = 0, paired = false, skew = 0): ReviewSnapshot["files"][number] {
	const body: DiffLine[] = [];
	let del = 0;
	let hunk = `@@ -${start},2 +${start + skew},3 @@`;
	if (paired) {
		del = 1;
		hunk = `@@ -${start} +${start} @@`;
		body.push(
			{ kind: "del", text: "const gone = 0;", oldNo: start },
			{ kind: "add", text: "const here = 1;", newNo: start + skew },
		);
	} else if (lines > 0) {
		for (let index = 0; index < lines; index++) {
			body.push({
				kind: "ctx",
				text: `const v${index} = ${index};`,
				oldNo: start + index,
				newNo: start + index + skew,
			});
		}
		body.push({ kind: "add", text: "const more = 0;", newNo: start + lines + skew });
	} else {
		body.push(
			{ kind: "ctx", text: "const one = 1;", oldNo: start, newNo: start + skew },
			{ kind: "ctx", text: "const two = 2;", oldNo: start + 1, newNo: start + 1 + skew },
			{ kind: "add", text: "const three = 3;", newNo: start + 2 + skew },
		);
	}
	return {
		rel,
		status: "M",
		add: 1,
		del,
		binary: false,
		truncated: false,
		lines: [{ kind: "hunk", text: hunk }, ...body],
	};
}

/** A snapshot's shape a case may move: where a file starts, how tall it is, and how many files. */
export interface SnapshotOptions {
	/** The first line of the first file's hunk; default 1. */
	start?: number;
	/** Append a second file, so a move can cross into it. */
	second?: boolean;
	/** One removed row and one added row instead of the context rows: two sides of one change. */
	paired?: boolean;
	/** Context rows per file (plus the added line); absent keeps the three-row shape. */
	lines?: number;
	/** How many files; overrides `second` when given. */
	files?: number;
	/**
	 * How far the new numbering runs ahead of the old one, as an earlier hunk's insertion leaves it:
	 * the old and new columns of one context row then name different numbers. Absent is zero.
	 */
	skew?: number;
}

/** One snapshot of `files` files, each with a hunk and its body. */
export function reviewSnapshot(fingerprint: string, options: SnapshotOptions = {}): ReviewSnapshot {
	const start = options.start ?? 1;
	const count = options.files ?? (options.second ? 2 : 1);
	const files: ReviewSnapshot["files"] = [];
	for (let index = 0; index < count; index++) {
		const rel = options.files === undefined ? (index === 0 ? "a.ts" : "b.ts") : `f${index + 1}.ts`;
		files.push(
			fileRows(
				rel,
				index === 0 ? start : 40 + (index - 1) * 40,
				options.lines ?? 0,
				options.paired === true,
				options.skew ?? 0,
			),
		);
	}
	return {
		scope: comparisonOf("branch"),
		label: "main...HEAD",
		files,
		omitted: 0,
		insertions: files.length,
		deletions: 0,
		fingerprint,
	};
}

/** One served review page: where it is, how a case moves it, and the close it owns. */
export interface ReviewPageFixture {
	url: string;
	/**
	 * The same page at the fixture's own comparison plus a query a case adds.
	 *
	 * A case that appends `?file=…` to `url` would spell the second `?` by hand, and the address now
	 * names its comparison (#1640), so the fixture builds the one it means.
	 */
	at(query: Record<string, string>): string;
	/** Move the fingerprint, as a committed edit would; the page's next write sees it. */
	move(): void;
	/**
	 * Rearrange the diff, as a commit that moves its hunks does: the lines drawn change and the
	 * fingerprint moves with them, which `move()` alone does not do.
	 */
	reshape(next: SnapshotOptions): void;
	/** The fingerprint the reader answers with now. */
	rev(): string;
	/**
	 * End the server's page, as closing it from the session does while a tab is still open: the
	 * next write answers `NO_PAGE`, and the page a reviewer is looking at is refused, not lost.
	 */
	closePage(): void;
	/** Close the listener; the case owns it, the way `serve` hands one out. */
	close(): Promise<void>;
	/**
	 * How many times the mount decided the page was abandoned.
	 *
	 * Only meaningful when the fixture was given a grace: the bare-handler mount has no registry,
	 * so no tab's departure can end its page, and this stays 0.
	 */
	abandoned(): number;
	/**
	 * Whether a closed-tab grace is armed and not yet stood down.
	 *
	 * The grace's timer is the fixture's own seam, so it never fires on its own: a case waits for
	 * this fact and then fires it, rather than sleeping for long enough to hope.
	 */
	gracePending(): boolean;
	/** Fire the armed grace now, as the clock would; a stood-down grace does nothing. */
	fireGrace(): void;
}

/**
 * One comment a case starts the page with.
 *
 * Written through the store before the page is served, so a case can read the state a reviewer
 * reaches when a diff moves: a comment on a line an earlier render drew, and this one does not.
 */
export interface SeedComment {
	rel: string;
	line: number;
	side?: "new" | "old";
	body: string;
}

/**
 * Serve one review page over a stub reader and the real store and routes.
 *
 * `testMountSource()` is the server `serve` runs, so the prefix stripping, the body cap and
 * the close path are the real ones; only the diff is a fixture.
 */
export async function mountReviewPage(
	options: SnapshotOptions = {},
	seed: readonly SeedComment[] = [],
	/** The whole-file answer the file view reads; empty by default, as a review page never asks. */
	fileText: DiffLine[] = [],
	/**
	 * Mount over the shipping path instead of the bare handler, with this closed-tab grace.
	 *
	 * Absent is today's fixture: one handler on one prefix, no registry, no grace — the shape
	 * every review suite mounts. Given, the page is `createReviewPage`'s, so a tab that leaves is
	 * a grace a case can watch and a stream a page can hold.
	 */
	lifetime?: { graceMs: number },
): Promise<ReviewPageFixture> {
	let fingerprint = "rev-1";
	let shape = options;
	let minted = 0;
	const store = createReviewStore({ mint: () => `token${++minted}`.padEnd(32, "a"), now: () => 1 });
	if (seed.length > 0) {
		const page = store.open(comparisonOf("branch"), "branch");
		for (const entry of seed) {
			store.write(page.token, "rev-1", "rev-1", {
				kind: "comment",
				rel: entry.rel,
				line: entry.line,
				side: entry.side ?? "new",
				body: entry.body,
			});
		}
	}
	const reader = {
		baseRef: async () => ({ kind: "ref" as const, ref: "main" }),
		text: async () => ({ kind: "text" as const, lines: fileText, binary: false, truncated: false }),
		snapshot: async () => ({ kind: "snapshot" as const, snapshot: reviewSnapshot(fingerprint, shape) }),
	};
	const current: ReviewCurrent = {
		place: () => ({ root: "/tmp/probe", repo: "probe" }),
		reader: () => reader,
		page: () => store.current(),
		snapshotOf: () => reader.snapshot(),
		pruneMarks: async () => {
			const outcome = await reader.snapshot();
			if (outcome.kind !== "snapshot") return;
			store.keep(outcome.snapshot.files.map((file) => file.rel));
		},
		snapshot: () => reader.snapshot(),
		openPage: async (scope, preset) => store.open(scope, preset),
	};
	let abandoned = 0;
	let pendingGrace: (() => void) | undefined;
	// The grace's timer is a seam the case drives: nothing fires until it says so, which is what
	// makes "the file view held the page" an assertion instead of a race against a real clock.
	const schedule: ArmTimer = (_ms, run) => {
		let live = true;
		pendingGrace = () => {
			if (!live) return;
			live = false;
			pendingGrace = undefined;
			run();
		};
		return () => {
			live = false;
			pendingGrace = undefined;
		};
	};
	// The shipping page, mounted on the real one: one address, one stream, one grace. The diff is
	// the fixture's; everything around it is what a person's browser would meet.
	// The tree half of the page needs a directory that exists, even when the case only ever looks at
	// the diff: the page resolves its root before anything is served.
	const tree = mkdtempSync(join(tmpdir(), "pi-review-page-"));
	const page = await openPage({
		root: tree,
		config: { ...DEFAULT_CONFIG, live: false },
		session: "review-browser",
		mount: testMountSource(),
		dropGraceMs: lifetime?.graceMs ?? 1500,
		schedule,
		onAbandoned: () => {
			abandoned += 1;
		},
		review: heldReview({ store, current }),
	});
	if (page.kind === "refused") throw new Error(page.reason);
	// The fixture holds a `branch` page, so its address says `branch`. A bare `/code/review` means the
	// whole change in every session — an address cannot depend on what a session holds (#1640) — so a
	// fixture that asked for it would be asserting a comparison it does not hold.
	const url = `${page.page.origin}${presetHref("branch")}`;
	const close = async () => {
		await page.page.close();
		rmSync(tree, { recursive: true, force: true });
	};
	return {
		url,
		at: (query) => {
			const at = new URL(url);
			for (const [key, value] of Object.entries(query)) at.searchParams.set(key, value);
			return at.toString();
		},
		move: () => {
			fingerprint = "rev-2";
		},
		reshape: (next: SnapshotOptions) => {
			shape = next;
			fingerprint = "rev-2";
		},
		rev: () => fingerprint,
		closePage: () => store.close(),
		close,
		abandoned: () => abandoned,
		gracePending: () => pendingGrace !== undefined,
		fireGrace: () => pendingGrace?.(),
	};
}

/**
 * The page's own first paint: the chrome and the diff the server rendered, in the document.
 *
 * The page is one script that reads the `#rv-data` island and restores drafts from
 * `sessionStorage` before it returns, so `load` — which waits for that script — is already the
 * readiness fact. `networkidle` added five hundred milliseconds of silence on top of it and
 * nothing else: it is Playwright's idle floor, not the page's condition.
 */
async function drawn(page: Page): Promise<void> {
	await page.waitForSelector("#cb-filter", { timeout: REVIEW_PAINT_MS });
}

/** Open the fixture's page in the suite's tab, and wait for its rail to be drawn. */
export async function openReviewPage(
	browser: TestBrowser,
	fixture: ReviewPageFixture,
	options: { stream?: boolean } = {},
): Promise<Page> {
	const page = await suiteTab(browser);
	// The explicit half of the reset the new origin gives: a fixture that ever reused a port must
	// not hand a draft to the next case, and a blocked store is not this case's failure.
	await page
		.evaluate(() => {
			const view = globalThis as unknown as {
				sessionStorage?: { clear(): void };
				localStorage?: { clear(): void };
			};
			view.sessionStorage?.clear();
			view.localStorage?.clear();
		})
		.catch(() => undefined);
	// Installed before the page's script runs, so the bundle that only a case opts into is the one
	// it gets. Every other suite opens a page with no stream at all, exactly as before.
	if (options.stream === true) await page.addInitScript(STREAM_STUB);
	await page.goto(fixture.url, { waitUntil: "load" });
	await drawn(page);
	return page;
}

/** The two ways a case touches the page's drafts: read them, and seed an older shape of one. */
export async function storedDrafts(page: Page): Promise<Record<string, Record<string, unknown>>> {
	return page.evaluate(() =>
		JSON.parse(
			// `client.ts`'s `DRAFT_KEY`: the store is this tab's, and a case is the only other reader.
			(globalThis as unknown as { sessionStorage: { getItem(key: string): string | null } }).sessionStorage.getItem(
				"rv-review-drafts",
			) ?? "{}",
		),
	);
}

export async function seedDrafts(page: Page, records: unknown): Promise<void> {
	await page.evaluate(
		(entry) =>
			(
				globalThis as unknown as { sessionStorage: { setItem(key: string, value: string): void } }
			).sessionStorage.setItem("rv-review-drafts", JSON.stringify(entry)),
		records,
	);
}

/** Reload the tab onto the page it already has, and wait for that page to be drawn again. */
export async function reloadReview(page: Page): Promise<void> {
	await page.reload({ waitUntil: "load" });
	await drawn(page);
}

/**
 * The page's stream, stood in for: an `EventSource` that opens nothing and takes its frames from a
 * case.
 *
 * The alternative — a fixture whose handler carries a registry — would give every suite a real
 * socket from a page that is otherwise served from a string. A stub that never asks for a URL
 * crosses neither: the client's own state machine is the subject here, and the transport's route
 * is `transport/stream.test.ts`'s to prove.
 */
const STREAM_STUB = `(() => {
  const streams = [];
  globalThis.__reviewStreams = streams;
  globalThis.EventSource = function EventSource(url) {
    const listeners = [];
    this.url = url;
    this.onopen = null;
    this.onerror = null;
    this.onmessage = null;
    this.addEventListener = (name, run) => listeners.push({ name, run });
    this.close = () => { this.closed = true; };
    // What a real source does on connect, so a case can tell the chip is following a stream at all.
    this.open = () => { if (this.onopen) this.onopen({ type: "open" }); };
    this.send = (name, event) => {
      const handler = name === "message" ? this.onmessage : null;
      if (handler) handler(event);
      for (const entry of listeners) if (entry.name === name) entry.run(event);
    };
    streams.push(this);
    queueMicrotask(this.open);
  };
})();`;

/**
 * Hand one frame to every open stream, the way the socket would.
 *
 * A case pushes rather than waits, so "this landed while the box was open" is a fact the case
 * controls instead of a race it hopes for. The frame is the payload alone: the `data: …` framing is
 * the registry's, on the server, and never reaches the page.
 */
export async function pushFrame(page: Page, frame: unknown): Promise<void> {
	await page.evaluate(
		(data) => {
			const streams = (
				globalThis as unknown as {
					__reviewStreams?: ReadonlyArray<{ send?: (name: string, event: { data: string }) => void }>;
				}
			).__reviewStreams;
			for (const stream of streams ?? []) stream.send?.("message", { data });
		},
		typeof frame === "string" ? frame : JSON.stringify(frame),
	);
}

/** A browser case pays a launch, a load, and an interaction. */
export const CASE_MS = 30_000;

/**
 * One fixture and the suite's tab: the document is replaced for the case, the fixture is not kept.
 *
 * Two suites drive this page — the reading (cursor, place, keys, spill) and the chrome (filter,
 * switch, band, wrap) — so the launch and the ownership live here rather than in either of them. The tab
 * outlives the case and `browser.close()` takes it; a case never closes it, because the next one
 * in the file would pay a fresh context for it.
 */
export async function withReviewPage(
	browser: TestBrowser,
	run: (page: Page, fixture: ReviewPageFixture) => Promise<void>,
	options: SnapshotOptions = {},
	seed: readonly SeedComment[] = [],
	live = false,
	fileText: DiffLine[] = [],
	/** Mount over the shipping page with this grace, so a case can watch a tab's departure. */
	lifetime?: { graceMs: number },
): Promise<void> {
	const fixture = await mountReviewPage(options, seed, fileText, lifetime);
	const page = await openReviewPage(browser, fixture, { stream: live });
	try {
		await run(page, fixture);
	} finally {
		await fixture.close();
	}
}

/**
 * What a whole-file address carries beyond the path: the side it draws, and the line it lands on.
 *
 * A bag rather than a third positional, because two optional fields in a row is how a case passes
 * one where it meant the other.
 */
export interface FileAddressOptions {
	/** The side to draw, when the case wants the other end of the comparison. */
	side?: string;
	/** The line the mode lands on. */
	line?: number;
}

/**
 * The address of one file's whole text, on the origin the review page was served from.
 *
 * The mode rides the page's own address, so what a case adds is a selection and a mode to the URL
 * the fixture already opened — the comparison, the preset and any token stay exactly as they were.
 * That is the difference the card is about: no second document, and no credentials on a link.
 */
export function fileAddress(pageUrl: string, rel: string, extra: FileAddressOptions = {}): string {
	const url = new URL(pageUrl);
	url.searchParams.set("file", rel);
	url.searchParams.set("whole", "1");
	if (extra.side !== undefined) url.searchParams.set("side", extra.side);
	if (extra.line !== undefined) url.searchParams.set("line", String(extra.line));
	return url.toString();
}

/** The page's token, as the server wrote it into the island: a case's identity across a visit. */
export async function islandToken(page: Page): Promise<string> {
	return page.evaluate(() => {
		const view = globalThis as unknown as {
			document: { getElementById(id: string): { textContent: string | null } | null };
		};
		const island = view.document.getElementById("rv-data");
		if (island === null || island.textContent === null) return "";
		const data = JSON.parse(island.textContent) as { token?: unknown };
		return typeof data.token === "string" ? data.token : "";
	});
}

/** What a whole-file case may say about the page it wants. */
export interface FilePageOptions {
	/** The whole-file answer the mode reads. */
	fileText: DiffLine[];
	/** The file the mode draws; `a.ts` by default. */
	rel?: string;
	/** The line the address names, so the mode lands on it. */
	line?: number;
	/** The side to draw, when the case wants the other end of the comparison. */
	side?: string;
	/** Comments written through the store before the page is served, so a thread has a line to land under. */
	comments?: readonly SeedComment[];
	/** Mount over the shipping page with this grace, as `withReviewPage` does. */
	lifetime?: { graceMs: number };
}

/**
 * The fixture's whole-file mode: the page opened, its whole mode drawn, and the case run.
 *
 * The review page is opened first, because the mode is an address *on* that page: the comparison and
 * the island are the ones the fixture already mounted, and the visit is a navigation to the same page
 * with a selection and a mode on it. The ownership is `withReviewPage`'s, so a case cannot leave a
 * fixture or a listener behind.
 */
export async function withFilePage(
	browser: TestBrowser,
	run: (page: Page, fixture: ReviewPageFixture, token: string) => Promise<void>,
	options: FilePageOptions,
): Promise<void> {
	await withReviewPage(
		browser,
		async (page, fixture) => {
			const token = await islandToken(page);
			await page.goto(
				fileAddress(fixture.url, options.rel ?? "a.ts", {
					...(options.line === undefined ? {} : { line: options.line }),
					...(options.side === undefined ? {} : { side: options.side }),
				}),
				{ waitUntil: "load" },
			);
			// The pane is the kit's counted panel, and a state with no text draws a note instead.
			await page.waitForSelector("pre.bf-code--numbered, .rv-file__note", { timeout: REVIEW_PAINT_MS });
			await run(page, fixture, token);
		},
		{},
		options.comments ?? [],
		false,
		options.fileText,
		options.lifetime,
	);
}

/** Comment on the added line and leave the composer open with `text`. */
export async function startComment(page: Page, text: string): Promise<void> {
	await page.locator(".bf-diff-line--add .browse-diff-no").filter({ hasText: /^\d+$/ }).first().click();
	await page.locator("#rv-sel-comment").click();
	await page.locator(".rv-compose__area").fill(text);
}

/**
 * The sliver of the document a case's predicate reads, reached by name inside its own body.
 *
 * This project's TypeScript has no DOM lib — the client is a string, so nothing here ever
 * compiled against one — and a predicate handed to Playwright is serialized into the page, so
 * it cannot close over a helper. It cannot be a string either: the page answers with
 * `script-src 'self'`, and a string predicate is evaluated, which that policy refuses. Hence a
 * function per wait, and this shape for what it reads.
 *
 * Not `dom.ts`'s `Doc`, and deliberately: this is a view of `globalThis` — the document plus
 * `location.hash` for the place and `getComputedStyle` for a rule a case proves — where a `Doc`
 * is a view of the document alone. Folding the two would give every predicate a capability none
 * of them reads (`Doc` has no `location`), so the two shapes stay two.
 */
export interface ReviewDom {
	document: {
		querySelector(selector: string): ReviewNode | null;
		querySelectorAll(selector: string): ArrayLike<ReviewNode>;
		getElementById(id: string): ReviewNode | null;
	};
	location: { hash: string };
	/** A rule as the browser computed it, for a case that proves a stylesheet rather than markup. */
	getComputedStyle(node: ReviewNode): { borderLeftWidth: string; borderTopWidth: string; paddingBottom: string };
}

/** A node's box: the four edges, and the two sizes a layout case measures. */
export interface ReviewBox {
	top: number;
	bottom: number;
	left: number;
	right: number;
	width: number;
	height: number;
}

/** One node as a predicate reads it: its box, the attributes the page marks it with, its style. */
export interface ReviewNode {
	querySelector(selector: string): ReviewNode | null;
	getAttribute(name: string): string | null;
	getBoundingClientRect(): ReviewBox;
	/** The text the row shows, which #817 asserts does *not* change when a file is marked. */
	textContent: string | null;
	/**
	 * Whether the node is out of the flow by attribute.
	 *
	 * `hidden` rather than removed: a zero count sets it, and a case that measures a row with and
	 * without its count proves the attribute beats the rule's own `display` (#817).
	 */
	hidden: boolean;
	/** Content wider than the box it was given: the clipped row a geometry case reads. */
	scrollWidth: number;
	clientWidth: number;
	offsetHeight: number;
	scrollTop: number;
	style: { getPropertyValue(name: string): string };
}
