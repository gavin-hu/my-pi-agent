/**
 * The review page's drafts, in a browser: what an unsent comment is, where it comes back, and what
 * happens when the diff will not hold it.
 *
 * Carries the retired browser suite `drafts.test.ts`.
 */

import { describe, expect, test } from "../../../fixtures/test.ts";
import {
	REVIEW_PAINT_MS,
	type ReviewPageFixture,
	type SeedComment,
	type SnapshotOptions,
	withReviewPage,
} from "../../../fixtures/code-review.ts";
import { CodeReviewPage } from "../../../pages/code-review.page.ts";

describe("the review page's drafts", () => {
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

	test("an unsent draft survives the diff moving, and saves on a current line", async () => {
		await withPage(async (review, fixture) => {
			await review.startComment("keep this note");
			fixture.move();
			await review.reload();

			await expect(review.composerText()).toHaveValue("keep this note");
			await expect(review.composerNote()).toContainText("typed on the earlier diff");

			await review.clickComposerSave();
			await expect(review.threads()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await expect(review.threadBodies()).toHaveText("keep this note");
		});
	});

	test("a draft relanded on a moved diff is gone once it is saved, and stays gone", async () => {
		await withPage(async (review, fixture) => {
			await review.startComment("keep this note");
			fixture.reshape({ start: 40 });
			await review.reload();
			await expect(review.composerText()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await expect(review.composerText()).toHaveValue("keep this note");

			await review.clickComposerSave();
			await expect(review.threads()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await review.reload();

			await expect(review.composers()).toHaveCount(0);
			await expect(review.threadBodies()).toHaveCount(1);
		});
	});

	test("an anchor-keyed record from before identities comes back as one id-keyed record", async () => {
		await withPage(async (review) => {
			await review.startComment("kept from before");
			const legacy = await review.storedDrafts();
			const [minted] = Object.keys(legacy);
			const record = legacy[minted];
			const anchor = JSON.stringify([record.path, record.line, record.side]);
			delete record.id;
			await review.seedDrafts({ [anchor]: record, "not-a-record": "junk" });
			await review.reload();

			await expect(review.composerText()).toHaveValue("kept from before");
			const kept = await review.storedDrafts();
			const keys = Object.keys(kept);
			expect(keys).toHaveLength(1);
			expect(kept[keys[0]].id).toBe(keys[0]);
			await expect(review.composers()).toHaveAttribute("data-draft-id", keys[0]);
		});
	});

	test("a relocated draft landing on a line already being typed on leaves one record, not two", async () => {
		await withPage(async (review) => {
			await review.startComment("first note");
			const seeded = await review.storedDrafts();
			const [firstId] = Object.keys(seeded);
			const real = seeded[firstId];
			const at = await review.firstNumberedLine(real.path as string);
			expect(at).not.toBeNull();
			if (at === null) return;
			const drawn = {
				id: "d-drawn",
				rev: real.rev,
				path: real.path,
				line: at.line,
				side: at.side,
				text: "first note",
			};
			const incoming = {
				id: "d-incoming",
				rev: real.rev,
				path: real.path,
				line: 999,
				side: at.side,
				text: "second note",
			};
			await review.seedDrafts({ [drawn.id]: drawn, [incoming.id]: incoming });
			await review.reload();

			await expect(review.composers()).toHaveCount(1);
			await expect(review.composers()).toHaveAttribute("data-draft-id", drawn.id);
			expect(Object.keys(await review.storedDrafts())).toEqual([drawn.id]);

			await review.clickComposerSave();
			await expect(review.threads()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await review.reload();

			await expect(review.composers()).toHaveCount(0);
			await expect(review.threadBodies()).toHaveCount(1);
		});
	});

	test("two composers hold their own text, and one save leaves the other", async () => {
		await withPage(
			async (review) => {
				await review.startComment("note on the added line");
				await review.clickNumberedGutter("any", 1);
				await review.clickSelectionComment();
				await expect(review.composers()).toHaveCount(2, { timeout: REVIEW_PAINT_MS });
				await expect(review.composers()).toHaveCount(2);
				await review.fillComposerFor("a.ts:17", "note on the context line");

				await review.reload();
				await expect(review.composers()).toHaveCount(2, { timeout: REVIEW_PAINT_MS });
				const restored = await review.composerValues();
				expect(restored.sort()).toEqual(["note on the added line", "note on the context line"]);
				const toast = await review.toastText();
				expect(toast).toContain("a.ts:17");
				expect(toast).toContain("a.ts:19");

				await review.clickComposerSaveFor("a.ts:19");
				await expect(review.threads()).toHaveCount(1, { timeout: REVIEW_PAINT_MS });
				await expect(review.composers()).toHaveCount(1, { timeout: REVIEW_PAINT_MS });
				await expect(review.composerText()).toHaveValue("note on the context line");
			},
			{ start: 17 },
		);
	});

	test("a save returns focus to the cursor row", async () => {
		await withPage(
			async (review) => {
				await review.press("j");
				await review.press("Enter");
				await review.fillComposerText("note at 17");
				await review.clickComposerSave();
				await expect(review.threads()).toBeAttached({ timeout: REVIEW_PAINT_MS });
				await expect(review.selectionRef()).toHaveText("a.ts:17");
				expect(await review.activeElementClassName()).toContain("bf-diff-line");
			},
			{ start: 17 },
		);
	});

	test("a reply's composer comes back as a reply, and saves with the parent", async () => {
		await withPage(async (review) => {
			await review.startComment("older");
			await review.clickComposerSave();
			await expect(review.threads()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await review.clickReplyInThread(0);
			await expect(review.composerHead()).toContainText("reply on a.ts:3");
			await review.fillComposerText("answering older");

			await review.reload();
			await expect(review.composers()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			await expect(review.composerHead()).toContainText("reply on a.ts:3");
			await review.clickComposerSave();
			await expect(review.replyThreads()).toHaveCount(1, { timeout: REVIEW_PAINT_MS });
			await expect(review.replyThreadBodies()).toHaveText("answering older");
		});
	});

	test("a draft whose line moved comes back on a drawn line and says where it was typed", async () => {
		await withPage(
			async (review, fixture) => {
				await review.startComment("note typed on 19");
				fixture.reshape({ start: 40 });
				await review.reload();

				await expect(review.composers()).toBeAttached({ timeout: REVIEW_PAINT_MS });
				await expect(review.composerHead()).toContainText("a.ts:40");
				await expect(review.composerNote()).toContainText("was a.ts:19 — the diff moved");
				await expect(review.composerText()).toHaveValue("note typed on 19");

				await review.clickComposerSave();
				await expect(review.threads()).toBeAttached({ timeout: REVIEW_PAINT_MS });
				await expect(review.threadBodies()).toHaveText("note typed on 19");
				await expect(review.composers()).toHaveCount(0);
			},
			{ start: 17 },
		);
	});

	test("a draft for a file the page does not draw is listed, and only a discard clears it", async () => {
		await withPage(
			async (review, fixture) => {
				await review.clickNumberedGutter("add", 0, { rel: "b.ts" });
				await review.clickSelectionComment();
				await review.fillComposerText("note typed on b.ts");
				fixture.reshape({ start: 40 });
				await review.reload();

				await expect(review.orphans()).toBeVisible({ timeout: REVIEW_PAINT_MS });
				await expect(review.composers()).toHaveCount(0);
				await expect(review.orphanRef()).toHaveText("b.ts:42 · unsent");
				await expect(review.orphanBody()).toHaveText("note typed on b.ts");
				await expect(review.orphanButton()).toHaveText("discard");

				await review.clickOrphanAction();
				await expect(review.orphans()).toBeHidden({ timeout: REVIEW_PAINT_MS });
				await review.reload();
				await expect(review.composers()).toHaveCount(0);
				await expect(review.orphans()).toBeHidden();
			},
			{ start: 17, second: true },
		);
	});
});
