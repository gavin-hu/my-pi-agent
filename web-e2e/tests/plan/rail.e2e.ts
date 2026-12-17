/**
 * The plan review page's rail, notes column and outline scroll mark, driven in headless Chrome.
 *
 * Carries the retired browser suites `web-rail.test.ts` (its geometry/rows cases),
 * `web-column.test.ts` and `web-outline-live.test.ts` (its scroll-mark cases). The old
 * `drawnReview` stall/retry cases and `retryLine` case proved the retired `test/helpers/plan-browser.ts`
 * helper and retired with it.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Browser as TestBrowser, Page } from "@playwright/test";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";
import type { ReviewPageData } from "@gavin-hu/pi-bytefly/extensions/plan/web/web-page.ts";
import { reviewPageData } from "@gavin-hu/pi-bytefly/extensions/plan/web/web-payload.ts";
import {
	closePlanPagesAfterEach,
	drawnReview,
	islandOf,
	launchPlanBrowser,
	mountReview,
	openPlanTab,
	openReview,
	PLAN_CHROME,
	REVIEW_MOUNT_BASE,
	REVIEW_PAGE,
	REVIEW_PAINT_MS,
	reviewNote,
} from "../../fixtures/plan.ts";

closePlanPagesAfterEach();

{
	/**
	 * The review's rail as a reader meets it: state, then the switch, then the outline, then the help.
	 *
	 * Every defect this rail was filed for is geometry or colour, which no class assertion can see: at
	 * 260px the step row wrapped alone to 51px against the comment row's 20px, the switch had no caption
	 * and the outline's heading sat flush against its bottom, the unearned half of the progress drew at
	 * 1.08:1, and the pressed segment's label at 4.27:1. It is its own suite for the reason
	 * `web-switch.test.ts` gives: `web-behaviour.test.ts` and `web-page.test.ts` are named at their
	 * height in `LONG_SUITES`, and lines there may only fall.
	 *
	 * Where the machine has no browser the driving suite skips, naming `PI_CHROME`, so `bun run check`
	 * stays green there; the rules themselves are read without a document, because a missing
	 * `repeating-linear-gradient` is a case no browser would reach by clicking.
	 */

	let browser: TestBrowser;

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

	describe.skipIf(PLAN_CHROME === undefined)("the rail's geometry and colours", () => {
		beforeAll(async () => {
			browser = await launchPlanBrowser();
		}, HOOK_TIMEOUT_MS);

		afterAll(async () => {
			await browser?.close();
		}, HOOK_TIMEOUT_MS);

		test("leads with the state, on one geometry, under a parted head", async () => {
			// The fixture is the owner's page: one step of three ticked, one stored comment. Ratios are
			// floors — 4.5 for a label, 3 for a graphic — which hold in either theme; the light theme
			// measures 5.19 for the pressed label.
			const review = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, review.url);
			try {
				// A string expression evaluates to `unknown`; this is the shape the page returns, and
				// the assertions below are what hold it to that.
				const rail = (await page.evaluate(`(function () {
				var box = function (selector) {
					var node = document.querySelector(selector);
					if (!node) return null;
					var rect = node.getBoundingClientRect();
					return { top: Math.round(rect.top), bottom: Math.round(rect.bottom), width: Math.round(rect.width), height: Math.round(rect.height) };
				};
				var row = function (selector) {
					var node = document.querySelector(selector);
					return node ? { height: Math.round(node.getBoundingClientRect().height), overflow: node.scrollWidth - node.clientWidth } : null;
				};
				var painted = function (selector, property) {
					var node = document.querySelector(selector);
					return node ? getComputedStyle(node).getPropertyValue(property) : "";
				};
				var pressed = '#review-view .bf-tabs__item[aria-pressed="true"]';
				var caption = document.getElementById("review-view-label");
				return {
					facts: box("#review-facts"),
					caption: box("#review-view-label"),
					view: box("#review-view"),
					finish: box(".review-finish"),
					head: box(".review-panel--head"),
					navTitle: box(".bf-outline__title"),
					sections: box("#review-sections"),
					proof: row("#fact-proof"),
					comment: row(".review-facts .review-fact:last-child"),
					value: box("#fact-proof"),
					captionText: caption ? caption.textContent : "",
					groupName: document.getElementById("review-view").getAttribute("aria-labelledby"),
					seamWidth: parseFloat(painted(".review-panel--head", "border-bottom-width")),
					pressedColour: painted(pressed, "color"),
					pressedBackground: painted(pressed, "background-color"),
					pipColour: getComputedStyle(document.documentElement).getPropertyValue("--dim"),
					railBackground: painted(".bf-app__sidebar", "background-color")
				};
			})()`)) as {
					facts: { top: number; bottom: number };
					caption: { top: number; bottom: number } | null;
					view: { top: number; bottom: number };
					finish: { top: number; bottom: number };
					head: { bottom: number };
					navTitle: { top: number };
					sections: { top: number };
					proof: { height: number; overflow: number } | null;
					comment: { height: number; overflow: number } | null;
					captionText: string;
					groupName: string | null;
					seamWidth: number;
					pressedColour: string;
					pressedBackground: string;
					pipColour: string;
					railBackground: string;
				};
				// The order a reader meets the rail in: state, the switch under its caption, the outline, the
				// sentence about the actions, then the keys — the sentence moved to the foot, where it reads as
				// the footnote it is instead of a box over the outline the rail exists to show (#1680).
				expect(rail.facts.bottom, "the state leads the rail").toBeLessThanOrEqual(rail.caption?.top ?? -1);
				expect(rail.caption?.bottom, "the caption sits on the switch").toBeLessThanOrEqual(rail.view.top);
				expect(rail.view.bottom).toBeLessThanOrEqual(rail.navTitle.top);
				expect(rail.navTitle.top, "the outline comes before the sentence").toBeLessThan(rail.finish.top);
				expect(rail.captionText).toBe("Show in the plan");
				expect(rail.groupName, "the group is named by the caption a reader can see").toBe("review-view-label");
				// One geometry: the row that carries the progress is the row that carries the count.
				// Every fact row shares one geometry: a whole label and a value flush right, never a second
				// line. The pip track that used to be the first row is gone with the meter it drew.
				expect(rail.proof?.height, "the fact rows agree").toBe(rail.comment?.height ?? -1);
				expect(rail.proof?.overflow, "the proof row fits its panel").toBeLessThanOrEqual(0);
				const pressedRatio = contrastOf(rail.pressedColour, rail.pressedBackground);
				expect(pressedRatio, `the pressed label draws at ${pressedRatio}:1`).toBeGreaterThanOrEqual(4.5);
				// No rule between the parts: the rail parts its head from its list with air alone.
				expect(rail.seamWidth, "the head is closed by air, not a rule").toBe(0);
				expect(rail.navTitle.top - rail.head.bottom, "the outline starts below the head").toBeGreaterThanOrEqual(8);
				expect(rail.finish.top, "the sentence is the foot's, under the head").toBeGreaterThan(rail.head.bottom);
			} finally {
				await review.close();
			}
		});

		test("keeps a hovered outline link's label readable", async () => {
			// Hover is a label state too, so it is measured in it rather than read out of the rule. The
			// row measured is one that is not the current one — the outline marks the section the reader
			// is in, and a marked row keeps its own selected paper — and the pair is read in the same
			// evaluation that sees the hover: the outline is repainted as the reader scrolls, so a read
			// in a second call can land on the resting row and report a transparent plane.
			const review = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, review.url);
			try {
				await page.waitForSelector('#outline-list a[aria-current="true"]', { timeout: REVIEW_PAINT_MS });
				const resting = page.locator('#outline-list a:not([aria-current="true"])').first();
				await resting.hover();
				const link = await resting.elementHandle();
				const hovered = (await page
					.waitForFunction(
						(node: { matches(selector: string): boolean }) => {
							// The page's own resolver, named structurally: this suite compiles without the DOM lib.
							const paint = (
								globalThis as unknown as {
									getComputedStyle(element: unknown): { color: string; backgroundColor: string };
								}
							).getComputedStyle(node);
							if (!node.matches(":hover")) return false;
							if (paint.backgroundColor === "rgba(0, 0, 0, 0)") return false;
							return { colour: paint.color, background: paint.backgroundColor };
						},
						link,
						{ timeout: REVIEW_PAINT_MS },
					)
					.then((handle) => handle.jsonValue())) as { colour: string; background: string };
				const ratio = contrastOf(hovered.colour, hovered.background);
				expect(ratio, `a hovered outline link draws at ${ratio}:1, not the 4.27 it wore`).toBeGreaterThanOrEqual(4.5);
			} finally {
				await review.close();
			}
		});

		test("draws the switch's caption on every role's page, not only the owner's", async () => {
			// The caption names the document this reader is looking at, so a viewer gets it too:
			// both roles' rails are one order, and only the facts differ.
			for (const role of ["viewer"] as const) {
				const review = await mountReview({ ...REVIEW_PAGE, role, canApprove: false });
				const page = await openReview(browser, review.url);
				try {
					expect(await page.textContent("#review-view-label")).toBe("Show in the plan");
					expect(await page.$eval("#review-view", (node) => node.getAttribute("aria-labelledby"))).toBe(
						"review-view-label",
					);
					// A viewer's page has no step fact to draw, and the rail still leads with the count.
					expect(islandOf(await page.content()).role).toBe(role);
				} finally {
					await review.close();
				}
			}
		});
	});

	/** Two sections of different length, so the size printed can be compared. */
	const SPINE_PLAN = [
		"# Plan",
		"",
		"## Short",
		"",
		"One.",
		"",
		"## Long",
		"",
		"One.",
		"",
		"Two.",
		"",
		"Three.",
		"",
	].join("\n");

	/** Every outline row as the page draws it: the box's height, the size printed, and the mark. */
	function spineRows(): Array<{ height: number; size: string; current: boolean }> {
		const doc = globalThis as unknown as {
			document: { querySelectorAll(selector: string): { length: number } & Record<number, Shape | undefined> };
		};
		interface Shape {
			textContent: string | null;
			getBoundingClientRect(): { height: number };
			getAttribute(name: string): string | null;
			querySelector(selector: string): Shape | null;
		}
		const nodes = doc.document.querySelectorAll("#outline-list li");
		const out: Array<{ height: number; size: string; current: boolean }> = [];
		for (let index = 0; index < nodes.length; index += 1) {
			const node = nodes[index];
			if (node === undefined) continue;
			const link = node.querySelector("a");
			out.push({
				// The box, not a class: the height is whatever the sheet draws, read from the browser.
				height: Math.round(node.getBoundingClientRect().height),
				size: link?.querySelector(".review-outline__size")?.textContent ?? "",
				current: link?.getAttribute("aria-current") === "true",
			});
		}
		return out;
	}

	describe.skipIf(PLAN_CHROME === undefined)("the rail's rows", () => {
		let spineBrowser: TestBrowser;
		let spine: Awaited<ReturnType<typeof mountReview>>;

		beforeAll(async () => {
			spineBrowser = await launchPlanBrowser();
			spine = await mountReview(
				reviewPageData({
					base: REVIEW_MOUNT_BASE,
					path: "~/.pi/agent/plans/probe/spine.md",
					content: SPINE_PLAN,
					caller: { role: "owner" },
					token: "tok",
					canApprove: true,
				}),
			);
		}, HOOK_TIMEOUT_MS);

		afterAll(async () => {
			await spineBrowser?.close();
			await spine?.close();
		}, HOOK_TIMEOUT_MS);

		test("draws every row at one height at the desk and keeps the size printed", async () => {
			const page = await openPlanTab(spineBrowser, spine.url, { width: 1440, height: 900 });
			const drawn = await page.evaluate(spineRows);
			// The island counts the section's content: Short's one paragraph, Long's three — the heading at
			// the section's own line is its name, so it is not a block of its own (#1723).
			expect(drawn.map((row) => row.size)).toEqual(["1", "3"]);
			expect(new Set(drawn.map((row) => row.height)).size, "one rhythm, not a spine").toBe(1);
			expect(drawn[0]?.height, "the desk's row is 32").toBe(32);
			expect(drawn.filter((row) => row.current)).toHaveLength(1);
			await page.close();
		});

		test("draws the same one height in the folded band", async () => {
			// The band keeps its 44px touch rows: one height there too, and the number is still printed.
			const page = await openPlanTab(spineBrowser, spine.url, { width: 1100, height: 900 });
			await page.locator("#review-sections > summary").click();
			const drawn = await page.evaluate(spineRows);
			expect(drawn.map((row) => row.size)).toEqual(["1", "3"]);
			expect(drawn[0]?.height).toBe(drawn[1]?.height);
			expect(drawn[0]?.height, "the band's row is a touch target").toBeGreaterThanOrEqual(44);
			await page.close();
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

	let browser: TestBrowser;

	beforeAll(async () => {
		browser = await launchPlanBrowser();
	}, HOOK_TIMEOUT_MS);
	afterAll(async () => {
		await browser?.close();
	}, HOOK_TIMEOUT_MS);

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

	describe.skipIf(PLAN_CHROME === undefined)("the column beside the plan", () => {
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
	 *
	 * Where the machine has no browser the suite skips, naming `PI_CHROME`, so `bun run check` stays green
	 * there.
	 */

	/** The pane and its box, as a page expression reaches them; the page is a string, so members are named. */
	interface Paneish {
		scrollTop: number;
		clientHeight: number;
		scrollHeight: number;
		scrollBy(x: number, y: number): void;
		scrollTo(x: number, y: number): void;
	}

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

	/** How long one case may take: a boot, a six-section walk, and the trip back to the top. */
	const CASE_MS = 30_000;

	/**
	 * The two budgets a retry can print, told apart from the line alone and without a browser.
	 *
	 * The gate's form is the one a flake leaves behind, and no case here can produce a real cold-paint
	 * miss to read it from — that is the unproducible bit #805 chased — so the assertion is on the line
	 * its builder makes. What matters is the pair rather than either sentence: a reader of the log has
	 * to tell the gate's miss from a case's forced retry without opening this file.
	 */
	/**
	 * How far one step scrolls, in px.
	 *
	 * The walk records the mark after each step, so a step must not carry the reader from one side of a
	 * heading to the other between two reads: the sections are 518 to 758 px apart, and 80 px keeps a
	 * reader-sized scroll well inside one, so every section is seen rather than stepped over.
	 */
	const STEP_PX = 80;

	/** The section the rail marks right now, by link id; "" when it marks nothing. */
	async function marked(page: Page): Promise<string> {
		return page.$eval("#outline-list", (list) => {
			const link = list.querySelector('a[aria-current="true"]');
			return link?.getAttribute("data-id") ?? "";
		});
	}

	/** Wait until the rail marks `id`, which is the condition every assertion here reads. */
	async function marks(page: Page, id: string): Promise<void> {
		await page.waitForFunction(
			(wanted) => {
				const doc = (
					globalThis as unknown as {
						document: { querySelector(selector: string): unknown };
					}
				).document;
				const link = doc.querySelector('#outline-list a[aria-current="true"]') as {
					getAttribute(name: string): string | null;
				} | null;
				return (link?.getAttribute("data-id") ?? "") === wanted;
			},
			id,
			{ timeout: REVIEW_PAINT_MS },
		);
	}

	/**
	 * Scroll the pane one step down, then let the rail answer. Returns the mark the pane shows
	 * afterwards, and whether it reached its end.
	 *
	 * Two paints, because the mark is one frame's work away from the scroll that moved it: the reading
	 * of the pane's position is scheduled by the scroll event, so it lands in that frame or the next
	 * one, and the walk must hold whichever it is. It is a frame count rather than a clock, so a loaded
	 * machine changes how long a frame takes and never what the walk sees. The old twelve were a guess
	 * at quietness on steps that can only answer "no": a section is several steps long, so most steps
	 * cannot move the mark at all.
	 */
	async function stepDown(page: Page): Promise<{ mark: string; atEnd: boolean }> {
		return page.evaluate(
			async ({ step }) => {
				const doc = (
					globalThis as unknown as {
						document: { querySelector(selector: string): unknown };
					}
				).document;
				const pane = doc.querySelector("#plan") as Paneish;
				const atEnd = () => pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 1;
				const current = () => {
					const link = doc.querySelector('#outline-list a[aria-current="true"]') as {
						getAttribute(name: string): string | null;
					} | null;
					return link?.getAttribute("data-id") ?? "";
				};
				const nextFrame = (globalThis as unknown as { requestAnimationFrame(callback: () => void): number })
					.requestAnimationFrame;
				const paint = () => new Promise<void>((resolve) => nextFrame(() => resolve(undefined)));

				pane.scrollBy(0, step);
				await paint();
				await paint();
				return { mark: current(), atEnd: atEnd() };
			},
			{ step: STEP_PX },
		);
	}

	/**
	 * Jump the pane to its end in one step, then read the mark. Returns what the rail marks.
	 *
	 * End and a scrollbar dragged to the bottom are the same movement: one `scrollTop` write that lands
	 * the reader somewhere the pane never passed through, which is why the mark has to be read off the
	 * position rather than off what crossed a band. The wait is the assertion's condition; the read
	 * after it names what a page that never answered left behind.
	 */
	async function jumpToEnd(page: Page): Promise<string> {
		await page.$eval("#plan", (node) => {
			const pane = node as unknown as Paneish;
			pane.scrollTop = pane.scrollHeight;
		});
		try {
			await marks(page, SECTIONS[SECTIONS.length - 1] ?? "");
		} catch {
			// Read it anyway: the failure should name the section the rail kept, not only the timeout.
		}
		return marked(page);
	}

	/** Mark each new section as the reader scrolls to the end of the document. */
	async function walkDown(page: Page): Promise<string[]> {
		const seen: string[] = [];
		const note = (id: string) => {
			if (id !== "" && seen[seen.length - 1] !== id) seen.push(id);
		};
		note(await marked(page));
		for (let step = 0; step < 400; step++) {
			const { mark, atEnd } = await stepDown(page);
			note(mark);
			// The assertion is the six sections in order, so the walk stops as soon as it has them: the
			// last of them is marked before the pane reaches its end.
			if (atEnd || seen.length === SECTIONS.length) break;
		}
		return seen;
	}

	let browser: TestBrowser;

	describe.skipIf(PLAN_CHROME === undefined)("the rail's current-section mark", () => {
		beforeAll(async () => {
			browser = await launchPlanBrowser();
		}, HOOK_TIMEOUT_MS);

		afterAll(async () => {
			await browser?.close();
		}, HOOK_TIMEOUT_MS);

		/** Jump to the end of the plan at one size, and read the one section the rail marks there. */
		async function jumped(width: number, height: number): Promise<string> {
			const local = await mountReview(longPlan());
			const page = await openPlanTab(browser, local.url, { width, height });
			try {
				await drawnReview(page);
				return await jumpToEnd(page);
			} finally {
				// The tab outlives this case's mount: park it before the server goes.
				await page.goto("about:blank");
				await local.close();
			}
		}

		/** Walk the plan at one size, then read the mark after the reader returns to the top. */
		async function walked(width: number, height: number): Promise<string[]> {
			const local = await mountReview(longPlan());
			const page = await openPlanTab(browser, local.url, { width, height });
			try {
				await drawnReview(page);
				const seen = await walkDown(page);
				await page.$eval("#plan", (node) => (node as unknown as Paneish).scrollTo(0, 0));
				await marks(page, SECTIONS[0] ?? "");
				return seen;
			} finally {
				// The tab outlives this case's mount: park it before the server goes.
				await page.goto("about:blank");
				await local.close();
			}
		}

		for (const [width, height] of [
			[390, 844],
			[900, 844],
			// A short pane is the other half of the old band's range, and a reader scrolls it the same way.
			[1280, 400],
		] as const) {
			test(
				`marks every section as the reader scrolls at ${width}x${height}`,
				async () => {
					expect(await walked(width, height)).toEqual(SECTIONS);
				},
				CASE_MS,
			);
		}

		for (const [width, height] of [
			[390, 844],
			[900, 844],
			[1280, 400],
		] as const) {
			test(
				`marks the last section when a jump reaches the end at ${width}x${height}`,
				async () => {
					expect(await jumped(width, height)).toBe(SECTIONS[SECTIONS.length - 1] ?? "");
				},
				CASE_MS,
			);
		}
	});
}
