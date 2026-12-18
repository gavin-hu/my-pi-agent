/**
 * The review page's comments, in a browser: their threads and the writes that make them.
 *
 * Carries the retired browser suites `threads.test.ts` and `writes.test.ts`. The comment face prose
 * and code markup contract lives in the review view's Bun suite.
 */

import { describe, expect, test } from "../../../fixtures/test.ts";
import { MAX_COMMENTS } from "@gavin-hu/pi-bytefly-code/extensions/codebase/comment/store.ts";
import {
	REVIEW_PAINT_MS,
	type ReviewPageFixture,
	type SeedComment,
	type SnapshotOptions,
	withReviewPage,
} from "../../../fixtures/code-review.ts";
import { CodeReviewPage } from "../../../pages/code-review.page.ts";

describe("the review page's threads", () => {
	const withPage = (
		run: (review: CodeReviewPage, fixture: ReviewPageFixture) => Promise<void>,
		options: SnapshotOptions = {},
		seed: readonly SeedComment[] = [],
	): Promise<void> =>
		withReviewPage(
			async (page, fixture) => {
				await run(new CodeReviewPage(page), fixture);
			},
			options,
			seed,
		);

	test("comments on one line read oldest first, and a reply sits under its comment", async () => {
		await withPage(async (review) => {
			await review.startComment("older");
			await review.clickComposerSave();
			await expect(review.threads()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await review.startComment("newer");
			await review.clickComposerSave();
			await expect(review.threads()).toHaveCount(2, { timeout: REVIEW_PAINT_MS });
			await expect(review.threadBodies()).toHaveText(["older", "newer"]);

			await review.clickReplyInThreadWithText("older");
			await review.fillComposerText("answering older");
			await review.clickComposerSave();
			await expect(review.threads()).toHaveCount(3, { timeout: REVIEW_PAINT_MS });
			await expect(review.threadBodies()).toHaveText(["older", "answering older", "newer"]);
			await expect(review.replyThreadBodies()).toHaveText("answering older");
			await expect(review.replyThreadButtons()).toHaveCount(1);
			await expect(review.replyThreadButtons()).toHaveText("delete");
		});
	});

	test("reply adopts the composer already open on the line", async () => {
		await withPage(async (review) => {
			await review.startComment("older");
			await review.clickComposerSave();
			await expect(review.threads()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await review.startComment("typed as a comment");
			await expect(review.composerHead()).toContainText("comment on a.ts:3");

			await review.clickReplyInThread(0);
			await expect(review.composerHead()).toHaveText(/^reply on/, { timeout: REVIEW_PAINT_MS });
			await expect(review.composerHead()).toContainText("reply on a.ts:3");
			await review.clickComposerSave();
			await expect(review.replyThreads()).toHaveCount(1, { timeout: REVIEW_PAINT_MS });
			await expect(review.replyThreadBodies()).toHaveText("typed as a comment");
		});
	});

	test("a reply whose parent is deleted reads as a comment, on the write and after a reload", async () => {
		await withPage(async (review) => {
			await review.startComment("older");
			await review.clickComposerSave();
			await expect(review.threads()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await review.clickReplyInThread(0);
			await review.fillComposerText("answering older");
			await review.clickComposerSave();
			await expect(review.threads()).toHaveCount(2, { timeout: REVIEW_PAINT_MS });
			await expect(review.replyThreads()).toHaveCount(1);

			await review.clickDeleteInThread(0);
			await expect(review.threads()).toHaveCount(1, { timeout: REVIEW_PAINT_MS });
			await expect(review.threadBodies()).toHaveText("answering older");
			await expect(review.replyThreads()).toHaveCount(0);

			await review.reload();
			await expect(review.threads()).toHaveCount(1);
			await expect(review.replyThreads()).toHaveCount(0);
		});
	});

	test("reply and delete name the comment they act on, not only what they do", async () => {
		await withPage(async (review) => {
			await review.startComment("older");
			await review.clickComposerSave();
			await expect(review.threads()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await review.startComment("newer");
			await review.clickComposerSave();
			await expect(review.threads()).toHaveCount(2, { timeout: REVIEW_PAINT_MS });
			expect(await review.threadActionLabels()).toEqual([
				'Reply to the comment on a.ts:3 — "older"',
				'Delete the comment on a.ts:3 — "older"',
				'Reply to the comment on a.ts:3 — "newer"',
				'Delete the comment on a.ts:3 — "newer"',
			]);
		});
	});

	test("an orphaned comment on a deleted line is listed with the ref the terminal prints", async () => {
		await withPage(
			async (review) => {
				await expect(review.orphans()).toBeVisible();
				await expect(review.orphanRef()).toHaveText("a.ts:3 (old)");
			},
			{ start: 17 },
			[{ rel: "a.ts", line: 3, side: "old", body: "written on a deleted line" }],
		);
	});

	test("a press on one line takes the span away from the composer already open", async () => {
		await withPage(async (review) => {
			await review.clickLineNumber("ctx", 0, 1);
			await review.press("Shift+ArrowDown");
			await review.press("Enter");
			await expect(review.composers()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			await expect(review.composers()).toHaveAttribute("data-end-line", "2");
			await expect(review.composerHead()).toContainText("a.ts:1-2");
			await review.clickLineNumber("ctx", 0, 1);
			await review.press("c");
			await expect(review.composers()).not.toHaveAttribute("data-end-line", /.*/, {
				timeout: REVIEW_PAINT_MS,
			});
			await expect(review.composers()).toHaveCount(1);
			await expect(review.composerHead()).toContainText("a.ts:1");
			await expect(review.composerHead()).not.toContainText("-2");
			await expect(review.composers()).not.toHaveAttribute("data-quote", /.*/);
		});
	});
});

describe("the review page's writes", () => {
	const withPage = (
		run: (review: CodeReviewPage, fixture: ReviewPageFixture) => Promise<void>,
		options: SnapshotOptions = {},
		seed: readonly SeedComment[] = [],
	): Promise<void> =>
		withReviewPage(
			async (page, fixture) => {
				await run(new CodeReviewPage(page), fixture);
			},
			options,
			seed,
		);

	test("a write against a moved diff reveals the reload chip and keeps the text", async () => {
		await withPage(async (review, fixture) => {
			await review.startComment("stale note");
			fixture.move();
			await review.clickComposerSave();

			await expect(review.reloadHint()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			await expect(review.toast()).toContainText("reload");
			await expect(review.composerText()).toHaveValue("stale note");
		});
	});

	test("Send carries the comment still being typed, and the dialog names it", async () => {
		await withPage(async (review) => {
			await review.startComment("saved one");
			await review.clickComposerSave();
			await expect(review.threads()).toBeAttached({ timeout: REVIEW_PAINT_MS });

			await review.clickNumberedGutter("any", 1);
			await review.clickSelectionComment();
			await review.fillComposerText("still typing this");
			await expect(review.sendButton()).toHaveText("Send feedback 2");

			await review.clickSend();
			await expect(review.sendDialog()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			await expect(review.sendOptionTexts()).toHaveText(["saved one", "still typing this"]);

			await review.clickSendConfirm();
			await expect(review.toast()).toContainText("sent", { timeout: REVIEW_PAINT_MS });
			await expect(review.composers()).toHaveCount(0);
			await review.reload();
			await expect(review.composers()).toHaveCount(0);
			await expect(review.sendButton()).toHaveText("Send feedback 0");
		});
	});

	test("a flush that stops halfway keeps the dialog shut and the rest in place", async () => {
		const seed = Array.from({ length: MAX_COMMENTS - 1 }, (_unused, index) => ({
			rel: "a.ts",
			line: 17,
			body: `seed ${index}`,
		}));
		await withPage(
			async (review) => {
				await review.clickNumberedGutter("any", 1);
				await review.clickSelectionComment();
				await review.fillComposerText("the two hundredth");
				await review.clickNumberedGutter("add");
				await review.clickSelectionComment();
				await review.fillComposerFor("a.ts:19", "over the cap");
				await expect(review.sendButton()).toHaveText(`Send feedback ${MAX_COMMENTS + 1}`);

				await review.clickSend();
				await expect(review.toast()).toContainText("at most 200 comments", {
					timeout: REVIEW_PAINT_MS,
				});
				await expect(review.sendDialog()).toBeHidden();
				await expect(review.composers()).toHaveCount(1);
				await expect(review.composerText()).toHaveValue("over the cap");
				await expect(review.sendButton()).toHaveText(`Send feedback ${MAX_COMMENTS + 1}`);
			},
			{ start: 17 },
			seed,
		);
	});

	test("a span is what the selection names, and the thread quotes its rows", async () => {
		await withPage(
			async (review) => {
				await review.clickNumberedGutter("any", 1);
				await review.clickNumberedGutter("add", 0, { modifiers: ["Shift"] });
				await expect(review.selectionRef()).toHaveText("a.ts:17-19");

				await review.press("c");
				await expect(review.composerHead()).toContainText("comment on a.ts:17-19");
				await review.fillComposerText("these three");
				await review.clickComposerSave();
				await expect(review.threads()).toBeAttached({ timeout: REVIEW_PAINT_MS });

				await expect(review.threadQuote()).toHaveText("const one = 1;\nconst two = 2;\nconst three = 3;");
				await review.clickSend();
				await expect(review.sendDialog()).toBeVisible({ timeout: REVIEW_PAINT_MS });
				await expect(review.sendOptionRef()).toHaveText("a.ts:17-19");

				await review.reload();
				await expect(review.threadQuote()).toContainText("const two = 2;");
			},
			{ start: 17 },
		);
	});

	test("a selection across the two sides opens no composer, and says why", async () => {
		await withPage(
			async (review) => {
				await review.clickNumberedGutter("del");
				await review.clickNumberedGutter("add", 0, { modifiers: ["Shift"] });
				await review.press("c");
				await expect(review.toast()).toContainText("A range stays on one side of the diff", {
					timeout: REVIEW_PAINT_MS,
				});
				await expect(review.composers()).toHaveCount(0);
			},
			{ start: 17, paired: true },
		);
	});

	test("a shift-click writes the place, so a reload lands on the line it clicked", async () => {
		await withPage(
			async (review) => {
				await review.press("j");
				await review.clickNumberedGutter("add", 0, { rel: "a.ts", modifiers: ["Shift"] });
				await review.reload();
				await expect(review.selectionRef()).toHaveText("a.ts:19");
			},
			{ start: 17 },
		);
	});

	test("a shift-click in another file starts a new selection, not a span across files", async () => {
		await withPage(
			async (review) => {
				await review.clickNumberedGutter("add", 0, { rel: "a.ts" });
				await review.clickNumberedGutter("add", 0, { rel: "b.ts", modifiers: ["Shift"] });
				await expect(review.selectionRef()).toHaveText("b.ts:42");
				await expect(review.pickedRows()).toHaveCount(1);
			},
			{ start: 17, second: true },
		);
	});

	test("the footer names the comparison, and a second write lands", async () => {
		await withPage(
			async (review) => {
				await review.startComment("one");
				await review.clickComposerSave();
				await expect(review.threads()).toBeAttached({ timeout: REVIEW_PAINT_MS });
				const facts = await review.factsText();
				expect(facts).toContain("main...HEAD");
				expect(facts).not.toContain("draft");
				await expect(review.sendButton()).toHaveText("Send feedback 1");

				await review.startComment("two");
				await review.clickComposerSave();
				await expect(review.threads()).toHaveCount(2, { timeout: REVIEW_PAINT_MS });
				await expect(review.threads()).toHaveCount(2);
				await expect(review.sendButton()).toHaveText("Send feedback 2");
			},
			{ start: 17 },
		);
	});

	test("a comment the diff no longer draws is listed, and deleting it empties the review", async () => {
		await withPage(
			async (review) => {
				await expect(review.orphans()).toBeVisible();
				await expect(review.orphanRef()).toHaveText("a.ts:3");
				await expect(review.threads()).toHaveCount(0);
				await expect(review.sendButton()).toHaveText("Send feedback 1");

				await review.clickOrphanAction();
				await expect(review.orphans()).toBeHidden({ timeout: REVIEW_PAINT_MS });
				await expect(review.sendButton()).toHaveText("Send feedback 0");
				await expect(review.orphanItems()).toHaveCount(0);
			},
			{ start: 17 },
			[{ rel: "a.ts", line: 3, body: "a line this hunk stopped drawing" }],
		);
	});

	test("a refused mark puts the reviewed box back where the server has it", async () => {
		await withPage(async (review, fixture) => {
			fixture.closePage();
			await review.clickReviewed("a.ts");
			await expect(review.toast()).toContainText("no review page open", {
				timeout: REVIEW_PAINT_MS,
			});
			await expect(review.reviewedBox("a.ts")).not.toBeChecked();
		});
	});
});
