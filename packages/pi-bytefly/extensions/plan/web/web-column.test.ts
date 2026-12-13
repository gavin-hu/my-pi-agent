/**
 * The notes column's position alongside the plan.
 *
 * Two scroll boxes, one document: a note's y is its block's y, so the column is driven from the plan's
 * scroll rather than scrolled by a reader. The cases here are the ones that were wrong when the pad
 * carried a scroll position instead of a distance — a card that stopped following once its block left
 * the column's top, and a column a wheel could desync — plus the stacked row, where there is one box
 * and the reader owns it.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	launchReviewBrowser,
	mountReview,
	openPlanTab,
	reviewNote,
	REVIEW_CHROME,
	REVIEW_PAGE,
	REVIEW_PAINT_MS,
} from "../../../../../test/helpers/plan-browser.ts";
import type { TestBrowser } from "../../../../../test/helpers/browser.ts";
import type { Page } from "playwright-core";
import { reviewSuite } from "../../../../../test/helpers/fixtures/plan-web.ts";

let browser: TestBrowser;
// The suite's own afterEach closes every review a case opened; this file writes none through `start`.
reviewSuite();

beforeAll(async () => {
	browser = await launchReviewBrowser();
}, 30_000);
afterAll(async () => {
	await browser?.close();
}, 30_000);

/** One viewport state of the page: where each thread and its block sit, and what the column shows. */
interface ColumnState {
	planScroll: number;
	columnScroll: number;
	overflow: string;
	threads: Array<{ line: number; cardTop: number; blockTop: number; pad: number }>;
}

/** One read of the filtered page: the two scroll positions and every thread's line. */
interface FilterState {
	planScroll: number;
	columnScroll: number;
	threads: Array<{ line: number; hidden: boolean; cardTop: number; blockTop: number; pad: number }>;
}

/**
 * The states a case reads: each scroll target, in order, after two frames so the drive has run.
 *
 * Serialized into the page, so the document arrives through `globalThis` by name — this project's
 * TypeScript has no DOM lib, the same reason the other page suites write their probes this way.
 */
function states(targets: readonly number[]): string {
	return `(function (targets) {
	var plan = document.getElementById("plan");
	var list = document.querySelector("#review-notes .bf-aside__list");
	function frame() {
		return new Promise(function (resolve) {
			requestAnimationFrame(function () { requestAnimationFrame(resolve); });
		});
	}
	function read() {
		var threads = [].map.call(document.querySelectorAll("#review-notes .bf-comments[data-line]"), function (box) {
			var line = box.getAttribute("data-line");
			var block = document.querySelector('#plan .bf-block[data-line="' + line + '"]');
			var pad = box.previousElementSibling;
			return {
				line: Number(line),
				cardTop: Math.round(box.getBoundingClientRect().top),
				blockTop: block ? Math.round(block.getBoundingClientRect().top) : -1,
				pad: pad ? Math.round(pad.getBoundingClientRect().height) : 0
			};
		});
		return {
			planScroll: Math.round(plan.scrollTop),
			columnScroll: Math.round(list.scrollTop),
			overflow: getComputedStyle(list).overflowY,
			threads: threads
		};
	}
	return (async function () {
		var out = [];
		for (var index = 0; index < targets.length; index += 1) {
			plan.scrollTop = targets[index];
			await frame();
			out.push(read());
		}
		return out;
	})();
})(${JSON.stringify(targets)})`;
}

/** The two scroll positions after two frames: what the wheel moved, and the drive's answer to it. */
function scrollOf(): string {
	return `new Promise(function (resolve) {
		requestAnimationFrame(function () { requestAnimationFrame(function () {
			var plan = document.getElementById("plan");
			var list = document.querySelector("#review-notes .bf-aside__list");
			resolve({ planScroll: Math.round(plan.scrollTop), columnScroll: Math.round(list.scrollTop) });
		}); });
	})`;
}

/** Puts the mouse in the middle of the notes column: the box a reader points at to move the page. */
async function pointAtColumn(page: Page): Promise<void> {
	const box = await page.$eval("#review-notes .bf-aside__list", (node) => node.getBoundingClientRect().toJSON());
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
}

