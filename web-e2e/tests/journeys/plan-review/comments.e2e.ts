/**
 * The plan review page's notes: comments, note kinds and the composer's row, driven in headless
 * Chrome over the review page object.
 *
 * Carries the kept browser cases of the retired `comments.e2e.ts` (itself from `web-comments.test.ts`,
 * `web-note-kind.test.ts`, `web-note-outcome.test.ts` and `web-note-record.test.ts`). The note kind,
 * outcome, orphan and block-control markup lives in `web-markup.test.ts`; the static geometry and
 * target sizes are the plan visual matrix's; the moved-quote placement is already covered by
 * `read.e2e.ts`.
 */

import { describe, expect, test } from "../../../fixtures/test.ts";
import { mountReview, openReview, REVIEW_PAGE, REVIEW_PAINT_MS, reviewNote } from "../../../fixtures/plan.ts";
import { ReviewPage } from "../../../pages/review.page.ts";

async function reviewed(url: string): Promise<ReviewPage> {
	return new ReviewPage(await openReview(url));
}

describe("a note written on the page", () => {
	test("files under the block's section, quoting the selection, and redraws after a repaint", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = await reviewed(local.url);
		try {
			await review.clickAdd(4);
			await expect(review.composerText()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await review.writeNote("say which flag");
			await expect(review.threadBody(4)).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await expect(review.threadBody(4)).toHaveText("say which flag");
			// The column owns the thread, and the document keeps no copy of it: the card is drawn
			// beside its block, not in the flow under it.
			await expect(review.threadCards(4)).toHaveCount(1);
			await expect(review.planComments()).toHaveCount(0);

			// A repaint keeps it: the frame draws the page's list, so a note cannot be lost to one.
			await review.press("v");
			await expect(review.threadBody(4)).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await expect(review.threadBody(4)).toHaveText("say which flag");
			// The tab's unsent notes are the Save door's mark, not a word in the chip (#1739).
			await expect(review.saveDot()).toBeVisible();
		} finally {
			// Park the tab before the case's review slot is cleared.
			await review.park();
			await local.close();
		}
	});

	test("keeps Enter as a newline and adds the note on Ctrl+Enter, lines and all", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = await reviewed(local.url);
		try {
			await review.clickAdd(4);
			await expect(review.composerText()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await review.fillComposer("first line");
			await review.press("Enter");
			await review.page.keyboard.type("second line");
			expect(await review.composerTextValue(), "Enter is the field's newline").toBe("first line\nsecond line");
			await expect(review.composer(), "Enter did not add the note").toHaveCount(1);
			await review.press("Control+Enter");
			await expect(review.composer()).toHaveCount(0, { timeout: REVIEW_PAINT_MS });
			await expect(review.threadBody(4)).toHaveText("first line\nsecond line");
		} finally {
			await review.park();
			await local.close();
		}
	});

	test("saves an edited note on Ctrl+Enter with its lines kept", async () => {
		const local = await mountReview({ ...REVIEW_PAGE, notes: [reviewNote(4, "before")] });
		const review = await reviewed(local.url);
		try {
			await review.clickEdit(0);
			await review.editTextarea().fill("one\ntwo");
			await review.press("Control+Enter");
			await expect(review.editTextarea()).toHaveCount(0, { timeout: REVIEW_PAINT_MS });
			await expect(review.threadBody(4)).toHaveText("one\ntwo");
		} finally {
			await review.park();
			await local.close();
		}
	});

	test("the card is a layer over the words, not a child of the document", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = await reviewed(local.url);
		try {
			await review.clickAdd(4);
			await expect(review.layerComposer()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			// The document holds no copy of the card: it is the pane's layer, beside the blocks, and
			// the layer is the only box that floats — a click on a word under it still reaches the word.
			await expect(review.planComposer()).toHaveCount(0);
			await expect(review.anchoredLayerComposer()).toHaveCount(1);
			// The layer takes no clicks of its own, so a word under the card is still the reader's.
			await expect(review.layer()).toHaveCount(1);
			await expect(review.layer()).toHaveJSProperty("tagName", "DIV");
		} finally {
			await review.park();
			await local.close();
		}
	});

	test("counts a note written on the page in the column's head", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = await reviewed(local.url);
		try {
			await expect(review.notesCount()).toHaveText("1");
			await review.clickAdd(4);
			await expect(review.composerText()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await review.writeNote("a second note");
			await expect(review.notesCount()).toHaveText("2", { timeout: REVIEW_PAINT_MS });
		} finally {
			await review.park();
			await local.close();
		}
	});

	test("a selection anchors the card to its words, and the block does not move", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = await reviewed(local.url);
		try {
			const picked = await review.selectBlockText(4, 12);
			expect(picked.trim()).not.toBe("");
			const before = await review.blockViewportTop(4);
			await review.clickAdd(4);
			await expect(review.offsetLayerComposer()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			const after = await review.blockViewportTop(4);
			// The quote is the words the reader picked, and the anchor names them by offsets, not by line.
			await expect(review.composerQuoteChip()).toContainText(picked.trim());
			// A floating card reflows nothing: the document under it keeps its geometry.
			expect(Math.abs(after - before)).toBeLessThan(1);
		} finally {
			await review.park();
			await local.close();
		}
	});

	test("the column's own control opens a card at the reading line", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = await reviewed(local.url);
		try {
			await review.clickNoteAdd();
			await expect(review.layerComposer()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			// A note is filed under a section, so the card never lands on the plan's own H1.
			expect(await review.layerComposerLine()).toBeGreaterThan(0);
		} finally {
			await review.park();
			await local.close();
		}
	});

	test("c opens on the selected words, with the quote, whatever the keyboard cursor says", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = await reviewed(local.url);
		try {
			// Nothing has been focused, so `activeIndex` is -1: the selection is the only target.
			const picked = await review.selectBlockText(4, 8);
			await review.press("c");
			await expect(review.layerComposer()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			expect(await review.layerComposerLine()).toBe(4);
			await expect(review.composerQuoteChip()).toContainText(picked);
		} finally {
			await review.park();
			await local.close();
		}
	});

	test("print carries the threads inline and takes the copies away afterwards", async () => {
		const local = await mountReview({ ...REVIEW_PAGE, notes: [reviewNote(4, "name the ceiling")] });
		const review = await reviewed(local.url);
		try {
			await expect(review.noteThread(4)).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await review.dispatchWindowEvent("beforeprint");
			// The column is hidden on paper, so each thread is drawn under its own block for the job.
			await expect(review.printedComments()).toHaveCount(1);
			await review.dispatchWindowEvent("afterprint");
			await expect(review.printedThreads()).toHaveCount(0);
		} finally {
			await review.park();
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
		const review = await reviewed(local.url);
		try {
			await expect(review.commentIntent(), "the stored reach is named").toHaveText("REFINE \u00b7 this plan");
			await review.clickEdit(0);
			await expect(review.editIntents()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			expect(await review.editIntentValues(), "the editor offers the page's two kinds, not the record's three").toEqual(
				["note", "ask"],
			);
			// Cancel puts the note back exactly as it was, scope and all: an edit the reader abandoned is
			// not a save, and the stored kind is not the composer's to lose.
			await review.clickCancelEdit(0);
			await expect(review.commentIntent()).toHaveText("REFINE \u00b7 this plan", {
				timeout: REVIEW_PAINT_MS,
			});
		} finally {
			await review.park();
			await local.close();
		}
	});
});

describe("the row that says what a note is", () => {
	/** The composer's row, opened on the first block of the fixture plan. */
	async function openRow(review: ReviewPage): Promise<void> {
		await review.clickAdd(1);
		await expect(review.intents()).toBeAttached({ timeout: REVIEW_PAINT_MS });
	}

	test("pressing the other kind repaints the gloss, the button and the hint", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = await reviewed(local.url);
		try {
			await openRow(review);
			// A question says what it wants back.
			await review.clickIntent("ask");
			await expect(review.composerGloss()).toHaveText("a question, answered in words, not a rewrite.");
			await expect(review.composerPrimary()).toHaveText("Add question");
			expect(await review.checkedIntentValues()).toEqual(["ask"]);
			// And back to an argument, which is where the composer opened.
			await review.clickIntent("note");
			await expect(review.composerPrimary()).toHaveText("Add note");
		} finally {
			await review.park();
			await local.close();
		}
	});

	test("is one radio group: the chosen answer holds the tab stop and the arrows move it", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const review = await reviewed(local.url);
		try {
			await openRow(review);
			await expect(review.intents()).toHaveCount(1);
			// One answer is reachable by Tab, the other only by the arrows, as a radio group is.
			expect(await review.tabStopIntentValues()).toEqual(["note"]);
			await review.focusIntent("note");
			await review.press("ArrowRight");
			expect(await review.focusedIntent()).toBe("ask");
			await expect(review.composerPrimary()).toHaveText("Add question");
		} finally {
			await review.park();
			await local.close();
		}
	});
});
