/**
 * Where a note lands, and what a save stores.
 *
 * The page's placement rules and the wire, kept apart from the composer's own suite: a note whose
 * words the plan no longer holds hangs on its section's heading, one whose section left the plan is
 * drawn in the orphan box, and a save replaces the plan's list with the page's — so a delete is a
 * delete and a settlement is a record.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	launchReviewBrowser,
	mountReview,
	openReview,
	postedNote,
	reviewNote,
	REVIEW_CHROME,
	REVIEW_PAGE,
	REVIEW_PAINT_MS,
} from "../../../../../test/helpers/plan-browser.ts";
import type { TestBrowser } from "../../../../../test/helpers/browser.ts";
import { pagePost, reviewSuite } from "../../../../../test/helpers/fixtures/plan-web.ts";

let browser: TestBrowser;
const { start } = reviewSuite();

beforeAll(async () => {
	browser = await launchReviewBrowser();
}, 30_000);
afterAll(async () => {
	await browser?.close();
}, 30_000);

describe.skipIf(REVIEW_CHROME === undefined)("the note a save stores", () => {
	test("draws a note under the heading its section opens on, quote and all", async () => {
		// The plan no longer holds the words where the reader saw them: the island places the note on
		// the section's heading, and the card still says what it was about.
		const local = await mountReview({
			...REVIEW_PAGE,
			notes: [reviewNote(3, "needs a rollback step", { quote: "Ship behind a flag." })],
		});
		const page = await openReview(browser, local.url);
		try {
			const body = '#review-notes .bf-comments[data-line="3"] .bf-comment__body';
			await page.waitForSelector(body, { timeout: REVIEW_PAINT_MS });
			expect(await page.textContent(body)).toBe("needs a rollback step");
			expect(await page.textContent(".bf-comment__quote")).toBe("\u201cShip behind a flag.\u201d");
		} finally {
			await local.close();
		}
	});

	test("draws a note whose section the plan lost in the box for notes nobody can place", async () => {
		const local = await mountReview({
			...REVIEW_PAGE,
			notes: [{ note: { at: "2026-12-09T10:00:00.000Z", section: "verification", text: "ten pass?" } }],
		});
		const page = await openReview(browser, local.url);
		try {
			const box = ".bf-comments--orphans .bf-comment__body";
			await page.waitForSelector(box, { timeout: REVIEW_PAINT_MS });
			expect(await page.textContent(box)).toBe("ten pass?");
			expect(await page.textContent(".bf-comments--orphans > p")).toContain("no longer has");
		} finally {
			await local.close();
		}
	});

	test("offers no control on a block above the first section, because a note names one", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			// The plan's own H1 carries no section, so it carries no `+`.
			expect(await page.$$eval('#plan .bf-block[data-line="0"] .bf-block__add', (nodes) => nodes.length)).toBe(0);
			expect(await page.$$eval('#plan .bf-block[data-line="1"] .bf-block__add', (nodes) => nodes.length)).toBe(1);
		} finally {
			await local.close();
		}
	});

	test("saves the list it holds, so the plan's notes are that list and no other", async () => {
		// One save, one list: the store replaces what the plan carries with what the page posted, which
		// is what makes a delete a delete. The replacement itself is `plan-note.test.ts`'s case; here it
		// is the wire — a note the page names and one it does not are both decided by the same list.
		const session = await start("# Plan\n\n## Context\n\nA paragraph.\n");
		const kept = postedNote("context", "keep this");
		const response = await pagePost(session, "/api/feedback", { notes: [kept] });
		expect(response.status).toBe(200);
		const result = await session.done;
		expect(result.status).toBe("saved");
		if (result.status !== "saved") return;
		expect(result.notes).toEqual([kept]);
		expect(result.plan.content).toContain("keep this");
	});

	test("settles a note, and the settlement is what a save stores", async () => {
		const session = await start("# Plan\n\n## Context\n\nA paragraph.\n");
		const settled = postedNote("context", "answered", { resolved: true });
		await pagePost(session, "/api/feedback", { notes: [settled] });
		const result = await session.done;
		expect(result.status).toBe("saved");
		if (result.status !== "saved") return;
		expect(result.notes[0]?.resolved).toBe(true);
		expect(result.plan.content).toContain('"resolved": true');
	});
});
