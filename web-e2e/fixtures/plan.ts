/**
 * The shipped plan review page in a browser, with its stream in the case's hands.
 *
 * The e2e package owns its fixture surface: one loopback server per case, the shipped router
 * answering over it, a fresh page at the requested viewport, and the stream sinks a case can write
 * a frame into. No `test/` import — the fixture is rebuilt from the product's own exports.
 */

import type { HttpMount } from "@gavin-hu/pi-bytefly/lib/surface/http/index.ts";
import type { Page } from "@playwright/test";
import {
	handleReviewRequest,
	type ReviewContext,
	type SaveResult,
} from "@gavin-hu/pi-bytefly/extensions/plan/web/web-router.ts";
import type { ReviewPageData } from "@gavin-hu/pi-bytefly/extensions/plan/web/web-page.ts";
import type { PlacedNote } from "@gavin-hu/pi-bytefly/extensions/plan/doc/notes.ts";
import type { PlanNote } from "@gavin-hu/pi-bytefly/extensions/plan/ledger.ts";
import { VIEWPORT } from "../playwright.config.ts";
import { harness } from "./test.ts";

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
	approval: { steps: 2, setsGoal: true },
	role: "owner",
	token: "tok",
	rev: "rev-1",
};

/** One review on a loopback port: where it is, how a case writes a frame, and the close it owns. */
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
		onAnswer: () => {},
		revisions: async () => ({ revs: [] }),
		revision: async () => undefined,
	};
}

/** One fresh test-scoped page on a mount's origin. */
export async function openPlanTab(url: string, size?: { width: number; height: number }): Promise<Page> {
	const page = await harness().newPage({
		viewport: size ?? VIEWPORT,
		reducedMotion: "reduce",
	});
	await page.goto(url, { waitUntil: "load" });
	await drawnReview(page);
	return page;
}

/** One fresh tab on the served review at the default size. */
export async function openReview(url: string): Promise<Page> {
	return openPlanTab(url);
}

/** The state the gate polls: the document finished and the rail's blocks in it. */
function drawnState(): boolean {
	const page = globalThis as unknown as {
		document: { readyState: string; querySelectorAll(selector: string): { length: number } };
	};
	return page.document.readyState === "complete" && page.document.querySelectorAll("#plan .bf-block[id]").length > 0;
}

/** Wait until the page has drawn the rail. */
export async function drawnReview(page: Page, budgetMs: number = REVIEW_PAINT_MS): Promise<void> {
	await page.waitForFunction(drawnState, undefined, { timeout: budgetMs });
}

/** One review mounted for the current test: where it is, how a case writes a frame, and its close. */
export async function mountReview(
	page: ReviewPageData | (() => ReviewPageData),
	overrides: Partial<ReviewContext> = {},
): Promise<ReviewMount> {
	const current = typeof page === "function" ? page : () => page;
	const ctx = { ...context(current), ...overrides };
	const sinks = new Set<{ write(frame: string): void }>();
	const bound = harness();
	const outcome = await bound.mount({
		session: "web-e2e-plan",
		prefix: REVIEW_MOUNT_BASE,
		maxBodyBytes: 1024 * 1024,
		async handler(request) {
			const answer = await handleReviewRequest(ctx, request.method, request.url, request.headers, request.body);
			if (!answer.stream) return { result: answer };
			return {
				result: answer,
				openSink: (sink) => {
					sinks.add(sink);
					return () => sinks.delete(sink);
				},
			};
		},
	});
	if (outcome.kind === "refused") throw new Error(outcome.reason);
	const mounted: HttpMount = outcome.mount;
	const origin = mounted.origin;
	const base = mounted.base;
	let closed = false;
	const close = async (): Promise<void> => {
		if (closed) return;
		closed = true;
		sinks.clear();
		await mounted.release().catch(() => undefined);
	};
	bound.register(close);
	return {
		origin,
		url: `${origin}${base}/?token=tok`,
		close,
		push: (kind, facts) => {
			const frame = facts === undefined ? kind : JSON.stringify({ kind, ...facts });
			for (const sink of sinks) sink.write(`data: ${frame}\n\n`);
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
