/**
 * The row that says what a note is: two answers, and the sentence under them that explains the one
 * the reader pressed.
 *
 * A refine is the page's own door now (#1685) — the row is Approve & run, Refine, Save feedback — so
 * the composer offers the record's other two kinds and no reach chip. These cases hold what the row
 * owes a reader who has never opened the docs: the words on the pills are the record's own, pressing
 * one repaints the gloss, the composer's button and its hint, the two are one radio group so the
 * arrows move the choice, and they stay on one line at a phone's width.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	launchReviewBrowser,
	mountReview,
	openReview,
	REVIEW_CHROME,
	REVIEW_PAGE,
	REVIEW_PAINT_MS,
} from "../../../../../test/helpers/plan-browser.ts";
import type { TestBrowser } from "../../../../../test/helpers/browser.ts";
import { reviewSuite } from "../../../../../test/helpers/fixtures/plan-web.ts";

let browser: TestBrowser;
reviewSuite();

beforeAll(async () => {
	browser = await launchReviewBrowser();
}, 30_000);
afterAll(async () => {
	await browser?.close();
}, 30_000);

/** The composer's row, opened on the first block of the fixture plan. */
async function openRow(page: Awaited<ReturnType<typeof openReview>>): Promise<void> {
	await page.click('#plan .bf-block[data-line="1"] .bf-block__add');
	await page.waitForSelector(".bf-composer .bf-intents", { timeout: REVIEW_PAINT_MS });
}

describe.skipIf(REVIEW_CHROME === undefined)("the row that says what a note is", () => {
	test("opens on a note, and the kind's own words are on the button and in the field", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			await openRow(page);
			// The gloss is the table's clause for a note, not a second copy of it.
			expect(await page.textContent(".bf-composer .bf-intents__gloss")).toBe(
				"an argument, which the agent weighs before it revises.",
			);
			expect(await page.textContent(".bf-composer__row .bf-btn--primary")).toBe("Add note");
			expect(await page.getAttribute(".bf-composer textarea", "placeholder")).toContain("Leave a note");
			// The record's third kind is not one a note may wear here, and the reach it carried has no
			// control to sit on: the direction is the review's own dialog.
			expect(
				await page.$$eval(".bf-composer .bf-intent", (nodes) => nodes.map((node) => node.getAttribute("data-intent"))),
			).toEqual(["note", "ask"]);
			expect(await page.$$eval(".bf-composer .bf-scope", (nodes) => nodes.length)).toBe(0);
		} finally {
			await local.close();
		}
	});

	test("pressing the other kind repaints the gloss, the button and the hint", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			await openRow(page);
			// A question says what it wants back.
			await page.click('.bf-composer .bf-intent[data-intent="ask"]');
			expect(await page.textContent(".bf-composer .bf-intents__gloss")).toBe(
				"a question, answered in words on its card.",
			);
			expect(await page.textContent(".bf-composer__row .bf-btn--primary")).toBe("Add question");
			expect(
				await page.$$eval('.bf-composer .bf-intent[aria-checked="true"]', (nodes) =>
					nodes.map((node) => node.getAttribute("data-intent")),
				),
			).toEqual(["ask"]);
			// And back to an argument, which is where the composer opened.
			await page.click('.bf-composer .bf-intent[data-intent="note"]');
			expect(await page.textContent(".bf-composer__row .bf-btn--primary")).toBe("Add note");
		} finally {
			await local.close();
		}
	});

	test("is one radio group: the chosen answer holds the tab stop and the arrows move it", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			await openRow(page);
			expect(await page.$eval(".bf-composer .bf-intents__kinds", (node) => node.getAttribute("role"))).toBe(
				"radiogroup",
			);
			// One answer is reachable by Tab, the other only by the arrows, as a radio group is.
			expect(
				await page.$$eval(".bf-composer .bf-intent[tabindex='0']", (nodes) =>
					nodes.map((node) => node.getAttribute("data-intent")),
				),
			).toEqual(["note"]);
			await page.focus('.bf-composer .bf-intent[data-intent="note"]');
			await page.keyboard.press("ArrowRight");
			expect(
				(await page.evaluate('document.activeElement && document.activeElement.getAttribute("data-intent")')) as string,
			).toBe("ask");
			expect(await page.textContent(".bf-composer__row .bf-btn--primary")).toBe("Add question");
		} finally {
			await local.close();
		}
	});

	test("keeps the two answers on one line, and the gloss under them, at a phone's width", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			await page.setViewportSize({ width: 360, height: 720 });
			await openRow(page);
			const measured = await page.evaluate(`(function () {
				var row = document.querySelector(".bf-composer .bf-intents__row");
				var pills = row.querySelectorAll(".bf-intent");
				var tops = [];
				for (var i = 0; i < pills.length; i += 1) tops.push(Math.round(pills[i].getBoundingClientRect().top));
				var gloss = document.querySelector(".bf-composer .bf-intents__gloss").getBoundingClientRect();
				return { sameLine: tops.every(function (top) { return top === tops[0]; }), glossBelow: gloss.top > row.getBoundingClientRect().top };
			})()`);
			expect(measured).toEqual({ sameLine: true, glossBelow: true });
		} finally {
			await local.close();
		}
	});
});
