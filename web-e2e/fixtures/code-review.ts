/**
 * The shipped code review page in a browser, over a snapshot a case can move.
 *
 * The e2e package owns its fixture surface: the worker's one `/code` page mount, a fresh page per
 * case with the shared stream stub, and the per-test review store/current seeded through the
 * mount's mutable seam. A frame is pushed straight into the page's stub stream.
 */

import type { Page } from "@playwright/test";
import type { DiffLine } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/parse.ts";
import type { ReviewSnapshot } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/read.ts";
import {
	presetScope,
	type ReviewPreset,
	type ReviewScope,
} from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/scope.ts";
import type { ReviewCurrent } from "@gavin-hu/pi-bytefly-code/extensions/codebase/transport/review/current.ts";
import { createReviewStore } from "@gavin-hu/pi-bytefly-code/extensions/codebase/comment/store.ts";
import { DEFAULT_CONFIG } from "@gavin-hu/pi-bytefly-code/extensions/codebase/config/browse.ts";
import { presetHref } from "@gavin-hu/pi-bytefly-code/extensions/codebase/transport/review/links.ts";
import type { ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { VIEWPORT } from "../playwright.config.ts";
import { type CodeActive, codeSlot, resetCodeRoot } from "./browse.ts";
import { awaitTrackedStream } from "./stream.ts";
import { expect, harness } from "./test.ts";

export { pushFrame } from "./stream.ts";

/** How long a page gets to paint, or to answer after an interaction. */
export const REVIEW_PAINT_MS = 10_000;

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

/** One file's real diff lines, for a case or a shot that carries its own content. */
export interface ReviewFileContent {
	rel: string;
	lines: readonly DiffLine[];
	status?: string;
}

/** A snapshot's shape a case may move: where a file starts, how tall it is, and how many files. */
export interface SnapshotOptions {
	/** The first line of the first file's hunk; default 1. */
	start?: number;
	/** Explicit files whose lines replace the generated shape when given. */
	content?: readonly ReviewFileContent[];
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
	if (options.content !== undefined) {
		const files = options.content.map((file) => {
			const add = file.lines.filter((line) => line.kind === "add").length;
			const del = file.lines.filter((line) => line.kind === "del").length;
			return {
				rel: file.rel,
				status: file.status ?? "M",
				add,
				del,
				binary: false,
				truncated: false,
				lines: [...file.lines],
			};
		});
		return {
			scope: comparisonOf("branch"),
			label: "main...HEAD",
			files,
			omitted: 0,
			insertions: files.reduce((sum, file) => sum + file.add, 0),
			deletions: files.reduce((sum, file) => sum + file.del, 0),
			fingerprint,
		};
	}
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
	/** The grace seam's event: resolves when the server arms the closed-tab grace. */
	graceDue(): Promise<void>;
	fireGrace(): void;
}

/** One comment a case starts the page with. */
export interface SeedComment {
	rel: string;
	line: number;
	side?: "new" | "old";
	body: string;
}

/** Serve one review page over the worker `/code` mount, resetting its slot for this test. */
export async function mountReviewPage(
	options: SnapshotOptions = {},
	seed: readonly SeedComment[] = [],
	fileText: DiffLine[] = [],
	_lifetime?: { graceMs: number },
	meta?: { repo?: string; root?: string },
): Promise<ReviewPageFixture> {
	const slot = await codeSlot();
	const tree = resetCodeRoot();
	Object.assign(slot.config, { ...DEFAULT_CONFIG, live: false });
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
		place: () => ({ root: meta?.root ?? "/tmp/probe", repo: meta?.repo ?? "probe" }),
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
	let cancelPending: (() => void) | undefined;
	const waiters: Array<() => void> = [];
	const schedule: ArmTimer = (_ms, run) => {
		let live = true;
		const fire = () => {
			if (!live) return;
			live = false;
			pendingGrace = undefined;
			cancelPending = undefined;
			run();
		};
		pendingGrace = fire;
		const cancel = () => {
			live = false;
			pendingGrace = undefined;
			if (cancelPending === cancel) cancelPending = undefined;
		};
		cancelPending = cancel;
		for (const resolve of waiters.splice(0)) resolve();
		return cancel;
	};
	const active: CodeActive = {
		part: { store, current },
		onAbandoned: () => {
			abandoned += 1;
		},
		schedule,
		cancelGrace: () => {
			cancelPending?.();
		},
	};
	slot.active = active;
	slot.page.reroot(tree);
	const url = `${slot.page.origin}${presetHref("branch")}`;
	let closed = false;
	const close = async () => {
		if (closed) return;
		closed = true;
		if (slot.active === active) {
			active.cancelGrace?.();
			slot.active = undefined;
		}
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
		graceDue: () =>
			pendingGrace !== undefined ? Promise.resolve() : new Promise<void>((resolve) => waiters.push(resolve)),
		fireGrace: () => pendingGrace?.(),
	};
}

/** The page's own first paint: the filter control of the server-rendered chrome. */
async function drawn(page: Page): Promise<void> {
	await expect(page.locator("#cb-filter")).toBeAttached({ timeout: REVIEW_PAINT_MS });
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

/** The fixture's page opened in a fresh tab, waited on its first paint and stream attach. */
async function openReviewPage(fixture: ReviewPageFixture): Promise<Page> {
	const page = await harness().newPage({ viewport: VIEWPORT, reducedMotion: "reduce" }, { trackStreams: true });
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
	await page.goto(fixture.url, { waitUntil: "load" });
	await drawn(page);
	await awaitTrackedStream(page);
	return page;
}

/** One fixture and a fresh tab: the page is closed with the fixture when the case ends. */
export async function withReviewPage(
	run: (page: Page, fixture: ReviewPageFixture) => Promise<void>,
	options: SnapshotOptions = {},
	seed: readonly SeedComment[] = [],
	_live = false,
	fileText: DiffLine[] = [],
	lifetime?: { graceMs: number },
): Promise<void> {
	const fixture = await mountReviewPage(options, seed, fileText, lifetime);
	const page = await openReviewPage(fixture);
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
	run: (page: Page, fixture: ReviewPageFixture, token: string) => Promise<void>,
	options: FilePageOptions,
): Promise<void> {
	await withReviewPage(
		async (page, fixture) => {
			const token = await islandToken(page);
			await page.goto(
				fileAddress(fixture.url, options.rel ?? "a.ts", {
					...(options.line === undefined ? {} : { line: options.line }),
					...(options.side === undefined ? {} : { side: options.side }),
				}),
				{ waitUntil: "load" },
			);
			await expect(page.locator("pre.bf-code--numbered, .rv-file__note").first()).toBeAttached({
				timeout: REVIEW_PAINT_MS,
			});
			await awaitTrackedStream(page);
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
