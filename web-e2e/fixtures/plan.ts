/**
 * The shipped plan review page in a browser, over one worker-persistent `/plan/probe` mount.
 *
 * The e2e package owns its fixture surface: the shipped router answers over the worker's socket,
 * a fresh page is opened at the requested viewport with the shared stream stub, and the per-test
 * review data and overrides live in the mount's mutable slot. A frame is pushed straight into the
 * tabs opened for the slot; closing a review clears the slot and never releases the mount.
 */

import type { HttpMount } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import type { Page } from "@playwright/test";
import {
	handleReviewRequest,
	type ReviewContext,
	type SaveResult,
} from "@gavin-hu/pi-bytefly/extensions/plan/web/web-router.ts";
import type { ReviewPageData } from "@gavin-hu/pi-bytefly/extensions/plan/web/web-page.ts";
import type { PlacedNote } from "@gavin-hu/pi-bytefly/extensions/plan/doc/notes.ts";
import type { PlanNote } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import { VIEWPORT } from "../playwright.config.ts";
import { pushToPages } from "./stream.ts";
import { expect, harness } from "./test.ts";

/** How long a page gets to paint what its fixture holds. */
export const REVIEW_PAINT_MS = 10_000;

/** The prefix the fixture review answers under: the review's own `/plan/<id>` shape. */
export const REVIEW_MOUNT_BASE = "/plan/probe";

/** The document's shape, declared once in `dom.ts`. */
export type { Doc } from "./dom.ts";

/** One note as the island carries it: the record, and the line the plan places it under. */
export function reviewNote(line: number, text: string, extra: Partial<PlanNote> = {}): PlacedNote {
	return {
		note: { at: "2026-12-09T10:00:00.000Z", section: "context", text, ...extra },
		line,
	};
}

/** One note as a request carries it: the record alone. */
export function postedNote(section: string, text: string, extra: Partial<PlanNote> = {}): PlanNote {
	return { at: "2026-12-09T10:00:00.000Z", section, text, ...extra };
}

const REVIEW_NOTE: PlacedNote = reviewNote(3, "needs a rollback step");

/** The page the suites serve: two sections, one stored comment, and a step list to count. */
export const REVIEW_PAGE: ReviewPageData = {
	base: REVIEW_MOUNT_BASE,
	title: "Add rate limiting",
	path: "~/.pi/agent/plans/probe/add-rate-limiting.md",
	round: 0,
	blocks: [
		{ start: 0, end: 0, kind: "heading", lines: ["# Add rate limiting"], level: 1, text: "Add rate limiting" },
		{ start: 1, end: 1, kind: "paragraph", lines: ["Start with the token bucket."], section: "context" },
		{ start: 2, end: 2, kind: "blank", lines: [], section: "context" },
		{ start: 3, end: 3, kind: "heading", lines: ["## Rollout"], level: 2, text: "Rollout", section: "context" },
		{ start: 4, end: 4, kind: "paragraph", lines: ["Ship behind a flag."], section: "context" },
	],
	notes: [REVIEW_NOTE],
	promise: [],
	proof: { run: 0, judged: 0 },
	outline: [
		{ id: "s-0", line: 0, level: 1, text: "Add rate limiting" },
		{ id: "s-3", line: 3, level: 2, text: "Rollout" },
	],
	steps: { done: 1, total: 3 },
	code: {},
	limits: { notes: 200, note: 2000, quote: 500 },
	canApprove: true,
	approval: { steps: 2, judged: 0, setsGoal: true },
	role: "owner",
	token: "tok",
	rev: "rev-1",
};

/** One review on the worker mount: where it is, how a case writes a frame, and the close it owns. */
export interface ReviewMount {
	origin: string;
	url: string;
	push(kind: "plan" | "comment", facts?: { round?: number; rev?: string; count?: number }): void;
	close(): Promise<void>;
}

/** The review's own router, answering the shipped page and its script over HTTP. */
function context(page: () => ReviewPageData): ReviewContext {
	return {
		caller: (token) => (token === "tok" ? { role: "owner" } : undefined),
		canApprove: () => true,
		page: async () => page(),
		save: async (): Promise<SaveResult> => ({ ok: true, rev: "rev-1" }),
		draft: async (): Promise<SaveResult> => ({ ok: true, rev: "rev-1" }),
		discardDrafts: async (): Promise<SaveResult> => ({ ok: true, rev: "rev-1" }),
		onAnswer: () => {},
		revisions: async () => ({ revs: [] }),
		revision: async () => undefined,
	};
}

/** One test's review slot over the worker mount. */
interface PlanSlot {
	readonly mounted: HttpMount;
	readonly origin: string;
	readonly base: string;
	ctx?: ReviewContext;
	tabs: Set<Page>;
}

