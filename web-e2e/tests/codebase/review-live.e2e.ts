/**
 * The review page's live frames, in a browser: a frame held under an open composer, a stale page
 * refusing a press, and a send dialog re-reading its list.
 *
 * Carries the retired browser suite `live.test.ts`.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Browser as TestBrowser, Page } from "@playwright/test";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";
import {
	launchReviewBrowser,
	pushFrame,
	REVIEW_CHROME,
	REVIEW_PAINT_MS,
	type ReviewDom,
	type ReviewPageFixture,
	startComment,
	withReviewPage,
} from "../../fixtures/code-review.ts";

let browser: TestBrowser;

beforeAll(async () => {
	if (REVIEW_CHROME !== undefined) browser = await launchReviewBrowser();
}, HOOK_TIMEOUT_MS);

afterAll(async () => {
	await browser?.close();
}, HOOK_TIMEOUT_MS);

const pressComment = async (page: Page): Promise<void> => {
	await page.locator(".bf-diff-line--add .browse-diff-no").filter({ hasText: /^\d+$/ }).first().click();
	await page.locator("#rv-sel-comment").click();
};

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

describe.skipIf(REVIEW_CHROME === undefined)("the review page's live frames", () => {
	const withLivePage = async (run: (page: Page, fixture: ReviewPageFixture) => Promise<void>): Promise<void> => {
		await withReviewPage(browser, run, {}, [], true);
	};

	test("a frame that lands under an open composer is held, and closing the box draws it", async () => {
		await withLivePage(async (page) => {
			await page.waitForSelector('#rv-live[data-state], .bf-live:has-text("live")', { timeout: REVIEW_PAINT_MS });

			await startComment(page, "hold this");
			const area = page.locator(".bf-textarea");
			expect(await area.inputValue()).toBe("hold this");
			expect(await page.locator(".rv-thread").count()).toBe(0);

			await pushFrame(page, FROM_ANOTHER_TAB);
			expect(await area.inputValue()).toBe("hold this");
			expect(await page.locator(".rv-thread").count()).toBe(0);
			expect(await page.locator(".rv-compose").count()).toBe(1);

			await page.locator(".bf-composer__row .bf-btn--ghost").click();
			await page.waitForSelector(".rv-thread", { timeout: REVIEW_PAINT_MS });
			expect(await page.locator(".rv-thread .bf-comment__body").textContent()).toBe("from another tab");
			expect(await page.locator("#rv-send").textContent()).toBe("Send feedback 1");
			expect(await page.locator(".rv-compose").count()).toBe(0);
		});
	});

	test("a press on a page the tree moved under opens no composer, and the chip is the way out", async () => {
		await withLivePage(async (page, fixture) => {
			fixture.move();
			await pressComment(page);
			await page.waitForFunction(
				() => (globalThis as unknown as ReviewDom).document.getElementById("reload-hint")?.hidden === false,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.locator(".rv-compose").count()).toBe(0);
			expect(await page.locator("#rv-toast").textContent()).toContain("the diff moved");
		});
	});

	test("a press on a page that still draws the line opens the box", async () => {
		await withLivePage(async (page) => {
			await pressComment(page);
			await page.waitForSelector(".bf-textarea", { timeout: REVIEW_PAINT_MS });
			expect(await page.locator("#reload-hint").isHidden()).toBe(true);
		});
	});

	test("a check that cannot run still opens the box, and the write stays the guarantee", async () => {
		await withLivePage(async (page, fixture) => {
			fixture.closePage();
			await pressComment(page);
			await page.waitForSelector(".bf-textarea", { timeout: REVIEW_PAINT_MS });
		});
	});

	test("a frame under the open send dialog re-reads its list", async () => {
		await withLivePage(async (page) => {
			await startComment(page, "one note");
			await page.locator(".bf-composer__row .bf-btn--primary").click();
			await page.waitForSelector(".rv-thread", { timeout: REVIEW_PAINT_MS });
			await page.locator("#rv-send").click();
			await page.waitForFunction(
				() => (globalThis as unknown as ReviewDom).document.getElementById("rv-send-dialog")?.hidden === false,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.locator("#rv-send-list .bf-option").count()).toBe(1);

			await pushFrame(page, TWO_DRAFTS);
			await page.waitForFunction(
				() => (globalThis as unknown as ReviewDom).document.querySelectorAll("#rv-send-list .bf-option").length === 2,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.locator("#rv-send-title").textContent()).toContain("2 comments");
			expect(await page.locator("#rv-send-dialog").isVisible()).toBe(true);

			await pushFrame(page, NO_DRAFTS);
			await page.waitForFunction(
				() =>
					(globalThis as unknown as ReviewDom).document.getElementById("rv-send-title")?.textContent ===
					"Nothing left to send",
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.locator("#rv-send-dialog").isVisible()).toBe(true);
			expect(await page.locator("#rv-send-confirm").isDisabled()).toBe(true);
		});
	});
});
