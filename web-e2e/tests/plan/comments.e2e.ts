/**
 * The plan review page's notes: comments, drafts-in-the-column, note kinds, outcomes and records,
 * driven in headless Chrome.
 *
 * Carries the retired browser suites `web-comments.test.ts`, `web-note-kind.test.ts`,
 * `web-note-outcome.test.ts` and `web-note-record.test.ts` (their Chrome-driven cases; the
 * Chrome-free session/wire and CSS cases live in the in-gate suites beside the source).
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Browser as TestBrowser } from "@playwright/test";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";
import {
	closePlanPagesAfterEach,
	launchPlanBrowser,
	mountReview,
	openReview,
	PLAN_CHROME,
	REVIEW_PAGE,
	REVIEW_PAINT_MS,
	reviewNote,
} from "../../fixtures/plan.ts";

closePlanPagesAfterEach();

{
	/**
	 * The review page's notes: the one list it draws, writes and saves.
	 *
	 * What these cases hold, now that a note is a record rather than a marker in the prose: the `+` files a
	 * note under the section the block sits in, with the words the reader selected as its quote; the note
	 * comes back after a repaint because it is drawn from the page's list and not from the DOM; a note the
	 * plan can no longer place falls to its section's heading and keeps its quote, and one whose section
	 * the plan lost is drawn in the box for notes nobody can place; and a delete is a delete, because a
	 * save replaces the plan's list with the page's.
	 */

	let browser: TestBrowser;

	beforeAll(async () => {
		browser = await launchPlanBrowser();
	}, HOOK_TIMEOUT_MS);
	afterAll(async () => {
		await browser?.close();
	}, HOOK_TIMEOUT_MS);

	describe.skipIf(PLAN_CHROME === undefined)("a note written on the page", () => {
		test("files under the block's section, quoting the selection, and redraws after a repaint", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				// The composer takes the quote the reader had selected when they pressed `+`.
				await page.click('#plan .bf-block[data-line="4"] .bf-block__add');
				await page.waitForSelector(".bf-composer textarea", { timeout: REVIEW_PAINT_MS });
				await page.fill(".bf-composer textarea", "say which flag");
				await page.click(".bf-composer__row .bf-btn--primary");
				const card = '#review-notes .bf-comments[data-line="4"] .bf-comment__body';
				await page.waitForSelector(card, { timeout: REVIEW_PAINT_MS });
				expect(await page.textContent(card)).toBe("say which flag");
				// The column owns the thread, and the document keeps no copy of it: the card is drawn
				// beside its block, not in the flow under it.
				expect(
					await page.$$eval('#review-notes .bf-comments[data-line="4"] .bf-comment', (nodes) => nodes.length),
				).toBe(1);
				expect(await page.$$eval("#plan .bf-comment", (nodes) => nodes.length)).toBe(0);

				// A repaint keeps it: the frame draws the page's list, so a note cannot be lost to one.
				await page.keyboard.press("v");
				await page.waitForSelector(card, { timeout: REVIEW_PAINT_MS });
				expect(await page.textContent(card)).toBe("say which flag");
				// The tab's unsent notes are the Save door's mark, not a word in the chip (#1739).
				expect(await page.isVisible("#save .review-save__dot")).toBe(true);
			} finally {
				await local.close();
			}
		});

		test("the card is a layer over the words, not a child of the document", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				await page.click('#plan .bf-block[data-line="4"] .bf-block__add');
				await page.waitForSelector(".bf-layer .bf-composer", { timeout: REVIEW_PAINT_MS });
				// The document holds no copy of the card: it is the pane's layer, beside the blocks, and
				// the layer is the only box that floats — a click on a word under it still reaches the word.
				expect(await page.$$eval("#plan .bf-composer", (nodes) => nodes.length)).toBe(0);
				expect(await page.$$eval(".bf-layer .bf-composer[data-line][data-flip]", (nodes) => nodes.length)).toBe(1);
				// The layer takes no clicks of its own, so a word under the card is still the reader's.
				expect(await page.$$eval(".bf-layer", (nodes) => nodes.map((node) => node.tagName))).toEqual(["DIV"]);
			} finally {
				await local.close();
			}
		});

		test("leads the column with a 44px head and counts what it draws", async () => {
			// The head was a UA paragraph: 0 inset, a 15px line, 58px of margin — flush against the aside's
			// border while its cards were indented 16. It is a row now, on the cards' own edge, and its
			// count is painted from the list rather than typed once in the markup.
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				const shape = (await page.evaluate(`(function () {
				function box(selector) {
					var rect = document.querySelector(selector).getBoundingClientRect();
					return { left: Math.round(rect.left), height: Math.round(rect.height) };
				}
				return {
					aside: box("#review-notes"),
					head: box("#review-notes .bf-aside__head"),
					title: box("#review-notes .review-notes__title"),
					card: box("#review-notes .bf-comment"),
					pad: parseFloat(getComputedStyle(document.querySelector("#review-notes .review-notes__title")).paddingLeft),
					count: document.getElementById("notes-count").textContent
				};
			})()`)) as {
					aside: { left: number };
					head: { left: number; height: number };
					title: { left: number; height: number };
					card: { left: number };
					pad: number;
					count: string;
				};
				expect(shape.title.height, "the head is one 44px row").toBe(44);
				expect(shape.pad, "the head's label is inset like the shell's chrome").toBe(12);
				expect(shape.card.left - shape.head.left, "a card takes the head's inset").toBe(12);
				expect(shape.count, "the head counts the stored note").toBe("1");
				// A note written here counts too: the head reads the list, not a one-time number.
				await page.click('#plan .bf-block[data-line="4"] .bf-block__add');
				await page.waitForSelector(".bf-composer textarea", { timeout: REVIEW_PAINT_MS });
				await page.fill(".bf-composer textarea", "a second note");
				await page.click(".bf-composer__row .bf-btn--primary");
				await page.waitForFunction(() => {
					const doc = (
						globalThis as unknown as {
							document: { getElementById(id: string): { textContent: string | null } | null };
						}
					).document;
					return doc.getElementById("notes-count")?.textContent === "2";
				});
			} finally {
				await local.close();
			}
		});

		test("a selection anchors the card to its words, and the block does not move", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				// Select the words of the block the note will be about, as a reader dragging across them does.
				// Written as a string so the browser's own globals stay the browser's: this suite's
				// TypeScript has no DOM lib, which is why every other case drives the page through selectors.
				await page.evaluate(`(() => {
				const wrap = document.querySelector('#plan .bf-block[data-line="4"]');
				const walker = document.createTreeWalker(wrap, NodeFilter.SHOW_TEXT, null);
				const node = walker.nextNode();
				const range = document.createRange();
				range.setStart(node, 0);
				range.setEnd(node, Math.min(12, node.data.length));
				const selection = window.getSelection();
				selection.removeAllRanges();
				selection.addRange(range);
			})()`);
				const picked = String((await page.evaluate("window.getSelection().toString()")) ?? "");
				expect(picked.trim()).not.toBe("");
				const before = (await page.locator('#plan .bf-block[data-line="4"]').boundingBox())?.y ?? 0;
				await page.click('#plan .bf-block[data-line="4"] .bf-block__add');
				await page.waitForSelector(".bf-layer .bf-composer[data-offset]", { timeout: REVIEW_PAINT_MS });
				const after = (await page.locator('#plan .bf-block[data-line="4"]').boundingBox())?.y ?? 0;
				// The quote is the words the reader picked, and the anchor names them by offsets, not by line.
				expect(await page.textContent(".bf-quote-chip")).toContain(picked.trim());
				// A floating card reflows nothing: the document under it keeps its geometry.
				expect(Math.abs(after - before)).toBeLessThan(1);
			} finally {
				await local.close();
			}
		});

		test("the column's own control opens a card at the reading line", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				await page.click("#note-add");
				await page.waitForSelector(".bf-layer .bf-composer[data-line]", { timeout: REVIEW_PAINT_MS });
				// A note is filed under a section, so the card never lands on the plan's own H1.
				const line = Number(await page.getAttribute(".bf-layer .bf-composer", "data-line"));
				expect(line).toBeGreaterThan(0);
			} finally {
				await local.close();
			}
		});

		test("c opens on the selected words, with the quote, whatever the keyboard cursor says", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				// Nothing has been focused, so `activeIndex` is -1: the selection is the only target.
				await page.evaluate(`(() => {
				const wrap = document.querySelector('#plan .bf-block[data-line="4"]');
				const walker = document.createTreeWalker(wrap, NodeFilter.SHOW_TEXT, null);
				const node = walker.nextNode();
				const range = document.createRange();
				range.setStart(node, 0);
				range.setEnd(node, Math.min(8, node.data.length));
				const selection = window.getSelection();
				selection.removeAllRanges();
				selection.addRange(range);
			})()`);
				const picked = String((await page.evaluate("window.getSelection().toString()")) ?? "");
				await page.keyboard.press("c");
				await page.waitForSelector(".bf-layer .bf-composer", { timeout: REVIEW_PAINT_MS });
				expect(await page.getAttribute(".bf-layer .bf-composer", "data-line")).toBe("4");
				expect(await page.textContent(".bf-quote-chip")).toContain(picked);
			} finally {
				await local.close();
			}
		});

		test("a thread in the column is spaced to its block and carries the arm back to it", async () => {
			const local = await mountReview({ ...REVIEW_PAGE, notes: [reviewNote(4, "name the ceiling")] });
			const page = await openReview(browser, local.url);
			try {
				// The spacer is the match to the block above it: a thread that started at the column's top
				// would read as a margin note on the first block whatever block it was written on.
				await page.waitForSelector("#review-notes .bf-notes__pad", { timeout: REVIEW_PAINT_MS });
				const height = await page.evaluate(
					'parseFloat(document.querySelector("#review-notes .bf-notes__pad").style.height || "0")',
				);
				expect(Number(height)).toBeGreaterThan(0);
				// The first card of the thread is the one wearing the leader.
				expect(
					await page.$$eval("#review-notes .bf-comments[data-line='4'] .bf-note__tether", (nodes) => nodes.length),
				).toBe(1);
			} finally {
				await local.close();
			}
		});

		test("print carries the threads inline and takes the copies away afterwards", async () => {
			const local = await mountReview({ ...REVIEW_PAGE, notes: [reviewNote(4, "name the ceiling")] });
			const page = await openReview(browser, local.url);
			try {
				await page.waitForSelector("#review-notes .bf-comments", { timeout: REVIEW_PAINT_MS });
				await page.evaluate("window.dispatchEvent(new Event('beforeprint'))");
				// The column is hidden on paper, so each thread is drawn under its own block for the job.
				expect(await page.$$eval('#plan [data-printed="1"] .bf-comment__body', (nodes) => nodes.length)).toBe(1);
				await page.evaluate("window.dispatchEvent(new Event('afterprint'))");
				expect(await page.$$eval('[data-printed="1"]', (nodes) => nodes.length)).toBe(0);
			} finally {
				await local.close();
			}
		});

		test("reads a stored refine's chip, and edits it as the note the page can write", async () => {
			// The record's third kind stays readable: a ledger written before Refine became the page's own
			// door still draws its chip, and a reader who edits it gets the page's two kinds — the words are
			// kept, and the direction is no longer something the composer asks a note to be (#1685).
			const local = await mountReview({
				...REVIEW_PAGE,
				notes: [reviewNote(3, "needs a rollback step", { intent: "refine", scope: "plan" })],
			});
			const page = await openReview(browser, local.url);
			try {
				expect(await page.textContent("#review-notes .bf-note__intent"), "the stored reach is named").toBe(
					"REFINE \u00b7 this plan",
				);
				await page.click("#review-notes .bf-comment__actions button:nth-child(2)");
				await page.waitForSelector("#review-notes .bf-comment .bf-intents", { timeout: REVIEW_PAINT_MS });
				expect(
					await page.$$eval("#review-notes .bf-comment .bf-intent", (nodes) =>
						nodes.map((node) => node.getAttribute("data-intent")),
					),
					"the editor offers the page's two kinds, not the record's three",
				).toEqual(["note", "ask"]);
				// Cancel puts the note back exactly as it was, scope and all: an edit the reader abandoned is
				// not a save, and the stored kind is not the composer's to lose.
				await page.click("#review-notes .bf-comment .bf-comment__row .bf-btn");
				await page.waitForFunction(() => {
					const doc = (
						globalThis as unknown as {
							document: { querySelector(selector: string): { textContent: string | null } | null };
						}
					).document;
					return doc.querySelector("#review-notes .bf-note__intent")?.textContent === "REFINE \u00b7 this plan";
				});
			} finally {
				await local.close();
			}
		});
	});
	describe.skipIf(PLAN_CHROME === undefined)("a finger's targets", () => {
		interface Finger {
			add: { h: number; up: boolean };
			actions: number;
			note: number;
			more: number;
			switchItem: number;
			help: { w: number; h: number };
			theme: { w: number; h: number };
		}

		/**
		 * Every target, measured in the page. The plus button is read as a finger meets it: a point 8px
		 * outside its ink that its `::after` ring has to own (#1678).
		 */
		const MEASURE = `(function () {
		function box(selector) { var n = document.querySelector(selector); if (!n) return { w: 0, h: 0 }; var r = n.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; }
		var add = box(".bf-block__add");
		var node = document.querySelector(".bf-block__add");
		var up = false;
		if (node) { var r = node.getBoundingClientRect(); var at = document.elementFromPoint(r.left - 8, r.top + r.height / 2); up = !!(at && at.closest && at.closest(".bf-block__add")); }
		return { add: { h: add.h, up: up }, actions: box(".bf-comment__actions .bf-btn").h, note: box("#note-add").h, more: box("#review-more > summary").h, switchItem: box("#review-view .bf-tabs__item").h, help: box("#keys-open"), theme: box(".bf-app__chrome .bf-btn") };
	})()`;

		test("gives every control a thumb's width at 390, and leaves a mouse at 24", async () => {
			// `pointer:coarse` is what the fix rides on, so the tab is a touch context, not a narrow one.
			const local = await mountReview({ ...REVIEW_PAGE, notes: [reviewNote(3, "name the ceiling")] });
			const touch = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
			const desk = await browser.newPage({ viewport: { width: 1280, height: 900 } });
			try {
				await touch.goto(local.url, { waitUntil: "load" });
				await touch.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
				// The view switch lives in the fold, which is shut at boot on a phone.
				await touch.click("#review-sections > summary");
				const finger = (await touch.evaluate(MEASURE)) as Finger;
				expect(finger.add.h, "the block's + keeps its 24px ink").toBe(24);
				expect(finger.add.up, "and its ring owns a point 8px outside it").toBe(true);
				for (const [name, value] of Object.entries({
					actions: finger.actions,
					note: finger.note,
					more: finger.more,
					switchItem: finger.switchItem,
					help: finger.help.h,
					theme: finger.theme.h,
				})) {
					expect(value, `${name} is a thumb's height`).toBeGreaterThanOrEqual(44);
				}
				expect(finger.help.w, "the help box is square enough to hit").toBeGreaterThanOrEqual(44);
				expect(finger.theme.w, "and so is the theme's").toBeGreaterThanOrEqual(44);
				// The same page with a mouse is the page it was: 24px ink, 24px buttons, no ring.
				await desk.goto(local.url, { waitUntil: "load" });
				await desk.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
				const mouse = (await desk.evaluate(MEASURE)) as Finger;
				expect(mouse.add.h, "a mouse keeps the 24px disc").toBe(24);
				expect(mouse.add.up, "and no ring: the gutter is the sentence's").toBe(false);
				expect(mouse.actions, "a card's action is 24 tall for a mouse").toBe(24);
				// The kit's icon box is the mouse's: the finger's 44 is a components-layer rule inside a
				// coarse query (#1691), so a desk context reads the 30 the base rule states.
				expect(mouse.help.w, "and the chrome's icon box is 30 for a mouse").toBe(30);
			} finally {
				await touch.goto("about:blank");
				await touch.close();
				await desk.goto("about:blank");
				await desk.close();
				await local.close();
			}
		});
	});
}