/** Create (once per worker) the `/plan/probe` mount every plan test shares. */
async function planSlot(): Promise<PlanSlot> {
	const app = harness().app;
	return app.slot<PlanSlot>("plan", async () => {
		const slot: PlanSlot = {
			mounted: { base: "", origin: "", port: 0, attach: () => () => {}, release: async () => {} },
			origin: "",
			base: REVIEW_MOUNT_BASE,
			tabs: new Set(),
		};
		const outcome = await app.mount({
			session: "web-e2e-plan",
			prefix: REVIEW_MOUNT_BASE,
			maxBodyBytes: 1024 * 1024,
			async handler(request) {
				if (slot.ctx === undefined) {
					return { result: { status: 503, headers: {}, body: "no active review" } };
				}
				const answer = await handleReviewRequest(slot.ctx, request.method, request.url, request.headers, request.body);
				if (!answer.stream) return { result: answer };
				return { result: answer, openSink: () => () => {} };
			},
		});
		if (outcome.kind === "refused") throw new Error(outcome.reason);
		Object.assign(slot, {
			mounted: outcome.mount,
			origin: outcome.mount.origin,
			base: outcome.mount.base,
		});
		app.onReset(() => {
			slot.ctx = undefined;
			slot.tabs.clear();
		});
		app.onTeardown(() => outcome.mount.release());
		return slot;
	});
}

/** Wait until the page has drawn the rail's blocks. */
export async function drawnReview(page: Page, budgetMs: number = REVIEW_PAINT_MS): Promise<void> {
	await expect(page.locator("#plan .bf-block[id]").first()).toBeAttached({ timeout: budgetMs });
}

/** One fresh test-scoped page on a mount's origin. */
export async function openPlanTab(url: string, size?: { width: number; height: number }): Promise<Page> {
	const slot = await planSlot();
	const page = await harness().newPage({
		viewport: size ?? VIEWPORT,
		reducedMotion: "reduce",
	});
	slot.tabs.add(page);
	page.on("close", () => slot.tabs.delete(page));
	await page.goto(url, { waitUntil: "load" });
	await drawnReview(page);
	return page;
}

/** One fresh tab on the served review at the default size. */
export async function openReview(url: string): Promise<Page> {
	return openPlanTab(url);
}

/** One review mounted for the current test: where it is, how a case writes a frame, and its close. */
export async function mountReview(
	page: ReviewPageData | (() => ReviewPageData),
	overrides: Partial<ReviewContext> = {},
): Promise<ReviewMount> {
	const slot = await planSlot();
	const current = typeof page === "function" ? page : () => page;
	const ctx = { ...context(current), ...overrides };
	slot.tabs.clear();
	slot.ctx = ctx;
	const mountState = ctx;
	const origin = slot.origin;
	const base = slot.base;
	let closed = false;
	const close = async (): Promise<void> => {
		if (closed) return;
		closed = true;
		if (slot.ctx === mountState) {
			slot.ctx = undefined;
			slot.tabs.clear();
		}
	};
	return {
		origin,
		url: `${origin}${base}/?token=tok`,
		close,
		push: (kind, facts) => {
			const frame = facts === undefined ? kind : JSON.stringify({ kind, ...facts });
			void pushToPages(slot.tabs, frame).catch(() => undefined);
		},
	};
}

/** A phone page's three rows, and the two boxes a clipped column takes away first. */
interface ReviewRows {
	band: number;
	aside: number;
	list: number;
	cardVisible: boolean;
	doorInside: boolean;
}

/** One served review at a phone's width, measured and closed. */
export async function reviewRowsAt(url: string, width: number): Promise<ReviewRows> {
	const page = await openPlanTab(url, { width, height: 844 });
	try {
		return (await page.evaluate(`(function () {
			function box(selector) { var node = document.querySelector(selector); return node ? node.getBoundingClientRect() : null; }
			var band = box(".bf-app__sidebar"), aside = box(".bf-app__aside"), list = box("#review-notes .bf-aside__list");
			var card = box("#review-notes .bf-comment"), door = box("#note-add");
			return {
				band: band ? Math.round(band.height) : 0,
				aside: aside ? Math.round(aside.height) : 0,
				list: list ? Math.round(list.height) : 0,
				cardVisible: !!(card && list && card.top >= list.top - 1 && card.bottom <= list.bottom + 1),
				doorInside: !!(door && aside && door.top >= aside.top - 1 && door.bottom <= aside.bottom + 1)
			};
		})()`)) as ReviewRows;
	} finally {
		await page.close().catch(() => undefined);
	}
}

interface ReviewIsland {
	title: string;
	token: string;
	role: "owner" | "viewer";
	rev: string;
	canApprove: boolean;
	notes: PlacedNote[];
	steps: { done: number; total: number };
	outline: Array<{ id: string; line: number; level: number; text: string; changed?: boolean; removed?: number }>;
	changed?: number[];
	blockMarks?: boolean;
	code: Record<string, string[]>;
	limits: { notes: number; note: number; quote: number };
	blocks: Array<{ start: number; lines: string[] }>;
}

/** The island a reader's page is built from, read from served or fetched HTML. */
export function islandOf(html: string): ReviewIsland {
	const match = /<script type="application\/json" id="review-data">([\s\S]*?)<\/script>/.exec(html);
	if (!match) throw new Error("review data island missing");
	return JSON.parse(match[1] ?? "") as ReviewIsland;
}
