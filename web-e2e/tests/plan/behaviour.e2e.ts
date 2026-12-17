/**
 * The served plan review page: its blocks, keyboard steps, view filter, outline jump and the
 * read-only viewer page, driven in headless Chrome.
 *
 * Carries the retired browser suites `web-behaviour.test.ts`, `web-blocks.test.ts`,
 * `web-jump.test.ts` (its served jump cases) and `web-view.test.ts` (its served view case).
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Browser as TestBrowser, Page } from "@playwright/test";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";
import type { ReviewCaller } from "@gavin-hu/pi-bytefly/extensions/plan/types.ts";
import type { ReviewPageData } from "@gavin-hu/pi-bytefly/extensions/plan/web/web-page.ts";
import {
	type Doc,
	closePlanPagesAfterEach,
	launchPlanBrowser,
	mountReview,
	openPlanTab,
	openReview,
	PLAN_CHROME,
	REVIEW_PAGE,
	REVIEW_PAINT_MS,
	reviewNote,
} from "../../fixtures/plan.ts";

closePlanPagesAfterEach();

const VIEWER: ReviewCaller = { role: "viewer" };
const VIEWER_PAGE: Partial<ReviewPageData> = { role: "viewer", canApprove: false };

{
	/**
	 * The plan review page, driven the way a reviewer drives it.
	 *
	 * The `web-*.test.ts` suites hold the router and read the client bundle as text; neither can tell
	 * whether the page works. This drives the shipped page and the shipped script through a
	 * real browser: a block's comment control opens the composer, Escape peels the composer
	 * before the review, a stored comment renders in its block's rail, and the outline jumps
	 * to the section it names. What a frame from the stream changes is `web-live.test.ts`,
	 * which shares this page and this browser through `test/helpers/plan-browser.ts`.
	 *
	 * Every assertion reads the shipped ids and classes, so a rewrite of the template strings
	 * that keeps the contract keeps this green. Where the machine has no browser the suite
	 * skips, naming `PI_CHROME`, so `bun run check` stays green without Chrome.
	 */

	let browser: TestBrowser;
	/** The page's own address, prefix included, and how a case gives the mount back. */
	let reviewUrl = "";
	let closeReview: () => Promise<void> = async () => {};

	describe.skipIf(PLAN_CHROME === undefined)("the served review", () => {
		beforeAll(async () => {
			const started = await mountReview(REVIEW_PAGE);
			reviewUrl = started.url;
			closeReview = started.close;
			browser = await launchPlanBrowser();
		}, HOOK_TIMEOUT_MS);

		afterAll(async () => {
			await browser?.close();
			await closeReview();
		}, HOOK_TIMEOUT_MS);

		test("draws the plan's blocks and names the plan in the header", async () => {
			const page = await openReview(browser, reviewUrl);
			expect(await page.textContent("#plan-title")).toBe("Add rate limiting");
			expect(await page.$$eval("#plan .bf-block", (nodes) => nodes.length)).toBe(4);
			// A heading block is an anchor, because a comment's `anchor` is its line.
			expect(await page.$eval("#plan #s-3", (node) => node.textContent ?? "")).toContain("Rollout");
		});

		test("boots with no script error, and its keys and view control answer", async () => {
			// The bundle is a string: no checker reads it, so the page itself is the only proof
			// that every helper it calls travelled with it. An undefined name there is a
			// ReferenceError on the first render, and the keymap's is on every content key.
			// The comment sits on a paragraph, so the filtered view has something to keep that
			// is not a heading.
			const local = await mountReview({
				...REVIEW_PAGE,
				notes: [reviewNote(1, "needs a rollback step")],
			});
			const errors: string[] = [];
			const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
			page.on("pageerror", (error) => errors.push(String(error)));
			page.on("console", (message) => {
				if (message.type() === "error") errors.push(message.text());
			});
			try {
				await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
				expect(errors).toEqual([]);

				// `j` walks the blocks the page drew, and `k` walks back: the two keys that read the
				// table, the surface, and the block list the bundle has to carry.
				const active = "#plan .bf-block--active";
				await page.keyboard.press("j");
				await page.keyboard.press("j");
				expect(await page.$eval(active, (node) => node.getAttribute("data-line"))).toBe("1");
				// The step is the reader's, not only the wash's: the keyboard lands on the block and the
				// quiet region says where in the document that is (#1723).
				expect(await page.$eval("#plan .bf-block:focus", (node) => node.getAttribute("data-line"))).toBe("1");
				expect(await page.textContent("#review-announce")).toMatch(/^Block 2 of \d+$/);
				await page.keyboard.press("k");
				expect(await page.$eval(active, (node) => node.getAttribute("data-line"))).toBe("0");
				expect(await page.textContent("#review-announce")).toMatch(/^Block 1 of \d+$/);

				// The view control is one filter over what was drawn: the annotated block and the
				// headings stay, and the note under the switch says how much it is hiding.
				await page.click('[data-value="comments"]');
				expect(
					await page.$$eval("#plan .bf-block:not([hidden])", (nodes) =>
						nodes.map((node) => node.getAttribute("data-line")),
					),
				).toEqual(["0", "1", "3"]);
				expect(await page.textContent("#review-note")).toContain("3 of 4");
				// A throw inside a handler is invisible in an image and fatal to the feature, so
				// the click gets the same clean-console assertion the boot did.
				expect(errors).toEqual([]);
			} finally {
				// The tab outlives this case's mount: park it before the server goes.
				await page.goto("about:blank");
				await local.close();
			}
		});

		test("a filtered view hides a thread with its block, and the keys stay on what is shown", async () => {
			// One changed paragraph, one comment on a paragraph that did not change: the note has
			// no text left to refer to, so it goes with its block, and the keyboard has no business
			// landing on a block the reader cannot see.
			const local = await mountReview({
				...REVIEW_PAGE,
				changed: [1],
				blockMarks: true,
				notes: [reviewNote(4, "needs a rollback step")],
			});
			const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
			try {
				await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
				await page.click('[data-value="changed"]');
				expect(await page.$eval("#review-notes .bf-comments", (node) => node.hidden)).toBe(true);

				const active = "#plan .bf-block--active";
				await page.keyboard.press("j");
				expect(await page.$eval(active, (node) => node.getAttribute("data-line"))).toBe("0");
				await page.keyboard.press("j");
				expect(await page.$eval(active, (node) => node.getAttribute("data-line"))).toBe("1");
				// The next block is the hidden one: the step skips it and lands on the heading after.
				await page.keyboard.press("j");
				expect(await page.$eval(active, (node) => node.getAttribute("data-line"))).toBe("3");
				// Nothing visible is left past it, so the reader stays where they are.
				await page.keyboard.press("j");
				expect(await page.$eval(active, (node) => node.getAttribute("data-line"))).toBe("3");
			} finally {
				// The tab outlives this case's mount: park it before the server goes.
				await page.goto("about:blank");
				await local.close();
			}
		});

		test("a view click refuses while a comment is half-written", async () => {
			// The filter repaints the document, and the repaint closes the composer: the click
			// answers with the same sentence the ways off the page use, and the text stays put.
			const page = await openReview(browser, reviewUrl);
			await page.click('#plan .bf-block[data-line="1"] .bf-block__add');
			await page.fill(".bf-composer textarea", "half a thought");
			await page.click('[data-value="comments"]');
			expect(await page.$$eval(".bf-composer", (nodes) => nodes.length)).toBe(1);
			expect(await page.textContent("#status")).toContain("Add or discard the comment you are writing.");
		});

		test("a settled review offers no comment control, and the key opens nothing", async () => {
			const page = await openReview(browser, reviewUrl);
			await page.click("#approve");
			await page.click("#approve-confirm");
			// The review ends without returning to the terminal, because the stub answers the post.
			await page.waitForFunction(
				() =>
					(globalThis as unknown as { document: Doc }).document.querySelectorAll("#plan .bf-block__add").length === 0,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.textContent("#review-state")).toContain("approved");
			expect(await page.textContent("#status")).toContain("Approved");

			// `c` would otherwise open a composer for a note nothing could save.
			await page.keyboard.press("c");
			expect(await page.$$eval(".bf-composer", (nodes) => nodes.length)).toBe(0);
		});

		test("v cycles what the page shows, and refuses over a half-written comment", async () => {
			const local = await mountReview({ ...REVIEW_PAGE, changed: [1], blockMarks: true });
			const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
			const pressed = async (): Promise<string> =>
				page.$eval('[data-value][aria-pressed="true"]', (node) => node.getAttribute("data-value") ?? "");
			try {
				await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
				expect(await pressed()).toBe("all");
				await page.keyboard.press("v");
				expect(await pressed()).toBe("changed");
				// The paragraph that did not change is gone; the headings and the changed one stay.
				expect(await page.$$eval("#plan .bf-block:not([hidden])", (nodes) => nodes.length)).toBe(3);
				await page.keyboard.press("v");
				expect(await pressed()).toBe("comments");
				await page.keyboard.press("v");
				expect(await pressed()).toBe("all");

				// Cycling repaints, which closes the composer: a typed comment refuses it. The key
				// only reaches the page once the textarea has given up the keyboard, so the reader's
				// focus is moved out (the composer stays open).
				await page.click('#plan .bf-block[data-line="1"] .bf-block__add');
				await page.fill(".bf-composer textarea", "half a thought");
				await page.evaluate(() =>
					(
						globalThis as unknown as { document: { activeElement: { blur?: () => void } | null } }
					).document.activeElement?.blur?.(),
				);
				await page.keyboard.press("v");
				expect(await pressed()).toBe("all");
				expect(await page.$$eval(".bf-composer", (nodes) => nodes.length)).toBe(1);
				expect(await page.inputValue(".bf-composer textarea")).toBe("half a thought");
				expect(await page.textContent("#status")).toContain("Add or discard the comment you are writing.");
			} finally {
				// The tab outlives this case's mount: park it before the server goes.
				await page.goto("about:blank");
				await local.close();
			}
		});

		test("n walks the commented blocks, and steps over one the view hides", async () => {
			// Three notes: the heading, the changed paragraph, and a paragraph the Changed view
			// hides. The walk lands on the two it can show and never on the one it cannot.
			const local = await mountReview({
				...REVIEW_PAGE,
				changed: [1],
				blockMarks: true,
				notes: [reviewNote(0, "on the title"), reviewNote(1, "on the change"), reviewNote(4, "on the roll-out")],
			});
			const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
			const active = async (): Promise<string | null> =>
				page.$eval("#plan .bf-block--active", (node) => node.getAttribute("data-line"));
			try {
				await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
				await page.keyboard.press("v");
				await page.keyboard.press("n");
				expect(await active()).toBe("0");
				await page.keyboard.press("n");
				expect(await active()).toBe("1");
				// Block 4 carries a note and is hidden: the walk stops rather than landing on it.
				await page.keyboard.press("n");
				expect(await active()).toBe("1");
				await page.keyboard.press("N");
				expect(await active()).toBe("0");
			} finally {
				// The tab outlives this case's mount: park it before the server goes.
				await page.goto("about:blank");
				await local.close();
			}
		});

		test("Resolve settles a note, and the counts say so", async () => {
			const local = await mountReview({
				...REVIEW_PAGE,
				notes: [reviewNote(1, "mine to settle"), reviewNote(4, "the other one")],
			});
			const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
			try {
				await page.waitForSelector("#review-notes .bf-comment", { timeout: REVIEW_PAINT_MS });
				expect(await page.textContent("#comment-total")).toBe("2");
				// The owner writes every note, so each carries its own actions.
				expect(await page.$$eval(".bf-comment__actions", (nodes) => nodes.length)).toBe(2);

				await page.click(".bf-comment__actions .bf-btn");
				expect(await page.$eval(".bf-comment", (node) => node.className)).toContain("bf-comment--resolved");
				// Settled: the body stays — a quote is not stored, so the text is the record.
				expect(await page.textContent(".bf-comment--resolved .bf-comment__body")).toBe("mine to settle");
				expect(await page.textContent("#comment-total")).toBe("1 open · 1 resolved");
				// The other three figures follow the same tally: the band's chip says it in words and the
				// column's head keeps the list's length with the split beside it — no figure can answer "how
				// many notes" differently from another (#1674) — while the header names the turn and no figure.
				expect(await page.textContent("#notes-count")).toBe("2");
				expect(await page.textContent("#notes-open")).toBe("· 1 open");
				expect(await page.textContent("#band-comments")).toBe("1 open");
				expect(await page.textContent(".bf-live__text")).not.toContain("open");
				// Reopen puts it back.
				await page.click(".bf-comment__actions .bf-btn");
				expect(await page.$eval(".bf-comment", (node) => node.className)).not.toContain("bf-comment--resolved");
				expect(await page.textContent("#comment-total")).toBe("2");
			} finally {
				// The tab outlives this case's mount: park it before the server goes.
				await page.goto("about:blank");
				await local.close();
			}
		});

		test("names every note figure, and the band's row still fits a phone", async () => {
			// The band's two chips name their numbers now, so the row is ~35px wider at 390: it must still fit
			// the phone rather than scroll sideways, and the five figures a reader can see at once must agree.
			const local = await mountReview({
				...REVIEW_PAGE,
				notes: [reviewNote(1, "mine to settle"), reviewNote(3, "a third"), reviewNote(4, "the other one")],
			});
			const page = await openPlanTab(browser, local.url, { width: 390, height: 844 });
			try {
				await page.waitForSelector("#review-notes .bf-comment", { timeout: REVIEW_PAINT_MS });
				expect(await page.textContent("#band-steps")).toBe("1/3 steps");
				expect(await page.textContent("#band-comments")).toBe("3 open");
				expect(await page.textContent("#comment-total")).toBe("3");
				expect(await page.textContent("#notes-count")).toBe("3");
				expect(await page.textContent("#notes-open"), "nothing is settled, so no split").toBe("");
				// One settles: two open, one resolved, and every figure moves with the same tally.
				await page.click(".bf-comment__actions .bf-btn");
				expect(await page.textContent("#band-comments")).toBe("2 open");
				expect(await page.textContent("#comment-total")).toBe("2 open · 1 resolved");
				expect(await page.textContent("#notes-count")).toBe("3");
				expect(await page.textContent("#notes-open")).toBe("· 2 open");
				// The chip carries the state alone, so the count's two homes are the ones that answer it.
				expect(await page.textContent(".bf-live__text")).not.toContain("open");
				const overflow = await page.evaluate(
					"document.documentElement.scrollWidth - document.documentElement.clientWidth",
				);
				expect(overflow, "the wider chips do not push the page sideways").toBe(0);
			} finally {
				await page.goto("about:blank");
				await local.close();
			}
		});

		test("opens the composer from a block's control, and Escape peels it before the review", async () => {
			const page = await openReview(browser, reviewUrl);
			// The control is one per block and is what a reader clicks; it is inside the rail.
			await page.click('#plan .bf-block[data-line="1"] .bf-block__add');
			await page.waitForSelector(".bf-composer textarea", { timeout: REVIEW_PAINT_MS });
			await page.fill(".bf-composer textarea", "add a retry cap");
			// Escape closes the composer and nothing else: the review is still open, so a
			// second Escape would be the one that leaves it.
			await page.keyboard.press("Escape");
			await page.waitForFunction(
				() => (globalThis as unknown as { document: Doc }).document.querySelector(".bf-composer") === null,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.$$eval(".bf-composer", (nodes) => nodes.length)).toBe(0);
			expect(await page.$eval("#plan", (node) => node.isConnected)).toBe(true);
		});

		test("shows a stored note in the notes column, and counts it", async () => {
			const page = await openReview(browser, reviewUrl);
			expect(await page.textContent(".bf-comment")).toContain("needs a rollback step");
			// The thread is a row of the column, not a part of the document's flow.
			expect(await page.$$eval("#review-notes .bf-aside__list .bf-comment", (nodes) => nodes.length)).toBe(1);
			expect(await page.$$eval("#plan .bf-comment", (nodes) => nodes.length)).toBe(0);
			// The block the note is placed under says so, and the header's count agrees.
			expect(await page.$eval('#plan .bf-block[data-line="3"]', (node) => node.className)).toContain(
				"bf-block--commented",
			);
			expect(await page.textContent("#comment-total")).toBe("1");
			// The owner writes every note, and the page says so rather than naming a stranger.
			expect(await page.textContent("#review-notes .bf-comment__label")).toBe("You");
		});

		test("draws a note whose words moved under its section, with the quote it was written on", async () => {
			// The record names a section and quotes the words; the plan the reader is looking at no
			// longer holds them where it did, so the note falls to the section's heading and the quote
			// says what it was about. Nothing claims a guess: there is no `moved` flag to claim.
			const local = await mountReview({
				...REVIEW_PAGE,
				notes: [reviewNote(3, "needs a rollback step", { quote: "Ship behind a flag." })],
			});
			const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
			try {
				await page.waitForSelector(".bf-comment", { timeout: REVIEW_PAINT_MS });
				expect(await page.$eval('#plan .bf-block[data-line="3"]', (node) => node.className)).toContain(
					"bf-block--commented",
				);
				expect(await page.textContent(".bf-comment__quote")).toBe("\u201cShip behind a flag.\u201d");
				expect(await page.textContent(".bf-comment__body")).toBe("needs a rollback step");
			} finally {
				// The tab outlives this case's mount: park it before the server goes.
				await page.goto("about:blank");
				await local.close();
			}
		});

		test("the sheet keeps the keys the sidebar used to restate, and the facts stay whole", async () => {
			// Two rules at 260px: the page keeps no second copy of the keymap — `?` is generated from the
			// same table the handler dispatches through (#1724) — and no fact's label is squeezed into a
			// column by the value beside it.
			const page = await openReview(browser, reviewUrl);
			// A string expression evaluates to `unknown`; this is the shape the page returns,
			// and the assertions below are what hold it to that.
			const panel = (await page.evaluate(`(function () {
			var label = document.querySelector("#step-fact > span");
			var row = document.getElementById("step-fact");
			var sheet = document.getElementById("keys-dialog");
			return {
				hints: document.querySelectorAll(".review-hints").length,
				keys: document.querySelectorAll("#keys-dialog .bf-kbd").length,
				sheet: sheet ? sheet.textContent || "" : "",
				labelHeight: label ? label.getBoundingClientRect().height : 0,
				overflow: row ? row.scrollWidth - row.clientWidth : 0
			};
		})()`)) as { hints: number; keys: number; sheet: string; labelHeight: number; overflow: number };
			expect(panel.hints, "the hint line is gone from the page").toBe(0);
			expect(panel.keys).toBeGreaterThanOrEqual(6);
			expect(panel.sheet).toContain("Next and previous block with a comment");
			expect(panel.sheet).toContain("Show everything, what changed, or the comments");
			// One line: a wrapped label measures its two rows, which is over 30px here.
			expect(panel.labelHeight).toBeLessThan(30);
			expect(panel.overflow).toBeLessThanOrEqual(1);
		});
	});
}