{
	/**
	 * The row that says what a note is: two answers, and the sentence under them that explains the one
	 * the reader pressed.
	 *
	 * A refine is the page's own door now (#1685) — the row is Approve & run, Refine, Save feedback — so
	 * the composer offers the record's other two kinds and no reach chip. These cases hold what the row
	 * owes a reader who has never opened the docs: the words on the pills are the record's own, pressing
	 * one repaints the gloss, the composer's button and its hint, the two are one radio group so the
	 * arrows move the choice, and they stay on one line at a phone's width.
	 */

	let browser: TestBrowser;

	beforeAll(async () => {
		browser = await launchPlanBrowser();
	}, HOOK_TIMEOUT_MS);
	afterAll(async () => {
		await browser?.close();
	}, HOOK_TIMEOUT_MS);

	/** The composer's row, opened on the first block of the fixture plan. */
	async function openRow(page: Awaited<ReturnType<typeof openReview>>): Promise<void> {
		await page.click('#plan .bf-block[data-line="1"] .bf-block__add');
		await page.waitForSelector(".bf-composer .bf-intents", { timeout: REVIEW_PAINT_MS });
	}

	describe.skipIf(PLAN_CHROME === undefined)("the row that says what a note is", () => {
		test("opens on a note, and the kind's own words are on the button and in the field", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				await openRow(page);
				// The gloss is the table's clause for a note, not a second copy of it.
				expect(await page.textContent(".bf-composer .bf-intents__gloss")).toBe(
					"an argument, which the agent weighs before it revises.",
				);
				expect(await page.textContent(".bf-composer__row .bf-btn--primary")).toBe("Add note");
				expect(await page.getAttribute(".bf-composer textarea", "placeholder")).toContain("Leave a note");
				// The record's third kind is not one a note may wear here, and the reach it carried has no
				// control to sit on: the direction is the review's own dialog.
				expect(
					await page.$$eval(".bf-composer .bf-intent", (nodes) =>
						nodes.map((node) => node.getAttribute("data-intent")),
					),
				).toEqual(["note", "ask"]);
				expect(await page.$$eval(".bf-composer .bf-scope", (nodes) => nodes.length)).toBe(0);
			} finally {
				await local.close();
			}
		});

		test("pressing the other kind repaints the gloss, the button and the hint", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				await openRow(page);
				// A question says what it wants back.
				await page.click('.bf-composer .bf-intent[data-intent="ask"]');
				expect(await page.textContent(".bf-composer .bf-intents__gloss")).toBe(
					"a question, answered in words on its card.",
				);
				expect(await page.textContent(".bf-composer__row .bf-btn--primary")).toBe("Add question");
				expect(
					await page.$$eval('.bf-composer .bf-intent[aria-checked="true"]', (nodes) =>
						nodes.map((node) => node.getAttribute("data-intent")),
					),
				).toEqual(["ask"]);
				// And back to an argument, which is where the composer opened.
				await page.click('.bf-composer .bf-intent[data-intent="note"]');
				expect(await page.textContent(".bf-composer__row .bf-btn--primary")).toBe("Add note");
			} finally {
				await local.close();
			}
		});

		test("is one radio group: the chosen answer holds the tab stop and the arrows move it", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				await openRow(page);
				expect(await page.$eval(".bf-composer .bf-intents__kinds", (node) => node.getAttribute("role"))).toBe(
					"radiogroup",
				);
				// One answer is reachable by Tab, the other only by the arrows, as a radio group is.
				expect(
					await page.$$eval(".bf-composer .bf-intent[tabindex='0']", (nodes) =>
						nodes.map((node) => node.getAttribute("data-intent")),
					),
				).toEqual(["note"]);
				await page.focus('.bf-composer .bf-intent[data-intent="note"]');
				await page.keyboard.press("ArrowRight");
				expect(
					(await page.evaluate(
						'document.activeElement && document.activeElement.getAttribute("data-intent")',
					)) as string,
				).toBe("ask");
				expect(await page.textContent(".bf-composer__row .bf-btn--primary")).toBe("Add question");
			} finally {
				await local.close();
			}
		});

		test("keeps the two answers on one line, and the gloss under them, at a phone's width", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				await page.setViewportSize({ width: 360, height: 720 });
				await openRow(page);
				const measured = await page.evaluate(`(function () {
				var row = document.querySelector(".bf-composer .bf-intents__row");
				var pills = row.querySelectorAll(".bf-intent");
				var tops = [];
				for (var i = 0; i < pills.length; i += 1) tops.push(Math.round(pills[i].getBoundingClientRect().top));
				var gloss = document.querySelector(".bf-composer .bf-intents__gloss").getBoundingClientRect();
				return { sameLine: tops.every(function (top) { return top === tops[0]; }), glossBelow: gloss.top > row.getBoundingClientRect().top };
			})()`);
				expect(measured).toEqual({ sameLine: true, glossBelow: true });
			} finally {
				await local.close();
			}
		});
	});
}

