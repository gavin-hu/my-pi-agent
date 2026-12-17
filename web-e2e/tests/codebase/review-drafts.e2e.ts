/**
 * The review page's drafts, in a browser: what an unsent comment is, where it comes back, and what
 * happens when the diff will not hold it.
 *
 * Carries the retired browser suite `drafts.test.ts`.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Browser as TestBrowser, Page } from "@playwright/test";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";
import {
	launchReviewBrowser,
	reloadReview,
	REVIEW_CHROME,
	REVIEW_PAINT_MS,
	type ReviewDom,
	type ReviewPageFixture,
	type SeedComment,
	type SnapshotOptions,
	seedDrafts,
	startComment,
	storedDrafts,
	withReviewPage,
} from "../../fixtures/code-review.ts";

let browser: TestBrowser;

beforeAll(async () => {
	if (REVIEW_CHROME !== undefined) browser = await launchReviewBrowser();
}, HOOK_TIMEOUT_MS);

afterAll(async () => {
	await browser?.close();
}, HOOK_TIMEOUT_MS);

describe.skipIf(REVIEW_CHROME === undefined)("the review page's drafts", () => {
	const withPage = (
		run: (page: Page, fixture: ReviewPageFixture) => Promise<void>,
		options: SnapshotOptions = {},
		seed: readonly SeedComment[] = [],
	): Promise<void> => withReviewPage(browser, run, options, seed);

	test("an unsent draft survives the diff moving, and saves on a current line", async () => {
		await withPage(async (page, fixture) => {
			await startComment(page, "keep this note");
			fixture.move();
			await reloadReview(page);

			const area = page.locator(".bf-textarea");
			expect(await area.inputValue()).toBe("keep this note");
			expect(await page.locator(".bf-composer__note").textContent()).toContain("typed on the earlier diff");

			await page.locator(".bf-composer__row .bf-btn--primary").click();
			await page.waitForSelector(".rv-thread", { timeout: REVIEW_PAINT_MS });
			expect(await page.locator(".rv-thread .bf-comment__body").textContent()).toBe("keep this note");
		});
	});

	test("a draft relanded on a moved diff is gone once it is saved, and stays gone", async () => {
		await withPage(async (page, fixture) => {
			await startComment(page, "keep this note");
			fixture.reshape({ start: 40 });
			await reloadReview(page);
			await page.waitForSelector(".bf-textarea", { timeout: REVIEW_PAINT_MS });
			expect(await page.locator(".bf-textarea").inputValue()).toBe("keep this note");

			await page.locator(".bf-composer__row .bf-btn--primary").click();
			await page.waitForSelector(".rv-thread", { timeout: REVIEW_PAINT_MS });
			await reloadReview(page);

			expect(await page.locator(".rv-compose").count()).toBe(0);
			expect(await page.locator(".rv-thread .bf-comment__body").count()).toBe(1);
		});
	});

	test("an anchor-keyed record from before identities comes back as one id-keyed record", async () => {
		await withPage(async (page) => {
			await startComment(page, "kept from before");
			const legacy = await storedDrafts(page);
			const [minted] = Object.keys(legacy);
			const record = legacy[minted];
			const anchor = JSON.stringify([record.path, record.line, record.side]);
			delete record.id;
			await seedDrafts(page, { [anchor]: record, "not-a-record": "junk" });
			await reloadReview(page);

			expect(await page.locator(".bf-textarea").inputValue()).toBe("kept from before");
			const kept = await storedDrafts(page);
			const keys = Object.keys(kept);
			expect(keys).toHaveLength(1);
			expect(kept[keys[0]].id).toBe(keys[0]);
			expect(await page.locator(".rv-compose").getAttribute("data-draft-id")).toBe(keys[0]);
		});
	});

	test("a relocated draft landing on a line already being typed on leaves one record, not two", async () => {
		await withPage(async (page) => {
			await startComment(page, "first note");
			const seeded = await storedDrafts(page);
			const [firstId] = Object.keys(seeded);
			const real = seeded[firstId];
			const rows = page.locator(`.bf-diff[data-path="${real.path}"] .bf-diff-line`);
			let at: { side: string; line: number } | null = null;
			for (let index = 0; index < (await rows.count()) && at === null; index += 1) {
				const numbers = await rows.nth(index).locator(".browse-diff-no").allTextContents();
				const next = numbers[1] === undefined ? Number.NaN : Number(numbers[1].trim());
				const old = numbers[0] === undefined ? Number.NaN : Number(numbers[0].trim());
				if (next) at = { side: "new", line: next };
				else if (old) at = { side: "old", line: old };
			}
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
			await seedDrafts(page, { [drawn.id]: drawn, [incoming.id]: incoming });
			await reloadReview(page);

			expect(await page.locator(".rv-compose").count()).toBe(1);
			expect(await page.locator(".rv-compose").getAttribute("data-draft-id")).toBe(drawn.id);
			expect(Object.keys(await storedDrafts(page))).toEqual([drawn.id]);

			await page.locator(".bf-composer__row .bf-btn--primary").click();
			await page.waitForSelector(".rv-thread", { timeout: REVIEW_PAINT_MS });
			await reloadReview(page);

			expect(await page.locator(".rv-compose").count()).toBe(0);
			expect(await page.locator(".rv-thread .bf-comment__body").count()).toBe(1);
		});
	});

	test("two composers hold their own text, and one save leaves the other", async () => {
		await withPage(
			async (page) => {
				await startComment(page, "note on the added line");
				await page
					.locator(".bf-diff-line")
					.nth(1)
					.locator(".browse-diff-no")
					.filter({ hasText: /^\d+$/ })
					.first()
					.click();
				await page.locator("#rv-sel-comment").click();
				await page.waitForFunction(
					() => (globalThis as unknown as ReviewDom).document.querySelectorAll(".rv-compose").length === 2,
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				expect(await page.locator(".rv-compose").count()).toBe(2);
				await page
					.locator(".rv-compose", { hasText: "a.ts:17" })
					.locator(".bf-textarea")
					.fill("note on the context line");

				await reloadReview(page);
				await page.waitForFunction(
					() => (globalThis as unknown as ReviewDom).document.querySelectorAll(".rv-compose").length === 2,
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				const restored = [
					await page.locator(".bf-textarea").nth(0).inputValue(),
					await page.locator(".bf-textarea").nth(1).inputValue(),
				];
				expect(restored.sort()).toEqual(["note on the added line", "note on the context line"]);
				const toast = await page.locator("#rv-toast").textContent();
				expect(toast).toContain("a.ts:17");
				expect(toast).toContain("a.ts:19");

				await page.locator(".rv-compose", { hasText: "a.ts:19" }).locator(".bf-btn--primary").click();
				await page.waitForFunction(
					() =>
						(globalThis as unknown as ReviewDom).document.querySelectorAll(".rv-thread").length === 1 &&
						(globalThis as unknown as ReviewDom).document.querySelectorAll(".rv-compose").length === 1,
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				expect(await page.locator(".bf-textarea").inputValue()).toBe("note on the context line");
			},
			{ start: 17 },
		);
	});

	test("a save returns focus to the cursor row", async () => {
		await withPage(
			async (page) => {
				await page.keyboard.press("j");
				await page.keyboard.press("Enter");
				await page.locator(".bf-textarea").fill("note at 17");
				await page.locator(".bf-composer__row .bf-btn--primary").click();
				await page.waitForSelector(".rv-thread", { timeout: REVIEW_PAINT_MS });
				expect(await page.locator("#rv-selbar-ref").textContent()).toBe("a.ts:17");
				expect((await page.evaluate("document.activeElement.className")) as string).toContain("bf-diff-line");
			},
			{ start: 17 },
		);
	});

	test("a reply's composer comes back as a reply, and saves with the parent", async () => {
		await withPage(async (page) => {
			await startComment(page, "older");
			await page.locator(".bf-composer__row .bf-btn--primary").click();
			await page.waitForSelector(".rv-thread", { timeout: REVIEW_PAINT_MS });
			await page.locator(".rv-thread").first().locator("button", { hasText: "reply" }).click();
			expect(await page.locator(".bf-composer__head").textContent()).toContain("reply on a.ts:3");
			await page.locator(".bf-textarea").fill("answering older");

			await reloadReview(page);
			await page.waitForSelector(".rv-compose", { timeout: REVIEW_PAINT_MS });
			expect(await page.locator(".bf-composer__head").textContent()).toContain("reply on a.ts:3");
			await page.locator(".bf-composer__row .bf-btn--primary").click();
			await page.waitForFunction(
				() => (globalThis as unknown as ReviewDom).document.querySelectorAll(".rv-thread[data-parent]").length === 1,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.locator(".rv-thread[data-parent] .bf-comment__body").textContent()).toBe("answering older");
		});
	});

	test("a draft whose line moved comes back on a drawn line and says where it was typed", async () => {
		await withPage(
			async (page, fixture) => {
				await startComment(page, "note typed on 19");
				fixture.reshape({ start: 40 });
				await reloadReview(page);

				await page.waitForSelector(".rv-compose", { timeout: REVIEW_PAINT_MS });
				expect(await page.locator(".bf-composer__head").textContent()).toContain("a.ts:40");
				expect(await page.locator(".bf-composer__note").textContent()).toContain("was a.ts:19 — the diff moved");
				expect(await page.locator(".bf-textarea").inputValue()).toBe("note typed on 19");

				await page.locator(".bf-composer__row .bf-btn--primary").click();
				await page.waitForSelector(".rv-thread", { timeout: REVIEW_PAINT_MS });
				expect(await page.locator(".rv-thread .bf-comment__body").textContent()).toBe("note typed on 19");
				expect(await page.locator(".rv-compose").count()).toBe(0);
			},
			{ start: 17 },
		);
	});

	test("a draft for a file the page does not draw is listed, and only a discard clears it", async () => {
		await withPage(
			async (page, fixture) => {
				await page
					.locator('.rv-file[data-path="b.ts"] .bf-diff-line--add .browse-diff-no')
					.filter({ hasText: /^\d+$/ })
					.first()
					.click();
				await page.locator("#rv-sel-comment").click();
				await page.locator(".bf-textarea").fill("note typed on b.ts");
				fixture.reshape({ start: 40 });
				await reloadReview(page);

				await page.waitForFunction(
					() => (globalThis as unknown as ReviewDom).document.querySelector("#rv-orphans")?.hidden === false,
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				expect(await page.locator(".rv-compose").count()).toBe(0);
				expect(await page.locator(".rv-orphans__ref").textContent()).toBe("b.ts:42 · unsent");
				expect(await page.locator(".rv-orphans__body").textContent()).toBe("note typed on b.ts");
				expect(await page.locator(".rv-orphans__item .bf-btn").textContent()).toBe("discard");

				await page.locator(".rv-orphans__item .bf-btn").click();
				await page.waitForFunction(
					() => (globalThis as unknown as ReviewDom).document.querySelector("#rv-orphans")?.hidden === true,
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				await reloadReview(page);
				expect(await page.locator(".rv-compose").count()).toBe(0);
				expect(await page.locator("#rv-orphans").isVisible()).toBe(false);
			},
			{ start: 17, second: true },
		);
	});
});
