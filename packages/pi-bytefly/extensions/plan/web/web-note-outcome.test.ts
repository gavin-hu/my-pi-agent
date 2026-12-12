/**
 * What a card says became of a note: the state, the revision, and the agent's own words.
 *
 * A note's kind decides what an answer may be, and this is the surface that shows it: a direction comes
 * back applied or declined with a reason, and a question comes back answered with the words — one field
 * on the record, told apart by the state in front of it. A plain note keeps no line at all, because it
 * asked nothing.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	launchReviewBrowser,
	mountReview,
	openReview,
	reviewNote,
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

describe.skipIf(REVIEW_CHROME === undefined)("what became of a note", () => {
	test("a refine says what it is and how far it reaches, and a decline keeps its reason", async () => {
		const local = await mountReview({
			...REVIEW_PAGE,
			notes: [
				reviewNote(3, "cut it to a sentence", {
					intent: "refine",
					scope: "section",
					outcome: { state: "declined", rev: "3", reason: "would drop the fallback path" },
				}),
			],
		});
		const page = await openReview(browser, local.url);
		try {
			const chip = "#review-notes .bf-notes__card .bf-note__intent, #review-notes .bf-note__intent";
			await page.waitForSelector(chip, { timeout: REVIEW_PAINT_MS });
			expect(await page.textContent(chip)).toBe("REFINE \u00b7 this section");
			expect(await page.textContent(".bf-note__outcome")).toBe("declined in rev 3: would drop the fallback path");
			// The state is on the card as a fact, so a rule can paint it and a reader can find it.
			expect(await page.$$eval('#review-notes .bf-note[data-outcome="declined"]', (nodes) => nodes.length)).toBe(1);
		} finally {
			await local.close();
		}
	});

	test("an answered ask prints the words it was answered with, and its own state", async () => {
		// An ask returns words (doc/notes.ts's key says so), and they land in the outcome's reason: the
		// card is the only place a reader meets them, so the state alone would be a promise kept nowhere.
		const local = await mountReview({
			...REVIEW_PAGE,
			notes: [
				reviewNote(3, "is the burst 10/s?", {
					intent: "ask",
					outcome: { state: "answered", rev: "4", reason: "ten tokens, the burst case" },
				}),
			],
		});
		const page = await openReview(browser, local.url);
		try {
			await page.waitForSelector(".bf-note__outcome", { timeout: REVIEW_PAINT_MS });
			expect(await page.textContent(".bf-note__intent")).toBe("ASK");
			expect(await page.textContent(".bf-note__outcome")).toBe("answered in rev 4: ten tokens, the burst case");
			expect(await page.$$eval('#review-notes .bf-note[data-outcome="answered"]', (nodes) => nodes.length)).toBe(1);
		} finally {
			await local.close();
		}
	});

	test("an applied note states the revision it came back in, and a plain note states nothing", async () => {
		const local = await mountReview({
			...REVIEW_PAGE,
			notes: [
				reviewNote(3, "name the ceiling", {
					intent: "refine",
					scope: "block",
					outcome: { state: "applied", rev: "3" },
				}),
				reviewNote(3, "and say what it answers with"),
			],
		});
		const page = await openReview(browser, local.url);
		try {
			await page.waitForSelector(".bf-note__outcome", { timeout: REVIEW_PAINT_MS });
			expect(await page.textContent(".bf-note__outcome")).toBe("applied in rev 3");
			// The header said who wrote it: a plain note carries no intent chip and no outcome line.
			expect(await page.$$eval("#review-notes .bf-comment", (nodes) => nodes.length)).toBe(2);
			expect(await page.$$eval("#review-notes .bf-note__outcome", (nodes) => nodes.length)).toBe(1);
			expect(await page.$$eval("#review-notes .bf-note__intent", (nodes) => nodes.length)).toBe(1);
		} finally {
			await local.close();
		}
	});
});
