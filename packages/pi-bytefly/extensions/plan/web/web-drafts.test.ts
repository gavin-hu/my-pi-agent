/**
 * The review's comment drafts, driven the way a reader uses them.
 *
 * A comment is written in one of two fields — the composer under a block, or the editor a
 * card's Edit opens — and either is text the page has not committed. The composer had its
 * guards; the editor did not, so Escape closed the review over it, a card action repainted
 * it away, and a live frame dropped it. These cases drive the shipped page through both
 * fields: the text survives a repaint, one draft at a time, Escape peels the editor, and a
 * write puts the tab stop on the card it changed.
 *
 * Where the machine has no browser the suite skips, naming `PI_CHROME`, so `bun run check`
 * stays green there.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type TestBrowser } from "../../../../../test/helpers/browser.ts";
import {
	type Doc,
	mountReview,
	openPlanTab,
	openReview,
	REVIEW_CHROME,
	REVIEW_PAGE,
	REVIEW_PAINT_MS,
	launchReviewBrowser,
	reviewNote,
} from "../../../../../test/helpers/plan-browser.ts";
import { storeDraft } from "./web-draft.ts";

let browser: TestBrowser;

/** Let the fire-and-forget write reach its `then`, and its `catch` if it throws. */
async function flushed(): Promise<void> {
	for (let tick = 0; tick < 5; tick += 1) await Promise.resolve();
}

/** A plan long enough that the pane scrolls well past a screen: a note's words can leave it. */
const LONG = {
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
};

/** What a case reads of the open card and the words it is about. */
interface CardState {
	cardTop: number;
	blockTop: number;
	paneTop: number;
	pinned: string | null;
	line: string;
}

/** The card, its block on line 12, and the layer's edge, as the page draws them now. */
function cardState(): string {
	return `(function () {
		var card = document.querySelector(".bf-layer .bf-composer");
		var block = document.querySelector('#plan .bf-block[data-line="12"]');
		var pane = document.querySelector(".bf-layer").getBoundingClientRect();
		var box = card.getBoundingClientRect();
		var line = card.querySelector(".bf-composer__pin");
		return {
			cardTop: Math.round(box.top),
			blockTop: Math.round(block.getBoundingClientRect().top),
			paneTop: Math.round(pane.top),
			pinned: card.getAttribute("data-pinned"),
			line: line ? line.textContent : ""
		};
	})()`;
}

describe("storing a draft", () => {
	/** A page that may write, recording what it posts and what it says. */
	function page() {
		const posts: Array<{ url: string; body: unknown }> = [];
		const said: string[] = [];
		let answer: { ok: boolean; body: unknown } = { ok: true, body: { ok: true } };
		const deps = {
			writable: () => true,
			base: () => "/plan/a",
			token: () => "tok",
			setStatus: (text: string) => said.push(text),
			post: async (url: string, body: unknown) => {
				posts.push({ url, body });
				return answer;
			},
		};
		return { deps, posts, said, fail: (body: unknown) => (answer = { ok: false, body }) };
	}

	test("posts one note per add to the draft route, and stays quiet when it lands", async () => {
		const held = page();
		const note = { at: "2026-12-09T10:00:00.000Z", section: "steps", text: "half written" };

		storeDraft(held.deps, note);
		await flushed();

		expect(held.posts).toEqual([{ url: "/plan/a/api/draft?token=tok", body: { note } }]);
		expect(held.said).toEqual([]);
	});

	test("says the tab is keeping it when the server refuses, and keeps it anyway", async () => {
		const held = page();
		held.fail({ error: "The plan changed while you were reading it." });

		storeDraft(held.deps, { at: "2026-12-09T10:00:00.000Z", section: "steps", text: "half written" });
		await flushed();

		// A refusal costs the other surface's view of the note, never the note: it still rides the round.
		expect(held.said.at(-1)).toContain("The note is in this tab only: The plan changed");
	});

	test("a viewer, or a review that has ended, writes nothing", async () => {
		const held = page();
		storeDraft({ ...held.deps, writable: () => false }, { at: "", section: "steps", text: "x" });
		await flushed();

		expect(held.posts).toEqual([]);
	});
});