/** A plan taller than any of the widths: sixty blocks, notes near the top, middle and bottom. */
const TALL = {
	...REVIEW_PAGE,
	blocks: Array.from({ length: 60 }, (_, index) => ({
		start: index,
		end: index,
		...(index === 0
			? { kind: "heading" as const, level: 1, text: "Part one", lines: [] }
			: { kind: "paragraph" as const, lines: [`Line ${index + 1} of a plan long enough to scroll.`] }),
		section: "context",
	})),
	outline: [{ id: "s-0", line: 0, level: 1, text: "Part one" }],
	notes: [
		reviewNote(2, "A note on the third line."),
		reviewNote(25, "A note in the middle."),
		reviewNote(45, "A note low down."),
	],
};

const SCROLLS = [0, 400, 800, 1200, 1600, 2000] as const;

/** A filtered view that still scrolls: every third block carries a note, and each paragraph is ten lines. */
const NOTED = {
	...REVIEW_PAGE,
	blocks: Array.from({ length: 24 }, (_, index) => ({
		start: index,
		end: index,
		...(index === 0
			? { kind: "heading" as const, level: 1, text: "Part one", lines: [] }
			: {
					kind: "paragraph" as const,
					lines: Array.from({ length: 10 }, (_, line) => `Line ${index}.${line + 1} of a plan long enough to scroll.`),
				}),
		section: "context",
	})),
	outline: [{ id: "s-0", line: 0, level: 1, text: "Part one" }],
	notes: Array.from({ length: 8 }, (_, index) => reviewNote(index * 3 + 2, `A note on line ${index * 3 + 2}.`)),
};
/** Notes the fixture carries, which is the Comments view's block count. */
const NOTED_COUNT = NOTED.notes.length;

