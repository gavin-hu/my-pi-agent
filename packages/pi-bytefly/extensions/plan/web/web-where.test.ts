/**
 * Where a thing sits and how much room it gets: the header's second row, and the document's rows.
 *
 * The header's left half was empty — the rail is the document's map, the actions are the page's verbs,
 * and "where am I" had no home. These cases hold the claims that make the marker safe to add (it
 * agrees with the rail because one pass writes both, and it is a fact rather than a control, so it
 * clips at a phone's width instead of pushing the page's own verbs onto another line) and, below it,
 * the one measure the document states: a row's proof is its own text's width up to a 42% cap, and the
 * band above the body starts on the same edge as the paragraphs under it.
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
import { REVIEW_CSS } from "./web-page.ts";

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

describe.skipIf(REVIEW_CHROME === undefined)("the document's rows", () => {
	test("sizes a row's proof to its proof, and keeps the band on the document's measure", async () => {
		// The rule first: the proof's track is its own text's width up to a 42% cap, while the two rows
		// that are not a claim beside a proof — a mark's column, and the phone's single column stated
		// later so it wins — keep their shapes.
		expect(REVIEW_CSS).toContain("grid-template-columns:minmax(0,1fr) fit-content(42%)");
		expect(REVIEW_CSS).toContain('[data-primitive="by-mark"]{grid-template-columns:1.2em minmax(0,1fr)');
		expect(REVIEW_CSS).toContain(".bf-row{grid-template-columns:minmax(0,1fr);row-gap:2px}");
		// Two rows, both a claim beside its proof. The verdict "judged" used to hold 42% of the row at
		// 1440, so the claim beside it wrapped at 414px; a long proof caps and wraps in its own column
		// instead of pushing the claim off the row (#1677). The band's 776px was its border box against a
		// paragraph's 734px content box — both texts start at the same edge — so the equality is the other
		// half: the document states one measure, and nothing would notice if the band stopped sharing it.
		const local = await mountReview({
			...REVIEW_PAGE,
			promise: [{ kind: "outcome", text: "Rate limiting keeps the API usable under load." }],
			blocks: [
				...REVIEW_PAGE.blocks,
				{
					start: 5,
					end: 5,
					kind: "paragraph",
					lines: ["A cold start with a warm cache spends no network call. | judged"],
					section: "context",
					primitive: "claim-rows",
					rowCells: ["A cold start with a warm cache spends no network call.", "judged"],
				},
				{
					start: 6,
					end: 6,
					kind: "paragraph",
					lines: ["The footer's rates stay honest. | the whole table of rates re-read on every start"],
					section: "context",
					primitive: "claim-rows",
					rowCells: [
						"The footer's rates stay honest.",
						"the whole table of rates re-read on every start, at every offset",
					],
				},
			],
		});
		const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
		try {
			await page.goto(local.url, { waitUntil: "load" });
			await page.waitForSelector("#plan .bf-row", { timeout: REVIEW_PAINT_MS });
			const measured = (await page.evaluate(`(function () {
				var rows = document.querySelectorAll("#plan .bf-row");
				var box = function (node) {
					var r = node.getBoundingClientRect();
					return { x: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height) };
				};
				var cells = function (row) {
					return Array.prototype.map.call(row.children, box);
				};
				return {
					row: box(rows[0]),
					short: cells(rows[0]),
					long: cells(rows[1]),
					prose: box(document.querySelector("#plan .bf-block p")),
					band: box(document.querySelector(".bf-promise__row"))
				};
			})()`)) as Record<"row" | "prose" | "band", { x: number; w: number; h: number }> & {
				short: { x: number; w: number; h: number }[];
				long: { x: number; w: number; h: number }[];
			};
			const [claim, verdict] = measured.short as [
				{ x: number; w: number; h: number },
				{ x: number; w: number; h: number },
			];
			const [longClaim, longProof] = measured.long as [
				{ x: number; w: number; h: number },
				{ x: number; w: number; h: number },
			];
			// The proof is its word's width, not a fixed share: "judged" held 308px before.
			expect(verdict.w, "the verdict is as wide as the word").toBeLessThan(150);
			// So the claim keeps the row: it wrapped at 414px with the fixed track.
			expect(claim.w, "the claim takes the row the proof left").toBeGreaterThan(500);
			// A proof past the cap wraps inside its own column rather than pushing the claim.
			expect(longProof.w, "the long proof caps at 42% of the row").toBeLessThanOrEqual(
				Math.round(measured.row.w * 0.42) + 1,
			);
			expect(longProof.h, "and wraps to a second line inside it").toBeGreaterThan(verdict.h);
			expect(longClaim.w, "while the claim still holds its own width").toBeGreaterThan(300);
			// The band and the prose are one measure: same text edge, same width. A paragraph's box is a
			// content box and the band's row sits inside its own padding, so comparing boxes is wrong by the
			// gutter; comparing text edges is the claim the page actually makes.
			expect(measured.band.x, "the band's text starts on the document's edge").toBe(measured.prose.x);
			expect(Math.abs(measured.band.w - measured.prose.w), "and runs the same width").toBeLessThanOrEqual(1);
		} finally {
			await page.close();
			await local.close();
		}
	});
});
