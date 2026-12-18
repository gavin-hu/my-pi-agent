/**
 * The review page's filter, wrap and send chrome, in a browser.
 *
 * Carries the retired browser suite `chrome.test.ts`: what the rail's controls do, the wrap toggle,
 * the send dialog's focus exits, and the mark's progress. Static rail, selection-bar and toast
 * geometry is owned by the review-diff visual cells.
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

describe("the review page's chrome", () => {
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

	test("a filter that matches nothing leaves the diff readable and offers a clear", async () => {
		await withPage(async (review) => {
			await review.fillFilter("zzz");
			await expect(review.railEmpty()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			await expect(review.railEmptyText()).toHaveText('No files match "zzz"');
			await expect(review.count()).toHaveText("0 of 1 files");
			await expect(review.files().first()).toBeVisible();
			await expect(review.filterNote()).toBeVisible();
			await expect(review.filterNoteText()).toContainText('Showing 0 of 1 files · filter "zzz"');

			await review.clickRailClear();
			await expect(review.filterInput()).toHaveValue("");
			await expect(review.railEmpty()).toBeHidden();
			await expect(review.railRow(0)).toBeVisible();
			await expect(review.filterNote()).toBeHidden();
		});
	});

	test("a focused page's Commented view says why the rail is empty, not that a filter matched nothing", async () => {
		await withPage(
			async (review, fixture) => {
				await review.open(fixture.at({ file: "a.ts" }));
				await expect(review.filterInput()).toBeAttached({ timeout: REVIEW_PAINT_MS });
				await expect(review.count()).toHaveText("1 of 2 files");

				await review.setFilterMode("commented");
				await expect(review.count()).toHaveText("0 of 2 files");
				await expect(review.railEmptyText()).toHaveText("No comments in this file — clear Commented to see it");
				await review.setFilterMode("all");
				await expect(review.railRow(0)).toBeVisible();
			},
			{ second: true },
			[{ rel: "b.ts", line: 1, side: "new", body: "on the other file" }],
		);
	});

	test("an unmark names the state it leaves, which for a file with no comment is not commented", async () => {
		await withPage(async (review) => {
			await review.clickReviewed("a.ts");
			await expect(review.toast()).toContainText("Marked reviewed", { timeout: REVIEW_PAINT_MS });
			await expect(review.toast()).toHaveText("Marked reviewed — a.ts");

			await review.clickReviewed("a.ts");
			await expect(review.toast()).toContainText("no comment", { timeout: REVIEW_PAINT_MS });
			await expect(review.toast()).toHaveText("no comment — a.ts");
		});
	});

	test("the Commented view says what it hides, before and after the first comment", async () => {
		await withPage(async (review) => {
			await review.setFilterMode("commented");
			await expect(review.filterMode("commented")).toHaveAttribute("aria-pressed", "true");
			await expect(review.filterMode("all")).toHaveAttribute("aria-pressed", "false");
			await expect(review.count()).toHaveText("0 of 1 files");
			await expect(review.railEmptyText()).toHaveText("No comments on this review yet");
			await expect(review.files().first()).toBeVisible();

			await review.clickRailClear();
			await expect(review.filterMode("all")).toHaveAttribute("aria-pressed", "true");

			await review.startComment("one note");
			await review.clickComposerSave();
			await expect(review.threads()).toBeAttached({ timeout: REVIEW_PAINT_MS });

			await review.setFilterMode("commented");
			await expect(review.count()).toHaveText("1 of 1 files");
			await expect(review.filterNoteText()).toContainText("Showing 1 of 1 files · only commented");
			await expect(review.files().first()).toBeVisible();
		});
	});

	test("the wrap button speaks for the row, above and below the fold", async () => {
		await withPage(async (review) => {
			expect(await review.firstDiffRowWhiteSpace()).toBe("pre");
			await expect(review.wrapButton()).toHaveAttribute("aria-pressed", "false");
			await review.clickWrap();
			expect(await review.firstDiffRowWhiteSpace()).toBe("pre-wrap");
			await expect(review.wrapButton()).toHaveAttribute("aria-pressed", "true");

			await review.setViewportSize(760, 900);
			await review.reload();
			await expect(review.wrapButton()).toHaveAttribute("aria-pressed", "true", {
				timeout: REVIEW_PAINT_MS,
			});
			expect(await review.firstDiffRowWhiteSpace()).toBe("pre-wrap");
			await review.clickWrap();
			expect(await review.firstDiffRowWhiteSpace()).toBe("pre");
			await expect(review.wrapButton()).toHaveAttribute("aria-pressed", "false");
		});
	});

	test("the send dialog hands focus back on every exit", async () => {
		await withPage(async (review) => {
			await review.startComment("one note");
			await review.clickComposerSave();
			await expect(review.threads()).toBeAttached({ timeout: REVIEW_PAINT_MS });

			await review.clickSend();
			await expect(review.sendDialog()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			expect(await review.activeElementId()).toBe("rv-send-confirm");
			await review.press("Escape");
			await expect(review.sendDialog()).toBeHidden({ timeout: REVIEW_PAINT_MS });
			expect(await review.activeElementId(), "Escape returns to the Send button").toBe("rv-send");
			await expect(review.selectionBar()).toHaveAttribute("data-open", "true");

			await review.clickSend();
			await review.clickSendClose();
			expect(await review.activeElementId()).toBe("rv-send");

			await review.clickSend();
			await review.clickSendCancel();
			expect(await review.activeElementId()).toBe("rv-send");

			await review.clickSend();
			await review.clickSendConfirm();
			await expect(review.toast()).toContainText("sent", { timeout: REVIEW_PAINT_MS });
			expect(await review.activeElementId(), "the diff takes focus once Send is disabled").toBe("rv-main");
		});
	});

	test("marking a file reviewed keeps the row's text and moves the state into its title", async () => {
		await withPage(
			async (review) => {
				const before = await review.railRowText(0);
				await review.checkReviewed("a.ts");
				await expect(review.railRowsInState("reviewed")).toHaveCount(1, { timeout: REVIEW_PAINT_MS });
				expect(await review.railRowText(0)).toBe(before);
				await expect(review.railRow(0)).toHaveAttribute("title", /marked reviewed/);
			},
			{ second: true },
		);
	});

	test("a mark moves the rail's progress and leaves the footer alone", async () => {
		await withPage(
			async (review) => {
				const facts = await review.factsText();
				await expect(review.progress()).toContainText("0 of ");
				await review.press("j");
				await review.press("m");
				await expect(review.railRowsInState("reviewed")).toBeAttached({ timeout: REVIEW_PAINT_MS });
				await expect(review.progress()).toContainText("1 of ");
				expect(await review.factsText()).toBe(facts);
			},
			{ start: 17 },
		);
	});

	test("a focused page's count and progress name the whole scope", async () => {
		await withPage(
			async (review, fixture) => {
				await review.open(fixture.at({ file: "a.ts" }));
				await expect(review.filterInput()).toBeAttached({ timeout: REVIEW_PAINT_MS });
				await review.fillFilter("zzz");
				await expect(review.count()).toHaveText("0 of 2 files");
				await review.fillFilter("");
				await expect(review.count()).toHaveText("1 of 2 files");
				await review.clickNumberedGutter("add", 0, { rel: "a.ts" });
				await review.press("m");
				await expect(review.railRowsInState("reviewed")).toBeAttached({ timeout: REVIEW_PAINT_MS });
				await expect(review.progress()).toHaveText("1 of 2 reviewed");
			},
			{ second: true },
		);
	});
});
