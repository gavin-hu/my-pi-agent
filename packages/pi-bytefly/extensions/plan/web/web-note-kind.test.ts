/**
 * The row that says what a note is: three answers, the reach a refine gets, and the sentence under
 * them that explains the one the reader pressed.
 *
 * These cases hold what the row owes a reader who has never opened the docs: the words on the pills
 * are the record's own, pressing one repaints the gloss, the composer's button and its hint; a reach
 * once chosen survives a press on another answer; a scope chip that hides itself hands the keyboard
 * back rather than dropping it; and the three are one radio group, so the arrows move the choice.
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
			// The reach is a refine's, so a note does not show it.
			expect(await page.$eval(".bf-composer .bf-scope", (node) => node.hasAttribute("hidden"))).toBe(true);
		} finally {
			await local.close();
		}
	});

	test("pressing a kind repaints the gloss, the button and the hint, and shows the reach", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			await openRow(page);
			await page.click('.bf-composer .bf-intent[data-intent="refine"]');
			expect(await page.textContent(".bf-composer .bf-intents__gloss")).toBe(
				"a direction to rewrite, as far as its reach.",
			);
			expect(await page.textContent(".bf-composer__row .bf-btn--primary")).toBe("Add direction");
			expect(await page.getAttribute(".bf-composer textarea", "placeholder")).toBe(
				"Say what to rewrite (Enter to add)",
			);
			expect(await page.textContent(".bf-composer .bf-scope")).toBe("this section");
			expect(
				await page.$$eval('.bf-composer .bf-intent[aria-checked="true"]', (nodes) =>
					nodes.map((node) => node.getAttribute("data-intent")),
				),
			).toEqual(["refine"]);
			// A question says what it wants back, and asks for no reach at all.
			await page.click('.bf-composer .bf-intent[data-intent="ask"]');
			expect(await page.textContent(".bf-composer .bf-intents__gloss")).toBe(
				"a question, answered in words on its card.",
			);
			expect(await page.textContent(".bf-composer__row .bf-btn--primary")).toBe("Add question");
			expect(await page.$eval(".bf-composer .bf-scope", (node) => node.hasAttribute("hidden"))).toBe(true);
		} finally {
			await local.close();
		}
	});

	test("a reach once chosen survives a press on another kind, so Refine, Note, Refine lands back", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			await openRow(page);
			await page.click('.bf-composer .bf-intent[data-intent="refine"]');
			// One press widens section → plan; the reader's whole point is the wider direction.
			await page.click(".bf-composer .bf-scope");
			expect(await page.textContent(".bf-composer .bf-scope")).toBe("this plan");
			await page.click('.bf-composer .bf-intent[data-intent="note"]');
			await page.click('.bf-composer .bf-intent[data-intent="refine"]');
			expect(await page.textContent(".bf-composer .bf-scope")).toBe("this plan");
		} finally {
			await local.close();
		}
	});

	test("a chip that hides itself hands the keyboard to the kind that was pressed", async () => {
		// The chip is display:none the moment the kind is not a refine, so a focus left on it would
		// fall to the body and the reader's next Tab would start from the top of the page.
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			await openRow(page);
			await page.click('.bf-composer .bf-intent[data-intent="refine"]');
			await page.focus(".bf-composer .bf-scope");
			await page.click('.bf-composer .bf-intent[data-intent="note"]');
			expect(
				(await page.evaluate('document.activeElement && document.activeElement.getAttribute("data-intent")')) as string,
			).toBe("note");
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
			// One answer is reachable by Tab, the others only by the arrows, as a radio group is.
			expect(
				await page.$$eval(".bf-composer .bf-intent[tabindex='0']", (nodes) =>
					nodes.map((node) => node.getAttribute("data-intent")),
				),
			).toEqual(["note"]);
			await page.focus('.bf-composer .bf-intent[data-intent="note"]');
			await page.keyboard.press("ArrowRight");
			expect(
				(await page.evaluate('document.activeElement && document.activeElement.getAttribute("data-intent")')) as string,
			).toBe("refine");
			expect(await page.textContent(".bf-composer__row .bf-btn--primary")).toBe("Add direction");
		} finally {
			await local.close();
		}
	});

	test("keeps the three answers on one line, and the gloss under them, at a phone's width", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			await page.setViewportSize({ width: 360, height: 720 });
			await openRow(page);
			await page.click('.bf-composer .bf-intent[data-intent="refine"]');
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
