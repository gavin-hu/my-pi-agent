/**
 * The header's second row: where in the plan the reader is, and whose page this is.
 *
 * The row's left half was empty — the rail is the document's map, the actions are the page's verbs, and
 * "where am I" had no home. These cases hold the two claims that make the marker safe to add: it agrees
 * with the rail because one pass writes both, and it is a fact rather than a control, so it clips at a
 * phone's width instead of pushing the page's own verbs onto another line.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	launchReviewBrowser,
	mountReview,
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

describe.skipIf(REVIEW_CHROME === undefined)("the header's second row", () => {
	test("names the section the reading line is in, and clips at the row rather than at a cap", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const page = await browser.newPage({ viewport: { width: 360, height: 720 }, reducedMotion: "reduce" });
		try {
			await page.goto(local.url, { waitUntil: "load" });
			await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
			// Reading to the end puts a section under the line; the pass is one frame per scroll.
			await page.evaluate('document.getElementById("plan").scrollTop = 4000');
			await page.waitForFunction('document.getElementById("reading-section").textContent !== ""');
			const state = await page.evaluate(`(function () {
				var current = document.querySelector("#outline-list a[aria-current='true']");
				var label = document.getElementById("reading-section");
				var style = window.getComputedStyle(label);
				var action = document.querySelector(".bf-app__actions .bf-btn");
				var labelBox = label.getBoundingClientRect();
				var actionBox = action ? action.getBoundingClientRect() : null;
				var group = document.querySelector(".review-where").getBoundingClientRect();
				return {
					label: label.textContent,
					title: current ? current.getAttribute("data-title") : "",
					maxWidth: style.maxWidth,
					nowrap: style.whiteSpace,
					ellipsis: style.textOverflow,
					actionVisible: actionBox ? actionBox.width > 0 : false,
					insideTheRow: Math.round(labelBox.right) <= Math.round(group.right) + 1
				};
			})()`);
			// The two agree because one pass writes both. No cap: the line takes the row it is in, and
			// clips at that row's edge rather than at a fixed 24ch with space beside it (#1679).
			const drawn = state as { label: string; title: string };
			expect(drawn.label).toBe(`\u00a7 ${drawn.title}`);
			expect(state).toEqual({
				label: expect.any(String),
				title: expect.any(String),
				maxWidth: "none",
				nowrap: "nowrap",
				ellipsis: "ellipsis",
				actionVisible: true,
				insideTheRow: true,
			});
		} finally {
			await page.close();
			await local.close();
		}
	});

	test("lets a long section name use the row instead of a 24ch cap", async () => {
		// The defect the cap caused: "§ Cache the price tabl…" in a row with ~600px empty beside it.
		// The length here is what a real heading can be, and the width is measured, not inferred.
		const long = "Cache the price table between runs, and keep the footer's rates honest";
		const local = await mountReview({
			...REVIEW_PAGE,
			outline: [REVIEW_PAGE.outline[0], { ...REVIEW_PAGE.outline[1], text: long }],
		});
		const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
		try {
			await page.goto(local.url, { waitUntil: "load" });
			await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
			await page.waitForFunction('document.getElementById("reading-section").textContent !== ""');
			const width = await page.evaluate('document.getElementById("reading-section").getBoundingClientRect().width');
			expect(Number(width), "the line is wider than the cap it used to wear").toBeGreaterThan(173);
		} finally {
			await page.close();
			await local.close();
		}
	});
});