{
	/**
	 * How the review draws a block's content: a list is the kit's, one item per block.
	 *
	 * The scan gives one block per list item — a comment points at a step, not at a list — so the
	 * item and the rail that names it have to share a block, and the page shuts the kit's gap
	 * between two lists so a run still reads as one list. This suite is the proof of that shape, of
	 * the drawn task box, and of the number a split list keeps. Split from the served review's suite
	 * when the drawing became a subject of its own: that suite is a height that may only fall.
	 */

	let browser: TestBrowser;

	/**
	 * The sliver of the page a case measures.
	 *
	 * This project's TypeScript has no DOM lib — the client is a string, never compiled against one —
	 * and a predicate handed to Playwright runs in the page, so it reaches the document by name.
	 */
	interface DomBlock {
		getAttribute(name: string): string | null;
		querySelector(selector: string): DomBlock | null;
		querySelectorAll(selector: string): { length: number };
		getBoundingClientRect(): { top: number; bottom: number };
		textContent: string | null;
	}

	/** What the page's runtime answers, reached through the one global a predicate has. */
	interface PageRuntime {
		document: { querySelectorAll(selector: string): Iterable<DomBlock> };
		getComputedStyle(node: DomBlock): { marginBottom: string };
	}

	describe.skipIf(PLAN_CHROME === undefined)("the review's blocks", () => {
		beforeAll(async () => {
			browser = await launchPlanBrowser();
		}, HOOK_TIMEOUT_MS);

		afterAll(async () => {
			await browser?.close();
		}, HOOK_TIMEOUT_MS);

		/** A heading, one run of four items, and the paragraph that ends it. */
		const RUN = {
			...REVIEW_PAGE,
			blocks: [
				{ start: 0, end: 0, kind: "heading", lines: ["# Steps"], level: 1, text: "Steps" },
				{
					start: 1,
					end: 1,
					kind: "list",
					lines: ["- a plain bullet"],
					item: { ordered: false, indent: 0, marker: "-", content: "a plain bullet", task: null },
				},
				{
					start: 2,
					end: 2,
					kind: "list",
					lines: ["- [x] a done step"],
					item: { ordered: false, indent: 0, marker: "-", content: "a done step", task: "done" },
				},
				{
					start: 3,
					end: 3,
					kind: "list",
					lines: ["1) an ordered step"],
					item: { ordered: true, indent: 0, marker: "1)", content: "an ordered step", task: null },
				},
				{
					start: 4,
					end: 4,
					kind: "list",
					lines: ["2. a second numbered step"],
					item: { ordered: true, indent: 0, marker: "2.", content: "a second numbered step", task: null },
				},
				{ start: 5, end: 5, kind: "paragraph", lines: ["After the list."] },
			],
			notes: [],
			outline: [{ id: "s-0", line: 0, level: 1, text: "Steps" }],
		} satisfies ReviewPageData;

		test("draws a step as the kit's task item, checked or not", async () => {
			// The list is the kit's: a plain bullet is an `li`, and a step is `li.task` with the box the
			// browse page draws for the same Markdown — so the two pages render a checklist alike, and
			// the box is the sheet's drawn control rather than a glyph the renderer picked.
			const local = await mountReview(RUN);
			const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
			try {
				await page.waitForSelector("#plan li.task", { timeout: REVIEW_PAINT_MS });
				const items = await page.$$eval("#plan ul li, #plan ol li", (nodes) =>
					nodes.map((node) => {
						const box = node.querySelector("input.md-check") as unknown as {
							checked: boolean;
							disabled: boolean;
						} | null;
						return { cls: node.className, box: box === null ? null : { checked: box.checked, disabled: box.disabled } };
					}),
				);
				expect(items).toEqual([
					{ cls: "", box: null },
					{ cls: "task", box: { checked: true, disabled: true } },
					{ cls: "", box: null },
					{ cls: "", box: null },
				]);
				// One item per block, because the block is what a comment anchors to: each item's list is
				// its own, and the page keeps a run reading as one list by its spacing, not its grouping.
				const lists = await page.$$eval("#plan ul, #plan ol", (nodes) =>
					nodes.map((node) => ({ tag: node.tagName, items: node.children.length })),
				);
				expect(lists).toEqual([
					{ tag: "UL", items: 1 },
					{ tag: "UL", items: 1 },
					{ tag: "OL", items: 1 },
					{ tag: "OL", items: 1 },
				]);
				// A split list restarts at 1, so the number rides on the item — `1)` as well as `1.`, which
				// is the marker form a converted `Number` reads as NaN.
				const numbers = await page.$$eval("#plan ol li", (nodes) =>
					nodes.map((node) => (node as unknown as { value: number }).value),
				);
				expect(numbers).toEqual([1, 2]);
			} finally {
				// The tab is the suite's, so it outlives this case's mount: park it before the server
				// goes, or the page's stream polls a dead origin until the next case navigates.
				await page.goto("about:blank");
				await local.close();
			}
		});

		test("leaves no empty block inside a run, and the gap at its end", async () => {
			// A run drawn block by block has one failure mode worth measuring: an item block that draws
			// no item, which is what showed as a band of blank rows under a list and left the block's
			// rail — the comment control, the badge, the change mark — beside nothing.
			const local = await mountReview(RUN);
			const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
			try {
				await page.waitForSelector("#plan li", { timeout: REVIEW_PAINT_MS });
				const run = await page.evaluate(() => {
					// The page's own globals, named rather than assumed: there is no DOM lib here.
					const view = globalThis as unknown as PageRuntime; // allow:interface-cast — the page's globals, not a PageRuntime this file builds
					const shapes = Array.from(view.document.querySelectorAll("#plan .bf-block")).map((node) => {
						const box = node.getBoundingClientRect();
						const list = node.querySelector(":scope > ul, :scope > ol");
						return {
							kind: node.getAttribute("data-kind"),
							runEnd: node.getAttribute("data-run-end") === "1",
							items: node.querySelectorAll(":scope > ul > li, :scope > ol > li").length,
							text: (node.textContent ?? "").trim(),
							top: box.top,
							bottom: box.bottom,
							listMargin: list === null ? null : view.getComputedStyle(list).marginBottom,
						};
					});
					return shapes;
				});
				const items = run.filter((shape) => shape.kind === "list");
				expect(items.map((shape) => shape.items)).toEqual([1, 1, 1, 1]);
				expect(items.every((shape) => shape.text.length > 0)).toBe(true);
				// Flush: one block's bottom is the next one's top, so no blank row sits between two steps.
				const gaps = items.slice(1).map((shape, index) => Math.round(shape.top - (items[index]?.bottom ?? 0)));
				expect(gaps).toEqual([0, 0, 0]);
				// The gap the kit puts between two lists is kept at the end of the run, and only there.
				expect(items.map((shape) => shape.runEnd)).toEqual([false, false, false, true]);
				expect(items.map((shape) => shape.listMargin)).toEqual(["0px", "0px", "0px", "15px"]);
				// The paragraph after the run is spaced off the list by the margin the run's last item keeps,
				// which sits inside that block: the blocks themselves are flush.
				const after = run[run.length - 1];
				expect(Math.round((after?.top ?? 0) - (items[3]?.bottom ?? 0))).toBe(0);
			} finally {
				// The tab is the suite's, so it outlives this case's mount: park it before the server
				// goes, or the page's stream polls a dead origin until the next case navigates.
				await page.goto("about:blank");
				await local.close();
			}
		});
	});
}

