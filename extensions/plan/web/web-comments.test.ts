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
} from "../../../test/helpers/plan-browser.ts";
import type { TestBrowser } from "../../../test/helpers/browser.ts";
import { pagePost, reviewSuite } from "../../../test/helpers/fixtures/plan-web.ts";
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
			expect(await page.textContent("#review-state")).toContain("unsaved");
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
					count: document.getElementById("notes-count").textContent
				};
			})()`)) as {
				aside: { left: number };
				head: { left: number; height: number };
				title: { left: number };
				card: { left: number };
				count: string;
			};
			expect(shape.head.height, "the head is one row").toBe(44);
			expect(shape.title.left - shape.head.left, "the head is inset like the shell's chrome").toBe(12);
			expect(shape.card.left - shape.head.left, "a card takes the head's edge").toBe(12);
			expect(shape.count, "the head counts the stored note").toBe("1");
			// A note written here counts too: the head reads the list, not a one-time number.
			await page.click('#plan .bf-block[data-line="4"] .bf-block__add');
			await page.waitForSelector(".bf-composer textarea", { timeout: REVIEW_PAINT_MS });
			await page.fill(".bf-composer textarea", "a second note");
			await page.click(".bf-composer__row .bf-btn--primary");
			await page.waitForFunction('document.getElementById("notes-count").textContent === "2"');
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

	test("a refine says what it is and how far it reaches, and a decline keeps its reason", async () => {
		const local = await mountReview({
			...REVIEW_PAGE,
			notes: [
				reviewNote(3, "cut it to a sentence", {
					intent: "refine",
					scope: "section",
					outcome: { state: "declined", rev: "rev-3", reason: "would drop the fallback path" },
				}),
			],
		});
		const page = await openReview(browser, local.url);
		try {
			const chip = "#review-notes .bf-notes__card .bf-note__intent, #review-notes .bf-note__intent";
			await page.waitForSelector(chip, { timeout: REVIEW_PAINT_MS });
			expect(await page.textContent(chip)).toBe("REFINE \u00b7 this section");
			expect(await page.textContent(".bf-note__outcome")).toBe("declined: would drop the fallback path");
			// The state is on the card as a fact, so a rule can paint it and a reader can find it.
			expect(await page.$$eval('#review-notes .bf-note[data-outcome="declined"]', (nodes) => nodes.length)).toBe(1);
		} finally {
			await local.close();
		}
	});

	test("lets a saved note become a refine, and takes it back on cancel", async () => {
		const local = await mountReview({ ...REVIEW_PAGE, notes: [reviewNote(3, "needs a rollback step")] });
		const page = await openReview(browser, local.url);
		try {
			const chip = "#review-notes .bf-note__intent";
			expect(await page.$$eval(chip, (nodes) => nodes.length), "a plain note says nothing").toBe(0);
			// Edit: the composer's row, prefilled from the note.
			await page.click("#review-notes .bf-comment__actions button:nth-child(2)");
			await page.waitForSelector("#review-notes .bf-comment .bf-intents", { timeout: REVIEW_PAINT_MS });
			expect(
				await page.$$eval('#review-notes .bf-comment [data-intent="note"][aria-pressed="true"]', (nodes) => nodes.length),
				"the row opens on what the note is",
			).toBe(1);
			await page.click('#review-notes .bf-comment [data-intent="refine"]');
			await page.click("#review-notes .bf-comment .bf-scope");
			await page.click("#review-notes .bf-comment .bf-comment__row .bf-btn--primary");
			await page.waitForFunction(() => {
				const doc = (
					globalThis as unknown as {
						document: { querySelector(selector: string): { textContent: string | null } | null };
					}
				).document;
				return doc.querySelector("#review-notes .bf-note__intent")?.textContent === "REFINE \u00b7 this plan";
			});
			const draft = (await page.evaluate('JSON.parse(sessionStorage.getItem("bf-review-draft") || "{}")')) as {
				notes: Array<{ text: string; intent?: string; scope?: string }>;
			};
			expect(draft.notes[0]).toMatchObject({ text: "needs a rollback step", intent: "refine", scope: "plan" });
			// Cancel puts the note back as it was: changing a refine to an ask is an edit, not a save.
			await page.click("#review-notes .bf-comment__actions button:nth-child(2)");
			await page.waitForSelector("#review-notes .bf-comment .bf-intents", { timeout: REVIEW_PAINT_MS });
			await page.click('#review-notes .bf-comment [data-intent="ask"]');
			await page.click("#review-notes .bf-comment .bf-comment__row .bf-btn");
			await page.waitForFunction(() => {
				const doc = (
					globalThis as unknown as {
						document: { querySelector(selector: string): { textContent: string | null } | null };
					}
				).document;
				return doc.querySelector("#review-notes .bf-note__intent")?.textContent === "REFINE \u00b7 this plan";
			});
			const restored = (await page.evaluate('JSON.parse(sessionStorage.getItem("bf-review-draft") || "{}")')) as {
				notes: Array<{ intent?: string; scope?: string }>;
			};
			expect(restored.notes[0], "cancel restores the refine the editor opened on").toMatchObject({
				intent: "refine",
				scope: "plan",
			});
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

	test("saves the list it holds, so the plan's notes are that list and no other", async () => {
		// One save, one list: the store replaces what the plan carries with what the page posted, which
		// is what makes a delete a delete. The replacement itself is `plan-note.test.ts`'s case; here it
		// is the wire — a note the page names and one it does not are both decided by the same list.
		const session = await start("# Plan\n\n## Context\n\nA paragraph.\n");
		const kept = postedNote("context", "keep this");
		const response = await pagePost(session, "/api/feedback", { notes: [kept] });
		expect(response.status).toBe(200);
		const result = await session.done;
		expect(result.status).toBe("saved");
		if (result.status !== "saved") return;
		expect(result.notes).toEqual([kept]);
		expect(result.plan.content).toContain("keep this");
	});

	test("settles a note, and the settlement is what a save stores", async () => {
		const session = await start("# Plan\n\n## Context\n\nA paragraph.\n");
		const settled = postedNote("context", "answered", { resolved: true });
		await pagePost(session, "/api/feedback", { notes: [settled] });
		const result = await session.done;
		expect(result.status).toBe("saved");
		if (result.status !== "saved") return;
		expect(result.notes[0]?.resolved).toBe(true);
		expect(result.plan.content).toContain('"resolved": true');
	});
});

test("keeps a settled card's ink, rather than fading it under AA", () => {
	// The 0.72 opacity took the 12px label to 3.12:1 (2.81:1 in light) and the quote to 3.26/3.15;
	// the success border, the "settled" word and the muted body carry the state instead.
	expect(REVIEW_CSS).not.toContain(".bf-comment--resolved .bf-comment__label");
	expect(REVIEW_CSS).not.toContain(".bf-comment--resolved .bf-comment__quote");
	expect(REVIEW_CSS).toContain(".bf-comment--resolved .bf-comment__body{color:var(--muted)}");
});
