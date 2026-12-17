/**
 * The shipped code review page in a browser, over a snapshot a case can move.
 *
 * The e2e package owns its fixture surface: one loopback server per case, the shipped router under
 * its own prefix, a fresh page per case, and the stream sinks a case can write a frame into. No
 * `test/` import — the fixture is rebuilt from the product's own exports.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser, Page } from "@playwright/test";
import type { DiffLine } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/parse.ts";
import type { ReviewSnapshot } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/read.ts";
import {
	presetScope,
	type ReviewPreset,
	type ReviewScope,
} from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/scope.ts";
import type { ReviewCurrent } from "@gavin-hu/pi-bytefly-code/extensions/codebase/transport/review/current.ts";
import { createReviewStore } from "@gavin-hu/pi-bytefly-code/extensions/codebase/comment/store.ts";
import { heldReview, openPage } from "@gavin-hu/pi-bytefly-code/extensions/codebase/page.ts";
import { DEFAULT_CONFIG } from "@gavin-hu/pi-bytefly-code/extensions/codebase/config/browse.ts";
import { presetHref } from "@gavin-hu/pi-bytefly-code/extensions/codebase/transport/review/links.ts";
import type { ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { VIEWPORT } from "../playwright.config.ts";
import { findChrome, launchChrome } from "./chrome.ts";
import { testMountSource } from "./serve.ts";

/** The browser this machine has; absent means a browser suite is skipped, naming `PI_CHROME`. */
export const REVIEW_CHROME = findChrome();

/** How long a page gets to paint, or to answer after an interaction. */
export const REVIEW_PAINT_MS = 10_000;

/** A browser case pays a load, an interaction and a read. */
export const CASE_MS = 30_000;

/** The comparison a preset names, against a resolved default branch — `main` unless a case says otherwise. */
export function comparisonOf(preset: ReviewPreset, defaultRef = "main"): ReviewScope {
	const named = presetScope(preset, defaultRef);
	if (named === undefined) throw new Error(`the ${preset} preset has no default to resolve`);
	return named;
}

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
	/** How far the new numbering runs ahead of the old one, as an earlier hunk's insertion leaves it. */
	skew?: number;
}

/** One snapshot of `files` files, each with a hunk and its body. */
function reviewSnapshot(fingerprint: string, options: SnapshotOptions = {}): ReviewSnapshot {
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
	at(query: Record<string, string>): string;
	move(): void;
	reshape(next: SnapshotOptions): void;
	rev(): string;
	closePage(): void;
	close(): Promise<void>;
	abandoned(): number;
	gracePending(): boolean;
	fireGrace(): void;
}

/** One comment a case starts the page with. */
export interface SeedComment {
	rel: string;
	line: number;
	side?: "new" | "old";
	body: string;
}

/** Serve one review page over a stub reader and the real store and routes. */
export async function mountReviewPage(
	options: SnapshotOptions = {},
	seed: readonly SeedComment[] = [],
	fileText: DiffLine[] = [],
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
	const tree = mkdtempSync(join(tmpdir(), "pi-review-page-"));
	const opened = await openPage({
		root: tree,
		config: { ...DEFAULT_CONFIG, live: false },
		session: "web-e2e-review",
		mount: testMountSource(),
		dropGraceMs: lifetime?.graceMs ?? 1500,
		schedule,
		onAbandoned: () => {
			abandoned += 1;
		},
		review: heldReview({ store, current }),
	});
	if (opened.kind === "refused") throw new Error(opened.reason);
	const url = `${opened.page.origin}${presetHref("branch")}`;
	const close = async () => {
		await opened.page.close();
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

/** The page's own first paint: the filter control of the server-rendered chrome. */
async function drawn(page: Page): Promise<void> {
	await page.waitForSelector("#cb-filter", { timeout: REVIEW_PAINT_MS });
}

/** The two ways a case touches the page's drafts: read them, and seed an older shape of one. */
export async function storedDrafts(page: Page): Promise<Record<string, Record<string, unknown>>> {
	return page.evaluate(() =>
		JSON.parse(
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

/** The page's stream, stood in for: an `EventSource` that opens nothing and takes its frames from a case. */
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

/** Hand one frame to every open stream, the way the socket would. */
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

/** The fixture's page opened in a fresh tab, waited on its first paint. */
async function openReviewPage(
	browser: Browser,
	fixture: ReviewPageFixture,
	options: { stream?: boolean } = {},
): Promise<Page> {
	const page = await browser.newPage({ viewport: VIEWPORT, reducedMotion: "reduce" });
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
	if (options.stream === true) await page.addInitScript(STREAM_STUB);
	await page.goto(fixture.url, { waitUntil: "load" });
	await drawn(page);
	return page;
}

/** One fixture and a fresh tab: the page is closed with the fixture when the case ends. */
export async function withReviewPage(
	browser: Browser,
	run: (page: Page, fixture: ReviewPageFixture) => Promise<void>,
	options: SnapshotOptions = {},
	seed: readonly SeedComment[] = [],
	live = false,
	fileText: DiffLine[] = [],
	lifetime?: { graceMs: number },
): Promise<void> {
	const fixture = await mountReviewPage(options, seed, fileText, lifetime);
	const page = await openReviewPage(browser, fixture, { stream: live });
	try {
		await run(page, fixture);
	} finally {
		await page.close().catch(() => undefined);
		await fixture.close();
	}
}

interface FileAddressOptions {
	side?: string;
	line?: number;
}

/** The address of one file's whole text, on the origin the review page was served from. */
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

interface FilePageOptions {
	fileText: DiffLine[];
	rel?: string;
	line?: number;
	side?: string;
	comments?: readonly SeedComment[];
	lifetime?: { graceMs: number };
}

/** The fixture's whole-file mode: the page opened, its whole mode drawn, and the case run. */
export async function withFilePage(
	browser: Browser,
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
	await page.locator(".bf-textarea").fill(text);
}

/** Wait until a fixture predicate holds, within a budget: a condition the case names, not a sleep. */
export async function waitFor(predicate: () => boolean, budgetMs: number = REVIEW_PAINT_MS): Promise<void> {
	const started = Date.now();
	while (!predicate()) {
		if (Date.now() - started >= budgetMs) throw new Error("waitFor timeout");
		await new Promise<void>((resolve) => setTimeout(resolve, 5));
	}
}

/** The browser a review suite drives. */
export async function launchReviewBrowser(): Promise<Browser> {
	if (REVIEW_CHROME === undefined) throw new Error("no browser on this machine: PI_CHROME names one");
	return launchChrome(REVIEW_CHROME);
}

/** The sliver of the document a case's predicate reads. */
export interface ReviewDom {
	document: {
		querySelector(selector: string): ReviewNode | null;
		querySelectorAll(selector: string): ArrayLike<ReviewNode>;
		getElementById(id: string): ReviewNode | null;
	};
	location: { hash: string };
	getComputedStyle(node: ReviewNode): { borderLeftWidth: string; borderTopWidth: string; paddingBottom: string };
}

/** A node's box: the four edges, and the two sizes a layout case measures. */
interface ReviewBox {
	top: number;
	bottom: number;
	left: number;
	right: number;
	width: number;
	height: number;
}

/** One node as a predicate reads it: its box, the attributes the page marks it with, its style. */
interface ReviewNode {
	querySelector(selector: string): ReviewNode | null;
	getAttribute(name: string): string | null;
	getBoundingClientRect(): ReviewBox;
	textContent: string | null;
	hidden: boolean;
	scrollWidth: number;
	clientWidth: number;
	offsetHeight: number;
	scrollTop: number;
	style: { getPropertyValue(name: string): string };
}