{
	describe.skipIf(PLAN_CHROME === undefined)("the served review's jump", () => {
		let browser: TestBrowser;
		let reviewUrl = "";
		let closeReview: () => Promise<void> = async () => {};

		beforeAll(async () => {
			const started = await mountReview(REVIEW_PAGE);
			reviewUrl = started.url;
			closeReview = started.close;
			browser = await launchPlanBrowser();
		}, HOOK_TIMEOUT_MS);

		afterAll(async () => {
			await browser?.close();
			await closeReview();
		}, HOOK_TIMEOUT_MS);

		/** The pane's scroll position, which is the box a jump moves. */
		const paneTop = (page: Page): Promise<number> =>
			page.$eval("#plan", (node) => (node as unknown as { scrollTop: number }).scrollTop);

		test("marks the section, and puts the keyboard on it", async () => {
			const page = await openReview(browser, reviewUrl);
			try {
				const links = page.locator("#outline-list a");
				expect(await links.count()).toBe(2);
				await links.nth(1).click();
				// The arrival: a link scrolls the pane and leaves focus where it was, so the client puts
				// the keyboard on the block it named — the fact a screen reader reads as the section.
				await page.waitForFunction(
					() =>
						(globalThis as unknown as { document: { activeElement: { id: string } | null } }).document.activeElement
							?.id === "s-3",
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				// And the mark still names it after the focus arrives: a focus that scrolled the pane
				// would move the reading line and leave the previous section marked.
				await page.waitForFunction(
					() =>
						(
							globalThis as unknown as {
								document: { querySelector: (selector: string) => { textContent: string | null } | null };
							}
						).document
							.querySelector('#outline-list a[aria-current="true"]')
							?.textContent?.includes("Rollout") ?? false,
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
			} finally {
			}
		});

		test("announces the jump without scrolling the pane a second time", async () => {
			// The page has to be tall enough to scroll, or "the pane did not move" is true of a pane
			// that cannot: with the browser's own focus stubbed out, the pane lands where the link put
			// it, and the real page must land in the same place.
			const tall = await mountReview({
				...REVIEW_PAGE,
				blocks: [
					{ start: 0, end: 0, kind: "heading", lines: ["# Add rate limiting"], level: 1, text: "Add rate limiting" },
					...Array.from({ length: 12 }, (_unused, i) => ({
						start: i + 1,
						end: i + 1,
						kind: "paragraph" as const,
						lines: [
							`Start with the token bucket, one bucket per client and one refill per second: ${i}.`,
							`A refusal names the wait, so a client backs off instead of retrying into the same wall: ${i}.`,
						],
					})),
					{ start: 20, end: 20, kind: "heading", lines: ["## Rollout"], level: 2, text: "Rollout" },
					...Array.from({ length: 4 }, (_unused, i) => ({
						start: 21 + i,
						end: 21 + i,
						kind: "paragraph" as const,
						lines: [`Ship behind a flag, and widen it one gateway at a time: ${i}.`],
					})),
				],
				outline: [
					{ id: "s-0", line: 0, level: 1, text: "Add rate limiting" },
					{ id: "s-20", line: 20, level: 2, text: "Rollout" },
				],
			});
			try {
				const suppressed = await openReview(browser, tall.url);
				let anchorOnly = 0;
				try {
					await suppressed.evaluate(() => {
						const win = globalThis as unknown as {
							HTMLElement: { prototype: { focus: (this: unknown, options?: unknown) => void } };
							__focusCalls: Array<{ id: string; preventScroll: boolean }>;
						};
						win.__focusCalls = [];
						win.HTMLElement.prototype.focus = function (this: unknown, options?: unknown): void {
							const node = this as { id: string };
							win.__focusCalls.push({
								id: node.id,
								preventScroll: (options as { preventScroll?: boolean } | undefined)?.preventScroll === true,
							});
						};
					});
					await suppressed.locator("#outline-list a").nth(1).click();
					const calls = await suppressed.evaluate(
						() =>
							(globalThis as unknown as { __focusCalls: Array<{ id: string; preventScroll: boolean }> }).__focusCalls,
					);
					expect(calls).toEqual([{ id: "s-20", preventScroll: true }]);
					anchorOnly = await paneTop(suppressed);
					expect(anchorOnly, "the page must be tall enough for the jump to scroll it").toBeGreaterThan(0);
				} finally {
					await suppressed.close();
				}

				const real = await openReview(browser, tall.url);
				try {
					await real.locator("#outline-list a").nth(1).click();
					await real.waitForFunction(
						() =>
							(globalThis as unknown as { document: { activeElement: { id: string } | null } }).document.activeElement
								?.id === "s-20",
						undefined,
						{ timeout: REVIEW_PAINT_MS },
					);
					expect(await paneTop(real)).toBe(anchorOnly);
				} finally {
					await real.close();
				}
			} finally {
				await tall.close();
			}
		});
	});
}

{
	describe.skipIf(PLAN_CHROME === undefined)("the served view", () => {
		let browser: TestBrowser;
		let viewUrl = "";
		let closeView: () => Promise<void> = async () => {};

		beforeAll(async () => {
			const started = await mountReview(
				{ ...REVIEW_PAGE, ...VIEWER_PAGE },
				// The real server's answer for this token: a viewer, refused on every write route.
				{ caller: (token) => (token === "tok" ? VIEWER : undefined) },
			);
			viewUrl = started.url;
			closeView = started.close;
			browser = await launchPlanBrowser();
		}, HOOK_TIMEOUT_MS);

		afterAll(async () => {
			await browser?.close();
			await closeView();
		}, HOOK_TIMEOUT_MS);

		test("renders the plan, offers nothing to press, and logs no error", async () => {
			const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
			const errors: string[] = [];
			page.on("pageerror", (error) => errors.push(String(error)));
			page.on("console", (message) => {
				if (message.type() === "error") errors.push(message.text());
			});
			await page.goto(viewUrl, { waitUntil: "load" });
			await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });

			// The document is the review's: the same blocks, outline, and facts a reader came for.
			expect(await page.locator("#plan .bf-block").count()).toBe(4);
			expect(await page.textContent("#plan-title")).toBe("Add rate limiting");
			expect(await page.textContent("#fact-size")).toContain("sections");
			expect(await page.textContent(".review-finish")).toContain("View only");

			// And nothing that writes: no control, no bar to hold one, no dialog behind a key.
			for (const selector of ["#approve", "#save", "#cancel"]) {
				expect(await page.locator(selector).count()).toBe(0);
			}
			expect(await page.locator(".bf-app__actions").count()).toBe(0);
			// A shared link says whose page it is at the row's left end, which is the one control row a
			// viewer's page draws at all.
			expect(await page.textContent(".review-where__role")).toBe("View only");
			expect(await page.locator("#reading-section").count()).toBe(1);
			// A viewer's own page opens no composer: the rail's button is not drawn at all, so
			// hovering a block cannot reveal one.
			await page.locator("#plan .bf-block").first().hover();
			expect(await page.locator(".bf-block__add").count()).toBe(0);
			// The stored note renders read-only: its controls belong to whoever wrote it, and a
			// name in this browser's storage is not a claim to a note.
			expect(await page.locator(".bf-comment").count()).toBe(1);
			expect(await page.locator(".bf-comment__actions").count()).toBe(0);

			expect(errors).toEqual([]);
		});
	});
}
