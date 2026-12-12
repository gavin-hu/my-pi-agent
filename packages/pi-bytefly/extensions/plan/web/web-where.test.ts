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
	test("names the section the reading line is in, and clips rather than pushing the actions", async () => {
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
				return {
					label: label.textContent,
					title: current ? current.getAttribute("data-title") : "",
					maxWidth: style.maxWidth,
					nowrap: style.whiteSpace,
					ellipsis: style.textOverflow,
					actionVisible: action ? action.getBoundingClientRect().width > 0 : false
				};
			})()`);
			// The two agree because one pass writes both, and the cap is a length rather than a wrap.
			const drawn = state as { label: string; title: string };
			expect(drawn.label).toBe(`\u00a7 ${drawn.title}`);
			expect(state).toEqual({
				label: expect.any(String),
				title: expect.any(String),
				maxWidth: expect.stringMatching(/^\d+(\.\d+)?px$/),
				nowrap: "nowrap",
				ellipsis: "ellipsis",
				actionVisible: true,
			});
		} finally {
			await page.close();
			await local.close();
		}
	});
});