{
	/**
	 * What a card says became of a note: the state, the revision, and the agent's own words.
	 *
	 * A note's kind decides what an answer may be, and this is the surface that shows it: a direction comes
	 * back applied or declined with a reason, and a question comes back answered with the words — one field
	 * on the record, told apart by the state in front of it. A plain note keeps no line at all, because it
	 * asked nothing.
	 */

	let browser: TestBrowser;

	beforeAll(async () => {
		browser = await launchPlanBrowser();
	}, HOOK_TIMEOUT_MS);
	afterAll(async () => {
		await browser?.close();
	}, HOOK_TIMEOUT_MS);

	describe.skipIf(PLAN_CHROME === undefined)("what became of a note", () => {
		test("a refine says what it is and how far it reaches, and a decline keeps its reason", async () => {
			const local = await mountReview({
				...REVIEW_PAGE,
				notes: [
					reviewNote(3, "cut it to a sentence", {
						intent: "refine",
						scope: "section",
						outcome: { state: "declined", rev: "3", reason: "would drop the fallback path" },
					}),
				],
			});
			const page = await openReview(browser, local.url);
			try {
				const chip = "#review-notes .bf-notes__card .bf-note__intent, #review-notes .bf-note__intent";
				await page.waitForSelector(chip, { timeout: REVIEW_PAINT_MS });
				expect(await page.textContent(chip)).toBe("REFINE \u00b7 this section");
				expect(await page.textContent(".bf-note__outcome")).toBe("declined in rev 3: would drop the fallback path");
				// The state is on the card as a fact, so a rule can paint it and a reader can find it.
				expect(await page.$$eval('#review-notes .bf-note[data-outcome="declined"]', (nodes) => nodes.length)).toBe(1);
			} finally {
				await local.close();
			}
		});

		test("an answered ask prints the words it was answered with, and its own state", async () => {
			// An ask returns words (doc/notes.ts's key says so), and they land in the outcome's reason: the
			// card is the only place a reader meets them, so the state alone would be a promise kept nowhere.
			const local = await mountReview({
				...REVIEW_PAGE,
				notes: [
					reviewNote(3, "is the burst 10/s?", {
						intent: "ask",
						outcome: { state: "answered", rev: "4", reason: "ten tokens, the burst case" },
					}),
				],
			});
			const page = await openReview(browser, local.url);
			try {
				await page.waitForSelector(".bf-note__outcome", { timeout: REVIEW_PAINT_MS });
				expect(await page.textContent(".bf-note__intent")).toBe("ASK");
				expect(await page.textContent(".bf-note__outcome")).toBe("answered in rev 4: ten tokens, the burst case");
				expect(await page.$$eval('#review-notes .bf-note[data-outcome="answered"]', (nodes) => nodes.length)).toBe(1);
			} finally {
				await local.close();
			}
		});

		test("an applied note states the revision it came back in, and a plain note states nothing", async () => {
			const local = await mountReview({
				...REVIEW_PAGE,
				notes: [
					reviewNote(3, "name the ceiling", {
						intent: "refine",
						scope: "block",
						outcome: { state: "applied", rev: "3" },
					}),
					reviewNote(3, "and say what it answers with"),
				],
			});
			const page = await openReview(browser, local.url);
			try {
				await page.waitForSelector(".bf-note__outcome", { timeout: REVIEW_PAINT_MS });
				expect(await page.textContent(".bf-note__outcome")).toBe("applied in rev 3");
				// The header said who wrote it: a plain note carries no intent chip and no outcome line.
				expect(await page.$$eval("#review-notes .bf-comment", (nodes) => nodes.length)).toBe(2);
				expect(await page.$$eval("#review-notes .bf-note__outcome", (nodes) => nodes.length)).toBe(1);
				expect(await page.$$eval("#review-notes .bf-note__intent", (nodes) => nodes.length)).toBe(1);
			} finally {
				await local.close();
			}
		});
	});
}