describe.skipIf(REVIEW_CHROME === undefined)("the column beside the plan", () => {
	for (const width of [1440, 1280, 1000]) {
		test(`keeps every card beside its block at ${width}`, async () => {
			// The bug this replaces: the pad was clamped at 0, so once a block scrolled above the column's
			// top its card parked at that top and the column never moved again — the plan scrolled, the
			// notes did not. A card is now either on its block's line, or as close as a pad that cannot be
			// negative allows, and it keeps moving with the plan either way.
			const tall = await mountReview(TALL);
			const page = await openPlanTab(browser, tall.url, { width, height: 900 });
			try {
				await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
				const rows = (await page.evaluate(states(SCROLLS))) as ColumnState[];
				expect(
					rows.map((row) => row.planScroll),
					"the page took every scroll",
				).toEqual([...SCROLLS]);
				const drift = rows.flatMap((row) =>
					row.threads.flatMap((thread) => {
						const delta = thread.cardTop - thread.blockTop;
						// A clamped pad is the one honest miss: the card is drawn as high as the column's
						// content goes, never above it.
						if (thread.pad === 0) return delta >= -1 ? [] : [`line ${thread.line} at ${row.planScroll}: ${delta}`];
						return Math.abs(delta) <= 1 ? [] : [`line ${thread.line} at ${row.planScroll}: ${delta}`];
					}),
				);
				expect(drift, "every card sits on its block's line").toEqual([]);
				// The dead zone: the top card must keep moving up once its block is above the column's
				// top. Parked, it would read the same number at every scroll from 400 on.
				const top = rows.map((row) => row.threads[0]?.cardTop ?? 0);
				expect(top[1], `the top card follows the plan down, ${top[0]} → ${top[1]}`).toBeLessThan(top[0] ?? 0);
				expect(top.at(-1), `and it does not stop, ${top[1]} → ${top.at(-1)}`).toBeLessThan(top[1] ?? 0);
			} finally {
				await page.goto("about:blank");
				await page.close();
				await tall.close();
			}
		});
	}

	test("is driven, not scrolled: a stray scroll of the column is undone by the plan's", async () => {
		// The column has no scrollbar beside the pane, and its scrollTop is the plan's. A write from
		// anywhere else — the reader's wheel on a page that still had one, a focus move — is overwritten
		// by the next plan scroll, so two views of one document cannot disagree.
		const tall = await mountReview(TALL);
		const page = await openPlanTab(browser, tall.url, { width: 1280, height: 900 });
		try {
			await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
			const after = (await page.evaluate(`(function () {
				var plan = document.getElementById("plan");
				var list = document.querySelector("#review-notes .bf-aside__list");
				list.scrollTop = 260;
				plan.scrollTop = 600;
				return new Promise(function (resolve) {
					requestAnimationFrame(function () { requestAnimationFrame(function () {
						resolve({
							overflow: getComputedStyle(list).overflowY,
							planScroll: Math.round(plan.scrollTop),
							columnScroll: Math.round(list.scrollTop),
							delta: [].map.call(document.querySelectorAll("#review-notes .bf-comments[data-line]"), function (box) {
								var block = document.querySelector('#plan .bf-block[data-line="' + box.getAttribute("data-line") + '"]');
								return block ? Math.round(box.getBoundingClientRect().top - block.getBoundingClientRect().top) : 0;
							})
						});
					}); });
				});
			})()`)) as { overflow: string; planScroll: number; columnScroll: number; delta: number[] };
			expect(after.overflow, "the column carries no scrollbar beside the pane").toBe("hidden");
			expect(after.columnScroll, "the drive owns the column's scroll").toBe(after.planScroll);
			// A pad at 0 is the clamp again: every card is on its block's line or drawn as high as the
			// column's content allows, which at this scroll is only the notes above the viewport.
			expect(
				after.delta.filter((delta) => delta < -1),
				"no card is drawn above its block",
			).toEqual([]);
		} finally {
			await page.goto("about:blank");
			await page.close();
			await tall.close();
		}
	});

	// Beside the pane the column has no scroll of its own and the plan is not its ancestor, so a wheel
	// over it went nowhere: the drawer at 1280 and the track at 1440 are the one predicate's two layouts.
	for (const width of [1440, 1280]) {
		test(`forwards a wheel over the column to the plan at ${width}`, async () => {
			const tall = await mountReview(TALL);
			const page = await openPlanTab(browser, tall.url, { width, height: 900 });
			try {
				await pointAtColumn(page);
				await page.mouse.wheel(0, 300);
				const after = (await page.evaluate(scrollOf())) as { planScroll: number; columnScroll: number };
				expect(after.planScroll, `the wheel scrolled the plan at ${width}`).toBeGreaterThan(0);
				const drift = Math.abs(after.columnScroll - after.planScroll);
				expect(drift, `the drive followed at ${width}`).toBeLessThanOrEqual(1);
			} finally {
				await page.goto("about:blank");
				await page.close();
				await tall.close();
			}
		});
	}

	test("reads a line-mode wheel as lines, not pixels", async () => {
		// A mouse in Chromium sends pixels, so lines reach the page only as an event it dispatches
		// itself — and that event must come back prevented: the plan moved, not a box under the pointer.
		const tall = await mountReview(TALL);
		const page = await openPlanTab(browser, tall.url, { width: 1280, height: 900 });
		try {
			const after = (await page.evaluate(`(function () {
				var plan = document.getElementById("plan");
				var list = document.querySelector("#review-notes .bf-aside__list");
				var event = new WheelEvent("wheel", { deltaY: 3, deltaMode: 1, bubbles: true, cancelable: true });
				list.dispatchEvent(event);
				return { prevented: event.defaultPrevented, planScroll: Math.round(plan.scrollTop) };
			})()`)) as { prevented: boolean; planScroll: number };
			expect(after.prevented, "the forward consumed the wheel").toBe(true);
			expect(after.planScroll, "three lines are three steps of sixteen").toBe(48);
		} finally {
			await page.goto("about:blank");
			await page.close();
			await tall.close();
		}
	});

	test("a stacked row keeps the wheel for itself", async () => {
		// At the phone's width the column is a row under the pane with its own scrollbar, so the forward
		// is off: the wheel scrolls the row it points at, and the plan behind it does not move. The
		// fixture is the noted one, because a row of three cards is too short to scroll at all.
		const noted = await mountReview(NOTED);
		const page = await openPlanTab(browser, noted.url, { width: 390, height: 900 });
		try {
			await pointAtColumn(page);
			await page.mouse.wheel(0, 300);
			const after = (await page.evaluate(scrollOf())) as { planScroll: number; columnScroll: number };
			expect(after.planScroll, "the plan behind the row did not move").toBe(0);
			expect(after.columnScroll, "the row took the wheel").toBeGreaterThan(0);
		} finally {
			await page.goto("about:blank");
			await page.close();
			await noted.close();
		}
	});

	test("measures the filtered page: a card stays on its block in the Comments view", async () => {
		// `renderAll` used to measure before `syncView` applied the view, so every pad was a distance in
		// the document the frame built — unchanged blocks and diff halves still laid out. The filter then
		// hid them, and the cards kept the positions of a page nobody sees. This reads the browser's boxes
		// in the one view whose filter rewrites the document, at the desk and in the drawer; at 1000 the
		// switch lives in the band, and shutting the band is what brings the drawer back.
		for (const width of [1280, 1000]) {
			const tall = await mountReview(NOTED);
			const page = await openPlanTab(browser, tall.url, { width, height: 900 });
			try {
				await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
				if (width <= 1180) await page.click("#review-sections > summary");
				await page.click('[data-value="comments"]');
				if (width <= 1180) {
					await page.click("#review-sections > summary");
					await page.waitForSelector("#review-notes", { state: "visible" });
				}
				const states = (await page.evaluate(`(function () {
					var plan = document.getElementById("plan");
					var list = document.querySelector("#review-notes .bf-aside__list");
					function frame() {
						return new Promise(function (resolve) {
							requestAnimationFrame(function () { requestAnimationFrame(resolve); });
						});
					}
					function read() {
						return {
							planScroll: Math.round(plan.scrollTop),
							columnScroll: Math.round(list.scrollTop),
							threads: [].map.call(document.querySelectorAll("#review-notes .bf-comments[data-line]"), function (box) {
								var block = document.querySelector('#plan .bf-block[data-line="' + box.getAttribute("data-line") + '"]');
								var pad = box.previousElementSibling;
								return {
									line: Number(box.getAttribute("data-line")),
									hidden: box.hidden,
									cardTop: Math.round(box.getBoundingClientRect().top),
									blockTop: block ? Math.round(block.getBoundingClientRect().top) : -1,
									pad: pad ? Math.round(pad.getBoundingClientRect().height) : 0
								};
							})
						};
					}
					return (async function () {
						await frame();
						var top = read();
						plan.scrollTop = plan.scrollHeight;
						await frame();
						return { top: top, end: read() };
					})();
				})()`)) as { top: FilterState; end: FilterState };
				const kept = (state: FilterState): FilterState["threads"] =>
					state.threads.filter((thread) => thread.hidden !== true);
				const drift = (state: FilterState): string[] =>
					kept(state).flatMap((thread) => {
						const delta = thread.cardTop - thread.blockTop;
						if (thread.pad === 0) return delta >= -1 ? [] : [`line ${thread.line}: ${delta}`];
						return Math.abs(delta) <= 1 ? [] : [`line ${thread.line}: ${delta}`];
					});
				expect(kept(states.top).length, `the filter kept the noted blocks at ${width}`).toBe(NOTED_COUNT);
				expect(drift(states.top), `every card on its block at ${width}`).toEqual([]);
				// The tail is measured on the filtered page too: at the end the drive still reaches the
				// plan's last line instead of clamping short.
				expect(states.end.planScroll, `the plan took the scroll at ${width}`).toBeGreaterThan(0);
				expect(
					Math.abs(states.end.columnScroll - states.end.planScroll),
					`the column follows to the end at ${width}`,
				).toBeLessThanOrEqual(1);
				expect(drift(states.end), `and every card is still on its block at ${width}`).toEqual([]);
			} finally {
				await page.goto("about:blank");
				await page.close();
				await tall.close();
			}
		}
	});

	test("is a row of its own under the plan, with no pads and its own scrollbar", async () => {
		// Stacked, the two boxes scroll apart and there is nothing to line up, so the pads are cleared
		// and the reader scrolls the row. The layout predicate is the column's left edge against the
		// plan's, which is why this width is the one that clears instead of writing.
		const tall = await mountReview(TALL);
		const page = await openPlanTab(browser, tall.url, { width: 390, height: 900 });
		try {
			await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
			const rows = (await page.evaluate(states([0, 600]))) as ColumnState[];
			expect(rows[0]?.overflow, "a stacked column scrolls itself").toBe("auto");
			expect(
				rows.flatMap((row) => row.threads.map((thread) => thread.pad)),
				"a stacked column draws flush",
			).toEqual(rows.flatMap((row) => row.threads.map(() => 0)));
			expect(
				rows.map((row) => row.columnScroll),
				"the plan's scroll does not drive the row",
			).toEqual([0, 0]);
		} finally {
			await page.goto("about:blank");
			await page.close();
			await tall.close();
		}
	});
});