describe.skipIf(REVIEW_CHROME === undefined)("the review's comment drafts", () => {
	beforeAll(async () => {
		browser = await launchReviewBrowser();
	}, 30_000);

	afterAll(async () => {
		await browser?.close();
	}, 30_000);

	test("cancelling an edit puts the comment back and keeps nothing", async () => {
		// The editor writes through on every keystroke so a reload cannot lose the text; Cancel is
		// the way back, so it restores the body the editor opened on rather than leaving the
		// draft with a half-edited note.
		const local = await mountReview({ ...REVIEW_PAGE, notes: [reviewNote(1, "before")] });
		const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
		try {
			await page.waitForSelector(".bf-comment", { timeout: REVIEW_PAINT_MS });
			await page.click(".bf-comment__actions button:nth-of-type(2)");
			await page.fill(".bf-comment textarea", "after");
			await page.click(".bf-comment__row button");
			expect(await page.textContent(".bf-comment__body")).toBe("before");
			expect(await page.$$eval(".bf-comment textarea", (nodes) => nodes.length)).toBe(0);
		} finally {
			// The tab outlives this case's mount: park it before the server goes.
			await page.goto("about:blank");
			await local.close();
		}
	});

	test("a card action over a half-written comment refuses and leaves it alone", async () => {
		// Resolve and Delete repaint the thread they sit in, which would take the composer with
		// it: both refuse while the draft exists rather than resolving over a note nobody sent.
		const local = await mountReview({ ...REVIEW_PAGE, notes: [reviewNote(1, "mine")] });
		const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
		try {
			await page.waitForSelector(".bf-comment", { timeout: REVIEW_PAINT_MS });
			await page.click('#plan .bf-block[data-line="4"] .bf-block__add');
			await page.fill(".bf-composer textarea", "half a thought");
			await page.click(".bf-comment__actions button:nth-of-type(1)");
			expect(await page.textContent("#status")).toContain("Add or discard the comment you are writing.");
			expect(await page.$$eval(".bf-comment--resolved", (nodes) => nodes.length)).toBe(0);
			await page.click(".bf-comment__actions button:nth-of-type(3)");
			expect(await page.textContent("#status")).toContain("Add or discard the comment you are writing.");
			expect(await page.$$eval(".bf-comment", (nodes) => nodes.length)).toBe(1);
			expect(await page.inputValue(".bf-composer textarea")).toBe("half a thought");
		} finally {
			// The tab outlives this case's mount: park it before the server goes.
			await page.goto("about:blank");
			await local.close();
		}
	});

	test("one draft at a time: an editor and a composer refuse each other", async () => {
		// Edit replaces a card, so it is a repaint too; and the composer refuses over an edit, which
		// is the same guard read from the other side once both fields count as a draft.
		const local = await mountReview({ ...REVIEW_PAGE, notes: [reviewNote(1, "mine")] });
		const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
		try {
			await page.waitForSelector(".bf-comment", { timeout: REVIEW_PAINT_MS });
			await page.click('#plan .bf-block[data-line="4"] .bf-block__add');
			await page.fill(".bf-composer textarea", "half a thought");
			await page.click(".bf-comment__actions button:nth-of-type(2)");
			expect(await page.textContent("#status")).toContain("Add or discard the comment you are writing.");
			expect(await page.$$eval(".bf-comment textarea", (nodes) => nodes.length)).toBe(0);
			expect(await page.inputValue(".bf-composer textarea")).toBe("half a thought");

			// Close the composer, edit the note, and a second composer is refused the same way.
			await page.click(".bf-composer__row .bf-btn");
			await page.click(".bf-comment__actions button:nth-of-type(2)");
			await page.fill(".bf-comment textarea", "edited");
			await page.click('#plan .bf-block[data-line="4"] .bf-block__add');
			expect(await page.textContent("#status")).toContain("Add or discard the comment you are writing.");
			expect(await page.inputValue(".bf-comment textarea")).toBe("edited");
			expect(await page.$$eval(".bf-composer", (nodes) => nodes.length)).toBe(0);
		} finally {
			// The tab outlives this case's mount: park it before the server goes.
			await page.goto("about:blank");
			await local.close();
		}
	});

	test("the open card rides its words, and pins at the edge they leave", async () => {
		// The bug: the card is placed from its words' viewport rect into a layer that does not scroll, so
		// a scroll left it over text it was not about. It rides them now, and when they leave the pane it
		// pins to that edge with a line saying which way they went — closing would drop the half-written
		// note, which is the one thing this page does not do on its own.
		const local = await mountReview(LONG);
		const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
		try {
			await page.click('#plan .bf-block[data-line="12"] .bf-block__add');
			await page.waitForSelector(".bf-layer .bf-composer", { timeout: REVIEW_PAINT_MS });
			await page.fill(".bf-composer textarea", "half a thought");
			const at = (await page.evaluate(cardState())) as CardState;

			// The words are half a screen down; a scroll takes them up, and the card with them.
			await page.evaluate('document.getElementById("plan").scrollTop = 200');
			await page.waitForFunction(
				(top: number) => {
					const doc = (globalThis as unknown as { document: Doc }).document;
					const card = doc.querySelector(".bf-layer .bf-composer") as unknown as {
						getBoundingClientRect(): { top: number };
					} | null;
					return card !== null && Math.round(card.getBoundingClientRect().top) !== top;
				},
				at.cardTop,
				{ timeout: REVIEW_PAINT_MS },
			);
			const moved = (await page.evaluate(cardState())) as CardState;
			expect(moved.blockTop, "the words moved, so this case is not vacuous").toBeLessThan(at.blockTop);
			expect(
				Math.abs(moved.cardTop - at.cardTop - (moved.blockTop - at.blockTop)),
				"the card moved by what its words moved by",
			).toBeLessThanOrEqual(1);
			expect(moved.pinned, "the words are still on the pane").toBeNull();

			// Past the pane's top: the card waits at that edge and says so, and the note is not dropped.
			await page.evaluate('document.getElementById("plan").scrollTop = document.getElementById("plan").scrollHeight');
			await page.waitForFunction(
				() => {
					const doc = (globalThis as unknown as { document: Doc }).document;
					const card = doc.querySelector(".bf-layer .bf-composer");
					return card !== null && card.getAttribute("data-pinned") === "above";
				},
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			const gone = (await page.evaluate(cardState())) as CardState;
			expect(gone.pinned).toBe("above");
			expect(gone.line).toContain("above");
			expect(Math.abs(gone.cardTop - (gone.paneTop + 8)), "the card is at the pane's top edge").toBeLessThanOrEqual(1);
			expect(await page.inputValue(".bf-composer textarea"), "the note being written is still here").toBe(
				"half a thought",
			);

			// Back to the top: the card is over its words again, and the line is gone.
			await page.evaluate('document.getElementById("plan").scrollTop = 0');
			await page.waitForFunction(
				() =>
					(globalThis as unknown as { document: Doc }).document.querySelector(".bf-layer .bf-composer[data-pinned]") ===
					null,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			const back = (await page.evaluate(cardState())) as CardState;
			expect(back.pinned).toBeNull();
			expect(back.line).toBe("");
			expect(Math.abs(back.cardTop - at.cardTop), "and it came back to where it was").toBeLessThanOrEqual(1);
		} finally {
			// The tab outlives this case's mount: park it before the server goes.
			await page.goto("about:blank");
			await local.close();
		}
	});

	test("Escape cancels an edit before the composer and the review", async () => {
		// The old order asked only whether a composer was open, so Escape in an editor fell through
		// to the review's close and took the edit with it. One Escape now restores the note.
		const local = await mountReview({ ...REVIEW_PAGE, notes: [reviewNote(1, "before")] });
		const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
		try {
			await page.waitForSelector(".bf-comment", { timeout: REVIEW_PAINT_MS });
			await page.click(".bf-comment__actions button:nth-of-type(2)");
			await page.fill(".bf-comment textarea", "after");
			await page.keyboard.press("Escape");
			await page.waitForFunction(
				() => (globalThis as unknown as { document: Doc }).document.querySelector(".bf-comment textarea") === null,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.textContent(".bf-comment__body")).toBe("before");
			expect(await page.$eval("#plan", (node) => node.isConnected)).toBe(true);
			expect(await page.$eval("#save", (node) => (node as unknown as { disabled: boolean }).disabled)).toBe(false);
		} finally {
			// The tab outlives this case's mount: park it before the server goes.
			await page.goto("about:blank");
			await local.close();
		}
	});

	test("a reload puts the card back on the same words, not just the same block", async () => {
		// The draft keeps the selection as offsets into the block's text as well as its line: two
		// selections on one line are two anchors, and a card that came back under the block would be
		// pointing at words the reader had not picked.
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			await page.evaluate(`(() => {
				const wrap = document.querySelector('#plan .bf-block[data-line="1"]');
				const walker = document.createTreeWalker(wrap, NodeFilter.SHOW_TEXT, null);
				const node = walker.nextNode();
				const range = document.createRange();
				range.setStart(node, 0);
				range.setEnd(node, Math.min(10, node.data.length));
				const selection = window.getSelection();
				selection.removeAllRanges();
				selection.addRange(range);
			})()`);
			await page.click('#plan .bf-block[data-line="1"] .bf-block__add');
			await page.waitForSelector(".bf-layer .bf-composer[data-offset]", { timeout: REVIEW_PAINT_MS });
			const offsets = await page.getAttribute(".bf-layer .bf-composer", "data-offset");
			await page.fill(".bf-composer textarea", "half a thought");
			await page.reload();
			await page.waitForSelector(".bf-layer .bf-composer", { timeout: REVIEW_PAINT_MS });
			expect(await page.getAttribute(".bf-layer .bf-composer", "data-offset")).toBe(offsets);
			expect(await page.inputValue(".bf-layer .bf-composer textarea")).toBe("half a thought");
		} finally {
			await page.goto("about:blank");
			await local.close();
		}
	});

	test("adding a comment leaves focus on the new comment", async () => {
		// The composer used to close before the repaint, so the field the reader was in was gone
		// when the frame read focus and every add dropped the caret to the document. The frame
		// closes it now, and the write's hint puts the tab stop on the new card.
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			await page.click('#plan .bf-block[data-line="1"] .bf-block__add');
			await page.fill(".bf-composer textarea", "a committed note");
			await page.keyboard.press("Enter");
			await page.waitForFunction(
				() => (globalThis as unknown as { document: Doc }).document.querySelector(".bf-composer") === null,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.$eval(".bf-comment:focus", (node) => node.textContent)).toContain("a committed note");
		} finally {
			// The tab outlives this case's mount: park it before the server goes.
			await page.goto("about:blank");
			await local.close();
		}
	});
});
