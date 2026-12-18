/**
 * The review page's live frames, in a browser: a frame held under an open composer, a stale page
 * refusing a press, and a send dialog re-reading its list.
 *
 * Carries the retired browser suite `live.test.ts`.
 */

import { describe, expect, test } from "../../../fixtures/test.ts";
import type { Page } from "@playwright/test";
import { pushFrame, REVIEW_PAINT_MS, type ReviewPageFixture, withReviewPage } from "../../../fixtures/code-review.ts";
import { CodeReviewPage } from "../../../pages/code-review.page.ts";

const FROM_ANOTHER_TAB = {
	review: {
		id: "",
		comments: [{ id: "c1", rel: "a.ts", line: 1, side: "new", body: "from another tab", state: "draft", at: 1 }],
		reviewed: [],
	},
};

const TWO_DRAFTS = {
	review: {
		id: "",
		comments: [
			{ id: "c1", rel: "a.ts", line: 1, side: "new", body: "one", state: "draft", at: 1 },
			{ id: "c2", rel: "a.ts", line: 1, side: "new", body: "two", state: "draft", at: 2 },
		],
		reviewed: [],
	},
};

const NO_DRAFTS = { review: { id: "", comments: [], reviewed: [] } };

describe("the review page's live frames", () => {
	const withLivePage = async (
		run: (review: CodeReviewPage, fixture: ReviewPageFixture, page: Page) => Promise<void>,
	): Promise<void> => {
		await withReviewPage(
			async (page, fixture) => {
				await run(new CodeReviewPage(page), fixture, page);
			},
			{},
			[],
			true,
		);
	};

	test("a frame that lands under an open composer is held, and closing the box draws it", async () => {
		await withLivePage(async (review, _fixture, page) => {
			await expect(review.liveBadge()).toBeAttached({
				timeout: REVIEW_PAINT_MS,
			});

			await review.startComment("hold this");
			await expect(review.composerText()).toHaveValue("hold this");
			await expect(review.threads()).toHaveCount(0);

			await pushFrame(page, FROM_ANOTHER_TAB);
			await expect(review.composerText()).toHaveValue("hold this");
			await expect(review.threads()).toHaveCount(0);
			await expect(review.composers()).toHaveCount(1);

			await review.clickComposerCancel();
			await expect(review.threads()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await expect(review.threadBodies()).toHaveText("from another tab");
			await expect(review.sendButton()).toHaveText("Send feedback 1");
			await expect(review.composers()).toHaveCount(0);
		});
	});

	test("a press on a page the tree moved under opens no composer, and the chip is the way out", async () => {
		await withLivePage(async (review, fixture) => {
			fixture.move();
			await review.openComposerOnAddedLine();
			await expect(review.reloadHint()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			await expect(review.composers()).toHaveCount(0);
			await expect(review.toast()).toContainText("the diff moved");
		});
	});

	test("a press on a page that still draws the line opens the box", async () => {
		await withLivePage(async (review) => {
			await review.openComposerOnAddedLine();
			await expect(review.composerText()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await expect(review.reloadHint()).toBeHidden();
		});
	});

	test("a check that cannot run still opens the box, and the write stays the guarantee", async () => {
		await withLivePage(async (review, fixture) => {
			fixture.closePage();
			await review.openComposerOnAddedLine();
			await expect(review.composerText()).toBeAttached({ timeout: REVIEW_PAINT_MS });
		});
	});

	test("a frame under the open send dialog re-reads its list", async () => {
		await withLivePage(async (review, _fixture, page) => {
			await review.startComment("one note");
			await review.clickComposerSave();
			await expect(review.threads()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await review.clickSend();
			await expect(review.sendDialog()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			await expect(review.sendOptions()).toHaveCount(1);

			await pushFrame(page, TWO_DRAFTS);
			await expect(review.sendOptions()).toHaveCount(2, { timeout: REVIEW_PAINT_MS });
			await expect(review.sendTitle()).toContainText("2 comments");
			await expect(review.sendDialog()).toBeVisible();

			await pushFrame(page, NO_DRAFTS);
			await expect(review.sendTitle()).toHaveText("Nothing left to send", {
				timeout: REVIEW_PAINT_MS,
			});
			await expect(review.sendDialog()).toBeVisible();
			await expect(review.sendConfirm()).toBeDisabled();
		});
	});
});