{
	/**
	 * Where a note lands, and what a save stores.
	 *
	 * The page's placement rules and the wire, kept apart from the composer's own suite: a note whose
	 * words the plan no longer holds hangs on its section's heading, one whose section left the plan is
	 * drawn in the orphan box, and a save replaces the plan's list with the page's — so a delete is a
	 * delete and a settlement is a record.
	 */

	let browser: TestBrowser;

	beforeAll(async () => {
		browser = await launchPlanBrowser();
	}, HOOK_TIMEOUT_MS);
	afterAll(async () => {
		await browser?.close();
	}, HOOK_TIMEOUT_MS);

	describe.skipIf(PLAN_CHROME === undefined)("the note a save stores", () => {
		test("draws a note under the heading its section opens on, quote and all", async () => {
			// The plan no longer holds the words where the reader saw them: the island places the note on
			// the section's heading, and the card still says what it was about.
			const local = await mountReview({
				...REVIEW_PAGE,
				notes: [reviewNote(3, "needs a rollback step", { quote: "Ship behind a flag." })],
			});
			const page = await openReview(browser, local.url);
			try {
				const body = '#review-notes .bf-comments[data-line="3"] .bf-comment__body';
				await page.waitForSelector(body, { timeout: REVIEW_PAINT_MS });
				expect(await page.textContent(body)).toBe("needs a rollback step");
				expect(await page.textContent(".bf-comment__quote")).toBe("\u201cShip behind a flag.\u201d");
			} finally {
				await local.close();
			}
		});

		test("draws a note whose section the plan lost in the box for notes nobody can place", async () => {
			const local = await mountReview({
				...REVIEW_PAGE,
				notes: [{ note: { at: "2026-12-09T10:00:00.000Z", section: "verification", text: "ten pass?" } }],
			});
			const page = await openReview(browser, local.url);
			try {
				const box = ".bf-comments--orphans .bf-comment__body";
				await page.waitForSelector(box, { timeout: REVIEW_PAINT_MS });
				expect(await page.textContent(box)).toBe("ten pass?");
				expect(await page.textContent(".bf-comments--orphans > p")).toContain("no longer has");
			} finally {
				await local.close();
			}
		});

		test("offers no control on a block above the first section, because a note names one", async () => {
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				// The plan's own H1 carries no section, so it carries no `+`.
				expect(await page.$$eval('#plan .bf-block[data-line="0"] .bf-block__add', (nodes) => nodes.length)).toBe(0);
				expect(await page.$$eval('#plan .bf-block[data-line="1"] .bf-block__add', (nodes) => nodes.length)).toBe(1);
			} finally {
				await local.close();
			}
		});
	});
}
