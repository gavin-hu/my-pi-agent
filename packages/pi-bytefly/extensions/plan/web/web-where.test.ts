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

/** The band's and a paragraph's text edges, the first block's own box, and the pane, as drawn now. */
const EDGES = `(function () {
	function box(selector) {
		var node = document.querySelector(selector);
		var r = node.getBoundingClientRect();
		return { x: Math.round(r.left), w: Math.round(r.width) };
	}
	return { band: box(".bf-promise__row"), prose: box("#plan .bf-block p"), block: box("#plan .bf-block"), pane: box(".bf-app__main") };
})()`;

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

	test("keeps the band and the prose on one measure once the window outgrows it", async () => {
		// The 1440 case above passes because the pane there is narrower than the measure: at 1920 the pane
		// is 1368, the band caps at 1012 and travels in, and the body kept filling, so the band's text sat
		// 178px right of the paragraph's. One rule — the block's own cap — puts all three back on one edge.
		const local = await mountReview({
			...REVIEW_PAGE,
			promise: [{ kind: "outcome", text: "Rate limiting keeps the API usable under load." }],
		});
		const page = await browser.newPage({ viewport: { width: 1920, height: 1000 }, reducedMotion: "reduce" });
		try {
			await page.goto(local.url, { waitUntil: "load" });
			await page.waitForSelector("#plan .bf-block p", { timeout: REVIEW_PAINT_MS });
			const measured = (await page.evaluate(EDGES)) as Record<
				"band" | "prose" | "block" | "pane",
				{ x: number; w: number }
			>;
			expect(measured.band.x, "the band's text starts on the paragraph's edge").toBe(measured.prose.x);
			expect(Math.abs(measured.band.w - measured.prose.w), "and runs the same width").toBeLessThanOrEqual(1);
			// The cap is what makes that true: the pane is wider than the measure, and the block is not.
			expect(measured.pane.w, "the pane is wider than the measure").toBeGreaterThan(1200);
			expect(measured.block.w, "the block is the measure, not the pane").toBeLessThanOrEqual(1013);
			expect(measured.block.w, "and still a document's width").toBeGreaterThan(900);
		} finally {
			await page.close();
			await local.close();
		}
	});

	test("draws a Verification claim's task box and reads its proof muted", async () => {
		// The box travels as a field; a claim row strips the kit card-row's leak, draws a 13px md-check
		// first in a mark column, and its proof's code takes the muted ink.
		const local = await mountReview({
			...REVIEW_PAGE,
			blocks: [
				...REVIEW_PAGE.blocks,
				{
					start: 5,
					end: 5,
					kind: "paragraph",
					lines: ["- [ ] It holds — run: `bun test`"],
					section: "verification",
					primitive: "claim-rows",
					rowCells: ["It holds", "`bun test`"],
					check: "unchecked",
				},
				{
					start: 6,
					end: 6,
					kind: "paragraph",
					lines: ["- [x] It ran — judged"],
					section: "verification",
					primitive: "claim-rows",
					rowCells: ["It ran", "judged"],
					check: "checked",
				},
			],
		});
		const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
		try {
			await page.goto(local.url, { waitUntil: "load" });
			await page.waitForSelector("#plan .bf-row .md-check", { timeout: REVIEW_PAINT_MS });
			const drawn = (await page.evaluate(`(function () {
				var rows = document.querySelectorAll("#plan .bf-row");
				var open = rows[0];
				var done = rows[1];
				var box = open.querySelector(".md-check");
				var proof = open.querySelector(".bf-row__cell--proof");
				var style = getComputedStyle(open);
				return {
					checkFirst: open.firstElementChild === box,
					type: box.type,
					disabled: box.disabled,
					checked: box.checked,
					doneChecked: done.querySelector(".md-check").checked,
					boxWidth: Math.round(box.getBoundingClientRect().width),
					height: Math.round(open.getBoundingClientRect().height),
					padding: style.paddingTop + " " + style.paddingBottom,
					borderBottom: style.borderBottomWidth,
					cursor: style.cursor,
					proofColor: getComputedStyle(proof).color,
					codeColor: getComputedStyle(proof.querySelector("code")).color
				};
			})()`)) as {
				checkFirst: boolean;
				type: string;
				disabled: boolean;
				checked: boolean;
				doneChecked: boolean;
				boxWidth: number;
				height: number;
				padding: string;
				borderBottom: string;
				cursor: string;
				proofColor: string;
				codeColor: string;
			};
			expect(drawn.checkFirst, "the box leads the row").toBe(true);
			expect(drawn.type).toBe("checkbox");
			expect(drawn.disabled).toBe(true);
			expect(drawn.checked).toBe(false);
			expect(drawn.doneChecked).toBe(true);
			expect(drawn.boxWidth).toBe(13);
			expect(drawn.height, "the row is flush, not 42px tall").toBeLessThan(36);
			expect(drawn.padding).toBe("0px 0px");
			expect(drawn.borderBottom).toBe("0px");
			expect(drawn.cursor).toBe("default");
			expect(drawn.codeColor, "proof code reads muted").toBe(drawn.proofColor);
		} finally {
			await page.close();
			await local.close();
		}
	});

	test("prints the band on the document's edge, where the body prints", async () => {
		// On paper the blocks zero their gutter and the threads zero theirs; the band kept the screen's
		// 34px rail, so a printed promise sat right of the body it belongs to. The same rule read through
		// the print block, and no second one.
		const local = await mountReview({
			...REVIEW_PAGE,
			promise: [{ kind: "outcome", text: "Rate limiting keeps the API usable under load." }],
		});
		const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
		try {
			await page.goto(local.url, { waitUntil: "load" });
			await page.waitForSelector("#plan .bf-block p", { timeout: REVIEW_PAINT_MS });
			await page.emulateMedia({ media: "print" });
			const printed = (await page.evaluate(EDGES)) as Record<"band" | "prose", { x: number; w: number }>;
			expect(printed.band.x, "the band prints on the paragraph's edge").toBe(printed.prose.x);
		} finally {
			await page.emulateMedia({ media: null });
			await page.close();
			await local.close();
		}
	});
});
