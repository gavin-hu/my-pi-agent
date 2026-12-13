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

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	launchReviewBrowser,
	mountReview,
	openReview,
	postedNote,
	reviewNote,
	REVIEW_CHROME,
	REVIEW_PAGE,
	REVIEW_PAINT_MS,
} from "../../../../../test/helpers/plan-browser.ts";
import type { TestBrowser } from "../../../../../test/helpers/browser.ts";
import { pagePost, reviewSuite } from "../../../../../test/helpers/fixtures/plan-web.ts";
import { REVIEW_CSS } from "./web-page.ts";

let browser: TestBrowser;
const { start } = reviewSuite();

beforeAll(async () => {
	browser = await launchReviewBrowser();
}, 30_000);
afterAll(async () => {
	await browser?.close();
}, 30_000);

describe.skipIf(REVIEW_CHROME === undefined)("a note written on the page", () => {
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
			expect(await page.$$eval('#review-notes .bf-comments[data-line="4"] .bf-comment', (nodes) => nodes.length)).toBe(
				1,
			);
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

	test("posts the record a save stores, with the section and the quote", async () => {
		const session = await start("# Plan\n\n## Context\n\nA paragraph.\n");
		const posted = postedNote("context", "say which flag", { quote: "Ship behind a flag." });
		const response = await pagePost(session, "/api/feedback", { notes: [posted] });
		expect(response.status).toBe(200);
		const result = await session.done;
		expect(result.status).toBe("saved");
		if (result.status !== "saved") return;
		expect(result.notes).toEqual([posted]);
		// The plan carries the record, and the body carries no comment.
		expect(result.plan.content).toContain("say which flag");
		expect(result.plan.content).not.toContain("[!REVIEW]");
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

	test("posts the intent and scope a reader chose, and the outcome a revision left", async () => {
		const session = await start("# Plan\n\n## Context\n\nA paragraph.\n");
		const posted = postedNote("context", "cut it to a sentence", {
			intent: "refine",
			scope: "plan",
			outcome: { state: "declined", rev: "rev-3", reason: "would drop the fallback path" },
		});
		const response = await pagePost(session, "/api/feedback", { notes: [posted] });
		expect(response.status).toBe(200);
		const result = await session.done;
		expect(result.status).toBe("saved");
		if (result.status !== "saved") return;
		expect(result.notes).toEqual([posted]);
	});
});

test("keeps a settled card's ink, rather than fading it under AA", () => {
	// The 0.72 opacity took the 12px label to 3.12:1 (2.81:1 in light) and the quote to 3.26/3.15;
	// the success border, the "settled" word and the muted body carry the state instead.
	expect(REVIEW_CSS).not.toContain(".bf-comment--resolved .bf-comment__label");
	expect(REVIEW_CSS).not.toContain(".bf-comment--resolved .bf-comment__quote");
	expect(REVIEW_CSS).toContain(".bf-comment--resolved .bf-comment__body{color:var(--muted)}");
});

test("keeps a note's actions until the reader is at the card", () => {
	// Three verbs on every card at rest read as a toolbar beside the plan, and the block's own `+`
	// already waits for the pointer. Opacity rather than display, so the row keeps its box and its
	// tab stop: `:focus-within` is what draws it for a keyboard (#1723).
	expect(REVIEW_CSS).toContain(".bf-comment__actions{display:flex;gap:4px;opacity:0;");
	expect(REVIEW_CSS).toContain(
		".bf-comment:hover .bf-comment__actions,.bf-comment:focus-within .bf-comment__actions{opacity:1}",
	);
	// A device with no hover never meets that rule, so it draws the row as it draws the block's `+`.
	expect(REVIEW_CSS).toContain("@media (hover:none){\n.bf-block__add{opacity:1}\n.bf-comment__actions{opacity:1}\n}");
});

describe.skipIf(REVIEW_CHROME === undefined)("a finger's targets", () => {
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
