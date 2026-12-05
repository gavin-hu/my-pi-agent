/**
 * A field note on the served page, driven the way a reviewer writes one.
 *
 * `web-behaviour.test.ts` holds the block comment the page was built around; this holds the other
 * anchor, because the two facts the card promises are only observable in a browser: the control
 * belongs to the promise row a reader is looking at (no jump, no key), and the note is drawn again
 * after a frame rebuilds the band from the page's list rather than from the DOM it replaced.
 *
 * Every assertion reads the shipped ids and classes, so a rewrite of the template strings that
 * keeps the contract keeps this green. Where the machine has no browser the suite skips, naming
 * `PI_CHROME`, so `bun run check` stays green without Chrome.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type TestBrowser } from "../../../test/helpers/browser.ts";
import {
	launchReviewBrowser,
	mountReview,
	openPlanTab,
	REVIEW_CHROME,
	REVIEW_PAGE,
	REVIEW_PAINT_MS,
} from "../../../test/helpers/plan-browser.ts";
import type { ReviewPageData } from "./web-page.ts";

/** The review, with a promise band: the rows a field note is written about. */
const NOTE_PAGE: ReviewPageData = {
	...REVIEW_PAGE,
	promise: [{ kind: "outcome", text: "The API answers 429." }],
};

let browser: TestBrowser;

describe.skipIf(REVIEW_CHROME === undefined)("a field note", () => {
	beforeAll(async () => {
		browser = await launchReviewBrowser();
	}, 30_000);

	afterAll(async () => {
		await browser?.close();
	}, 30_000);

	test("is written from its row's control, and the next frame still draws it", async () => {
		const local = await mountReview(NOTE_PAGE);
		const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
		try {
			// The control is the row's own: a click on the line the reader is looking at.
			await page.click('.bf-promise__row[data-field="outcome"] .bf-promise__add');
			await page.waitForSelector(".bf-composer textarea", { timeout: REVIEW_PAINT_MS });
			await page.fill(".bf-composer textarea", "say what the 429 answers");
			await page.click(".bf-composer .bf-btn--primary");
			await page.waitForSelector(".bf-comment--note", { timeout: REVIEW_PAINT_MS });
			expect(await page.textContent(".bf-comment--note")).toContain("say what the 429 answers");
			// A frame rebuilds the band from the page's list, so the note is drawn again.
			await page.keyboard.press("v");
			await page.waitForSelector(".bf-comment--note", { timeout: REVIEW_PAINT_MS });
			expect(await page.textContent(".bf-comment--note")).toContain("say what the 429 answers");
		} finally {
			await local.close();
		}
	});

	test("is drawn under its row when the plan already carries it", async () => {
		const carried: ReviewPageData = {
			...NOTE_PAGE,
			fieldNotes: [{ field: "outcome", author: "priya", text: "say what the 429 answers" }],
		};
		const local = await mountReview(carried);
		const page = await openPlanTab(browser, local.url, { width: 1280, height: 900 });
		try {
			await page.waitForSelector(".bf-comment--note", { timeout: REVIEW_PAINT_MS });
			expect(await page.textContent(".bf-comment--note .bf-comment__label")).toContain("priya");
			expect(await page.textContent(".bf-comment--note")).toContain("say what the 429 answers");
			// The thread hangs under the row it is about, not under a block.
			expect(
				await page.$eval('.bf-promise__row[data-field="outcome"] + .bf-comments', (node) => node.className),
			).toContain("bf-comments--field");
		} finally {
			await local.close();
		}
	});
});
