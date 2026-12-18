/**
 * The plan review page's rail, notes column and outline scroll mark, driven in headless Chrome.
 *
 * Carries the kept browser cases of the retired `web-rail.test.ts`, `web-column.test.ts` and
 * `web-outline-live.test.ts` (its scroll-mark cases), migrated from `tests/plan/rail.e2e.ts`.
 * Static rail geometry and colours, the row-height cases and the folded band geometry are the
 * plan visual matrix's; the switch caption's viewer markup lives in `web-markup.test.ts`. Every
 * browser action and DOM read goes through `ReviewPage`.
 */

import { describe, expect, test } from "../../../fixtures/test.ts";
import type { ReviewPageData } from "@gavin-hu/pi-bytefly/extensions/plan/web/web-page.ts";
import { mountReview, openPlanTab, REVIEW_PAGE, REVIEW_PAINT_MS, reviewNote } from "../../../fixtures/plan.ts";
import { type ColumnState, type FilterState, ReviewPage } from "../../../pages/review.page.ts";

/** The contrast of two painted colours, which the page reports as rgb()/rgba() strings. */
function contrastOf(colour: string, background: string): number {
	const luminance = (value: string): number => {
		const parts = /rgba?\(([^)]+)\)/.exec(value)?.[1]?.split(",").map(Number) ?? [];
		const [r = 0, g = 0, b = 0] = parts.map((channel) => {
			const fraction = channel / 255;
			return fraction <= 0.03928 ? fraction / 12.92 : ((fraction + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const [high, low] = [luminance(colour), luminance(background)].sort((left, right) => right - left) as [
		number,
		number,
	];
	return Math.round(((high + 0.05) / (low + 0.05)) * 100) / 100;
}

async function reviewed(url: string, size?: { width: number; height: number }): Promise<ReviewPage> {
	return new ReviewPage(await openPlanTab(url, size));
}

{
	describe("the rail's hovered outline link", () => {
		test("keeps a hovered outline link's label readable", async () => {
			// Hover is a label state too, so it is measured in it rather than read out of the rule. The
			// row measured is one that is not the current one — the outline marks the section the reader
			// is in, and a marked row keeps its own selected paper — and the pair is read in the same
			// evaluation that sees the hover: the outline is repainted as the reader scrolls, so a read
			// in a second call can land on the resting row and report a transparent plane.
			const local = await mountReview(REVIEW_PAGE);
			const review = await reviewed(local.url);
			try {
				await expect(review.outlineCurrent().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
				const resting = review.restingOutlineLink();
				await resting.hover();
				await expect(resting).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)", {
					timeout: REVIEW_PAINT_MS,
				});
				const hovered = await review.restingOutlinePaint();
				const ratio = contrastOf(hovered.colour, hovered.background);
				expect(ratio, `a hovered outline link draws at ${ratio}:1, not the 4.27 it wore`).toBeGreaterThanOrEqual(4.5);
			} finally {
				await review.park();
				await review.close();
				await local.close();
			}
		});
	});
}

{
	/**
	 * The notes column's position alongside the plan.
	 *
	 * Two scroll boxes, one document: a note's y is its block's y, so the column is driven from the plan's
	 * scroll rather than scrolled by a reader. The cases here are the ones that were wrong when the pad
	 * carried a scroll position instead of a distance — a card that stopped following once its block left
	 * the column's top, and a column a wheel could desync — plus the stacked row, where there is one box
	 * and the reader owns it.
	 */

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
						lines: Array.from(
							{ length: 10 },
							(_, line) => `Line ${index}.${line + 1} of a plan long enough to scroll.`,
						),
					}),
			section: "context",
		})),
		outline: [{ id: "s-0", line: 0, level: 1, text: "Part one" }],
		notes: Array.from({ length: 8 }, (_, index) => reviewNote(index * 3 + 2, `A note on line ${index * 3 + 2}.`)),
	};
	/** Notes the fixture carries, which is the Comments view's block count. */
	const NOTED_COUNT = NOTED.notes.length;

	/**
	 * Scroll the pane to each target and read the column once the drive answered: the column's
	 * scrollTop is the fact a beside-pane drive writes, so it stands in for a frame count.
	 */
	async function scrollColumns(review: ReviewPage, targets: readonly number[]): Promise<ColumnState[]> {
		const rows: ColumnState[] = [];
		for (const target of targets) {
			await review.setPlanScrollTop(target);
			await expect(review.plan()).toHaveJSProperty("scrollTop", target);
			const max = await review.columnMaxScroll();
			await expect(review.columnList()).toHaveJSProperty("scrollTop", Math.min(target, max), {
				timeout: REVIEW_PAINT_MS,
			});
			rows.push(await review.columnState());
		}
		return rows;
	}

	describe("the column beside the plan", () => {
		for (const width of [1440, 1280, 1000]) {
			test(`keeps every card beside its block at ${width}`, async () => {
				// The bug this replaces: the pad was clamped at 0, so once a block scrolled above the column's
				// top its card parked at that top and the column never moved again — the plan scrolled, the
				// notes did not. A card is now either on its block's line, or as close as a pad that cannot be
				// negative allows, and it keeps moving with the plan either way.
				const tall = await mountReview(TALL);
				const review = await reviewed(tall.url, { width, height: 900 });
				try {
					await expect(review.blocks().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
					const rows = await scrollColumns(review, SCROLLS);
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
					await review.park();
					await review.close();
					await tall.close();
				}
			});
		}

		test("is driven, not scrolled: a stray scroll of the column is undone by the plan's", async () => {
			// The column has no scrollbar beside the pane, and its scrollTop is the plan's. A write from
			// anywhere else — the reader's wheel on a page that still had one, a focus move — is overwritten
			// by the next plan scroll, so two views of one document cannot disagree.
			const tall = await mountReview(TALL);
			const review = await reviewed(tall.url, { width: 1280, height: 900 });
			try {
				await expect(review.blocks().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
				await review.setColumnAndPlanScroll(260, 600);
				await expect(review.plan()).toHaveJSProperty("scrollTop", 600);
				const planScroll = await review.planScrollTop();
				await expect(review.columnList()).toHaveJSProperty("scrollTop", planScroll, {
					timeout: REVIEW_PAINT_MS,
				});
				const after = await review.columnState();
				expect(after.overflow, "the column carries no scrollbar beside the pane").toBe("hidden");
				expect(after.columnScroll, "the drive owns the column's scroll").toBe(after.planScroll);
				// A pad at 0 is the clamp again: every card is on its block's line or drawn as high as the
				// column's content allows, which at this scroll is only the notes above the viewport.
				expect(
					after.threads.map((thread) => thread.cardTop - thread.blockTop).filter((delta) => delta < -1),
					"no card is drawn above its block",
				).toEqual([]);
			} finally {
				await review.park();
				await review.close();
				await tall.close();
			}
		});

		// Beside the pane the column has no scroll of its own and the plan is not its ancestor, so a wheel
		// over it went nowhere: the drawer at 1280 and the track at 1440 are the one predicate's two layouts.
		for (const width of [1440, 1280]) {
			test(`forwards a wheel over the column to the plan at ${width}`, async () => {
				const tall = await mountReview(TALL);
				const review = await reviewed(tall.url, { width, height: 900 });
				try {
					await review.wheelOverColumn(300);
					await expect(review.plan()).not.toHaveJSProperty("scrollTop", 0);
					const planScroll = await review.planScrollTop();
					await expect(review.columnList()).toHaveJSProperty("scrollTop", planScroll, {
						timeout: REVIEW_PAINT_MS,
					});
					const after = await review.readScrolls();
					expect(after.planScroll, `the wheel scrolled the plan at ${width}`).toBeGreaterThan(0);
					const drift = Math.abs(after.columnScroll - after.planScroll);
					expect(drift, `the drive followed at ${width}`).toBeLessThanOrEqual(1);
				} finally {
					await review.park();
					await review.close();
					await tall.close();
				}
			});
		}

		test("reads a line-mode wheel as lines, not pixels", async () => {
			// A mouse in Chromium sends pixels, so lines reach the page only as an event it dispatches
			// itself — and that event must come back prevented: the plan moved, not a box under the pointer.
			const tall = await mountReview(TALL);
			const review = await reviewed(tall.url, { width: 1280, height: 900 });
			try {
				const after = await review.wheelEventOverColumn(3, 1);
				expect(after.prevented, "the forward consumed the wheel").toBe(true);
				expect(after.planScroll, "three lines are three steps of sixteen").toBe(48);
			} finally {
				await review.park();
				await review.close();
				await tall.close();
			}
		});

		test("a stacked row keeps the wheel for itself", async () => {
			// At the phone's width the column is a row under the pane with its own scrollbar, so the forward
			// is off: the wheel scrolls the row it points at, and the plan behind it does not move. The
			// fixture is the noted one, because a row of three cards is too short to scroll at all.
			const noted = await mountReview(NOTED);
			const review = await reviewed(noted.url, { width: 390, height: 900 });
			try {
				await review.wheelOverColumn(300);
				await expect(review.columnList()).not.toHaveJSProperty("scrollTop", 0);
				await expect(review.plan()).toHaveJSProperty("scrollTop", 0);
				const after = await review.readScrolls();
				expect(after.planScroll, "the plan behind the row did not move").toBe(0);
				expect(after.columnScroll, "the row took the wheel").toBeGreaterThan(0);
			} finally {
				await review.park();
				await review.close();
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
				const review = await reviewed(tall.url, { width, height: 900 });
				try {
					await expect(review.blocks().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
					if (width <= 1180) {
						await review.toggleFoldAndWait();
						await expect(review.viewChoice("comments")).toBeVisible({ timeout: REVIEW_PAINT_MS });
					}
					await review.showView("comments");
					await expect(review.viewChoice("comments")).toHaveAttribute("aria-pressed", "true", {
						timeout: REVIEW_PAINT_MS,
					});
					if (width <= 1180) {
						await review.toggleFoldAndWait();
						await expect(review.notesColumn()).toBeVisible({ timeout: REVIEW_PAINT_MS });
					}
					const top = await review.filteredState();
					await review.scrollPlanToEnd();
					const planEnd = await review.planScrollTop();
					await expect(review.columnList()).toHaveJSProperty("scrollTop", planEnd, {
						timeout: REVIEW_PAINT_MS,
					});
					const end = await review.filteredState();
					const states = { top, end };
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
					await review.park();
					await review.close();
					await tall.close();
				}
			}
		});

		test("is a row of its own under the plan, with no pads and its own scrollbar", async () => {
			// Stacked, the two boxes scroll apart and there is nothing to line up, so the pads are cleared
			// and the reader scrolls the row. The layout predicate is the column's left edge against the
			// plan's, which is why this width is the one that clears instead of writing.
			const tall = await mountReview(TALL);
			const review = await reviewed(tall.url, { width: 390, height: 900 });
			try {
				await expect(review.blocks().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
				const rows: ColumnState[] = [];
				for (const top of [0, 600]) {
					await review.setPlanScrollTop(top);
					await expect(review.plan()).toHaveJSProperty("scrollTop", top);
					rows.push(await review.columnState());
				}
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
				await review.park();
				await review.close();
				await tall.close();
			}
		});
	});
}

{
	/**
	 * The rail's current-section mark, at the widths it used to be dead at.
	 *
	 * The watcher was anchored to the window with a band named `-88px 0px -68% 0px`. At and below 860 the
	 * sidebar becomes a band above the document, so the pane starts lower than the band's own bottom and no
	 * heading could intersect: the mark never appeared on a phone or a narrow window. These cases scroll a
	 * six-section plan the way a reader does and read the mark the page paints, so a window root cannot pass
	 * them; each step waits on the mark rather than on the clock.
	 *
	 * The second half is the mark after a jump: End and a scrollbar dragged to the bottom both deliver one
	 * scroll to the pane's end, which is the movement an observer never reports.
	 */

	/** Six sections of ten paragraphs: long enough to scroll at every width under test. */
	function longPlan(): ReviewPageData {
		const blocks: ReviewPageData["blocks"] = [];
		const outline: ReviewPageData["outline"] = [];
		let line = 0;
		for (let section = 1; section <= 6; section++) {
			blocks.push({ start: line, end: line, kind: "heading", lines: [`## Section ${section}`] });
			outline.push({ id: `s-${line}`, line, level: 2, text: `Section ${section}` });
			line += 1;
			for (let paragraph = 1; paragraph <= 10; paragraph++) {
				blocks.push({
					start: line,
					end: line,
					kind: "paragraph",
					lines: [`Paragraph ${paragraph} of section ${section}: enough text to fill a line of the page.`],
				});
				line += 1;
			}
		}
		return { ...REVIEW_PAGE, blocks, outline, notes: [] };
	}

	/** Every section the rail marks as the pane walks to its end, in the order it marked them. */
	const SECTIONS = ["s-0", "s-11", "s-22", "s-33", "s-44", "s-55"];

	/** Wait until the rail marks `id`, which is the condition every assertion here reads. */
	async function marks(review: ReviewPage, id: string): Promise<void> {
		await expect(review.outlineLink(id)).toHaveAttribute("aria-current", "true", {
			timeout: REVIEW_PAINT_MS,
		});
	}

	/**
	 * Jump the pane to its end in one step, then read the mark. Returns what the rail marks.
	 *
	 * End and a scrollbar dragged to the bottom are the same movement: one `scrollTop` write that lands
	 * the reader somewhere the pane never passed through, which is why the mark has to be read off the
	 * position rather than off what crossed a band. The wait is the assertion's condition; the read
	 * after it names what a page that never answered left behind.
	 */
	async function jumpToEnd(review: ReviewPage): Promise<string> {
		await review.scrollPlanToEnd();
		const last = SECTIONS[SECTIONS.length - 1] ?? "";
		await marks(review, last);
		return last;
	}

	/** Mark each section as the reader scrolls to it, waiting on the rail's own attribute. */
	async function walkDown(review: ReviewPage): Promise<string[]> {
		const seen: string[] = [];
		for (const id of SECTIONS) {
			await review.scrollBlockIntoView(id);
			await marks(review, id);
			seen.push(id);
		}
		return seen;
	}

	describe("the rail's current-section mark", () => {
		/** Jump to the end of the plan at one size, and read the one section the rail marks there. */
		async function jumped(width: number, height: number): Promise<string> {
			const local = await mountReview(longPlan());
			const review = await reviewed(local.url, { width, height });
			try {
				await expect(review.blocks().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
				return await jumpToEnd(review);
			} finally {
				// Park the tab before the case's review slot is cleared.
				await review.park();
				await review.close();
				await local.close();
			}
		}

		/** Walk the plan at one size, then read the mark after the reader returns to the top. */
		async function walked(width: number, height: number): Promise<string[]> {
			const local = await mountReview(longPlan());
			const review = await reviewed(local.url, { width, height });
			try {
				await expect(review.blocks().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
				const seen = await walkDown(review);
				await review.scrollPlanToTop();
				await marks(review, SECTIONS[0] ?? "");
				return seen;
			} finally {
				// Park the tab before the case's review slot is cleared.
				await review.park();
				await review.close();
				await local.close();
			}
		}

		for (const [width, height] of [
			[390, 844],
			[900, 844],
			// A short pane is the other half of the old band's range, and a reader scrolls it the same way.
			[1280, 400],
		] as const) {
			test(`marks every section as the reader scrolls at ${width}x${height}`, async () => {
				expect(await walked(width, height)).toEqual(SECTIONS);
			});
		}

		for (const [width, height] of [
			[390, 844],
			[900, 844],
			[1280, 400],
		] as const) {
			test(`marks the last section when a jump reaches the end at ${width}x${height}`, async () => {
				expect(await jumped(width, height)).toBe(SECTIONS[SECTIONS.length - 1] ?? "");
			});
		}
	});
}
