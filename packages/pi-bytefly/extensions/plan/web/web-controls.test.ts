/**
 * The review's controls: what they say, how big they are, how they sit beside each other, and
 * where focus goes.
 *
 * Every rail button used to say "Comment on this block", the count was an unlabelled number,
 * the card actions were 20px high, and a write left the tab stop on the block's control. These
 * cases drive the shipped page: each + names its block, the badge names its count, the thread
 * reads as a list, the targets meet 24px, and add/edit/resolve/delete put focus on the card
 * that changed (or the block's control once the thread is empty).
 *
 * Where the machine has no browser the suite skips, naming `PI_CHROME`, so `bun run check`
 * stays green there.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "playwright-core";
import { type TestBrowser } from "../../../../../test/helpers/browser.ts";
import {
	type Doc,
	mountReview,
	openReview,
	REVIEW_CHROME,
	REVIEW_PAGE,
	REVIEW_PAINT_MS,
	launchReviewBrowser,
	reviewNote,
} from "../../../../../test/helpers/plan-browser.ts";
import { reviewPage, shippedRenderOutline } from "../../../../../test/helpers/fixtures/plan-web.ts";
import type { ClientNode } from "@gavin-hu/pi-bytefly/lib/surface/page/client/dom.ts";
import { renderFacts } from "./web-outline.ts";

let browser: TestBrowser;

/** The card a write's focus hint should have landed on, by its text. */
async function focusedCard(page: Page): Promise<string> {
	return page.$eval(".bf-comment:focus", (node) => node.textContent ?? "");
}

describe.skipIf(REVIEW_CHROME === undefined)("the review's controls", () => {
	beforeAll(async () => {
		browser = await launchReviewBrowser();
	}, 30_000);

	afterAll(async () => {
		await browser?.close();
	}, 30_000);

	test("names each control by its block, and the count by its number", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			const labels = await page.$$eval(".bf-block__add", (nodes) =>
				nodes.map((node) => node.getAttribute("aria-label")),
			);
			// The H1 carries no control: a note is filed under a section, and the title has none.
			expect(labels).toEqual([
				"Note on \u201cStart with the token bucket.\u201d",
				"Note on \u201cRollout\u201d",
				"Note on \u201cShip behind a flag.\u201d",
			]);
			const badge = await page.$eval(".bf-block__count", (node) => ({
				role: node.getAttribute("role"),
				label: node.getAttribute("aria-label"),
				text: node.textContent,
			}));
			expect(badge).toEqual({ role: "img", label: "1 note", text: "1" });
		} finally {
			await local.close();
		}
	});

	test("meets 24px on the rail and the card actions", async () => {
		const local = await mountReview({ ...REVIEW_PAGE, notes: [reviewNote(1, "mine")] });
		const page = await openReview(browser, local.url);
		try {
			const add = await page.$eval(".bf-block__add", (node) => {
				const box = node.getBoundingClientRect();
				return { width: Math.round(box.width), height: Math.round(box.height) };
			});
			expect(add.width).toBeGreaterThanOrEqual(24);
			expect(add.height).toBeGreaterThanOrEqual(24);
			const actions = await page.$$eval(".bf-comment__actions .bf-btn", (nodes) =>
				nodes.map((node) => Math.round(node.getBoundingClientRect().height)),
			);
			expect(actions.length).toBe(3);
			for (const height of actions) expect(height).toBeGreaterThanOrEqual(24);
		} finally {
			await local.close();
		}
	});

	test("spaces the header's actions evenly, the pair in a group included", async () => {
		// The row's gap sits between flex items, so every pair of actions is 8px apart.
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			const gaps = await page.$$eval("#approve, #refine, #save, #cancel", (nodes) =>
				nodes.slice(1).map((node, index) => {
					const before = nodes[index]?.getBoundingClientRect();
					return before ? Math.round(node.getBoundingClientRect().left - before.right) : null;
				}),
			);
			// Four verbs, one ladder: run it, change it, send these notes, go back (#1685).
			expect(gaps).toEqual([8, 8, 8]);
		} finally {
			await local.close();
		}
	});

	test("reads a thread as a list of its cards", async () => {
		const local = await mountReview({
			...REVIEW_PAGE,
			notes: [reviewNote(1, "first"), reviewNote(1, "second")],
		});
		const page = await openReview(browser, local.url);
		try {
			const thread = await page.$eval('.bf-comments[data-line="1"]', (node) => ({
				role: node.getAttribute("role"),
				label: node.getAttribute("aria-label"),
			}));
			expect(thread).toEqual({
				role: "list",
				label: "2 notes on \u201cStart with the token bucket.\u201d",
			});
			const cards = await page.$$eval('.bf-comments[data-line="1"] .bf-comment', (nodes) =>
				nodes.map((node) => ({ role: node.getAttribute("role"), tabindex: node.getAttribute("tabindex") })),
			);
			expect(cards).toEqual([
				{ role: "listitem", tabindex: "-1" },
				{ role: "listitem", tabindex: "-1" },
			]);
		} finally {
			await local.close();
		}
	});

	test("focuses the new comment after an add", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			await page.click('#plan .bf-block[data-line="1"] .bf-block__add');
			await page.fill(".bf-composer textarea", "a committed note");
			await page.keyboard.press("Enter");
			await page.waitForFunction(
				() => (globalThis as unknown as { document: Doc }).document.querySelector(".bf-composer") === null,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await focusedCard(page)).toContain("a committed note");
		} finally {
			await local.close();
		}
	});

	test("offers a viewer no action on somebody else's note", async () => {
		const local = await mountReview({
			...REVIEW_PAGE,
			role: "viewer",
			canApprove: false,
			notes: [reviewNote(1, "hers")],
		});
		const page = await openReview(browser, local.url);
		try {
			expect(await page.$$eval(".bf-comment__actions", (nodes) => nodes.length)).toBe(0);
		} finally {
			await local.close();
		}
	});

	test("keeps focus on the card after Resolve and after an edit", async () => {
		const local = await mountReview({ ...REVIEW_PAGE, notes: [reviewNote(1, "mine to settle")] });
		const page = await openReview(browser, local.url);
		try {
			await page.click(".bf-comment__actions button:nth-of-type(1)");
			expect(await page.$eval(".bf-comment--resolved", (node) => node.className)).toContain("bf-comment--resolved");
			expect(await focusedCard(page)).toContain("mine to settle");

			// Edit the settled note and save: the same card keeps the tab stop.
			await page.click(".bf-comment__actions button:nth-of-type(2)");
			await page.fill(".bf-comment textarea", "edited note");
			await page.click(".bf-comment__row .bf-btn--primary");
			expect(await focusedCard(page)).toContain("edited note");
		} finally {
			await local.close();
		}
	});

	test("focuses the next card after a delete, and the block's control when the thread empties", async () => {
		const local = await mountReview({
			...REVIEW_PAGE,
			notes: [reviewNote(1, "first"), reviewNote(1, "second")],
		});
		const page = await openReview(browser, local.url);
		try {
			const del = ".bf-comment__actions button:nth-of-type(3)";
			await page.click(`.bf-comments[data-line="1"] .bf-comment:nth-child(1) ${del}`);
			expect(await focusedCard(page)).toContain("second");

			await page.click(`.bf-comments[data-line="1"] .bf-comment:nth-child(1) ${del}`);
			expect(await page.$$eval('.bf-comments[data-line="1"] .bf-comment', (nodes) => nodes.length)).toBe(0);
			expect(await page.$$eval('#plan .bf-block[data-line="1"] .bf-block__add:focus', (nodes) => nodes.length)).toBe(1);
		} finally {
			await local.close();
		}
	});

	test("draws the row's four doors in one ladder, and the dialog a refine opens", () => {
		// One ladder, strongest disposition first: run it, change it, send these notes, go back (#1685).
		const html = reviewPage();
		const at = (id: string) => html.indexOf(`id="${id}"`);
		expect(at("approve")).toBeLessThan(at("refine"));
		expect(at("refine")).toBeLessThan(at("save"));
		expect(html).toContain('id="refine-dialog"');
		expect(html).toContain('id="refine-text"');
		// A viewer writes nothing, so it gets neither the verb nor the dialog.
		const viewer = reviewPage({ role: "viewer", canApprove: false });
		expect(viewer).not.toContain('id="refine"');
		expect(viewer).not.toContain('id="refine-dialog"');
	});

	test("opens the refine dialog from its verb, and keeps nothing on Cancel", async () => {
		// The page's fourth door: a direction is the round's own words, so it is a dialog rather than
		// the composer — no block, no kind row, no card in the notes column, and nothing kept (§1685).
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			const before = await page.$$eval("#review-notes .bf-comment", (nodes) => nodes.length);
			await page.click("#refine");
			await page.waitForSelector("#refine-dialog:not([hidden])", { timeout: REVIEW_PAINT_MS });
			// It is the page's own modal: the field is inside it, and no composer opened beside it.
			expect(await page.$$eval("#refine-dialog .bf-dialog__body textarea", (nodes) => nodes.length)).toBe(1);
			expect(await page.$$eval(".bf-composer", (nodes) => nodes.length)).toBe(0);
			await page.fill("#refine-text", "tighten the verification");
			await page.click("#refine-cancel");
			expect(await page.$eval("#refine-dialog", (node) => node.hasAttribute("hidden"))).toBe(true);
			// Cancel is not a save: no note was added, and the field is empty for the next opening.
			expect(await page.$$eval("#review-notes .bf-comment", (nodes) => nodes.length)).toBe(before);
			await page.click("#refine");
			await page.waitForSelector("#refine-dialog:not([hidden])", { timeout: REVIEW_PAINT_MS });
			expect(await page.inputValue("#refine-text")).toBe("");
		} finally {
			await local.close();
		}
	});
});

describe("the rail's numbers", () => {
	/** The page's document, as a fragment that paints through it reaches its nodes: none of its own. */
	const stubDocument = () => {
		const scope = globalThis as unknown as { document?: unknown };
		const before = scope.document;
		scope.document = { getElementById: () => null, querySelectorAll: () => [] };
		return () => {
			scope.document = before;
		};
	};

	test("says what a row's size counts, and what its count counts", () => {
		// A link's name is the section and its facts. Two bare numbers read "Context 7 1", which names
		// neither, so each span is an image with its own sentence (#1723).
		const dom = shippedRenderOutline();
		const list = dom.build("ul");
		const entries = [{ id: "s-2", level: 2, line: 2, text: "Context", size: 4 }];
		const counters = dom.renderOutline(list as unknown as ClientNode, entries);
		const row = list.children[0]?.children[0];
		const span = (className: string) => row?.children.find((child) => child.className === className);
		expect(span("review-outline__size")?.getAttribute("role")).toBe("img");
		expect(span("review-outline__size")?.getAttribute("aria-label")).toBe("4 blocks");

		// The count is drawn empty and named as the facts fill it, because the number and its subject
		// are one fact: the rail cannot print one without the other.
		const restore = stubDocument();
		try {
			renderFacts([{ line: 2 }], counters, entries);
		} finally {
			restore();
		}
		expect(span("review-outline__count")?.textContent).toBe("1");
		expect(span("review-outline__count")?.getAttribute("role")).toBe("img");
		expect(span("review-outline__count")?.getAttribute("aria-label")).toBe("1 note");
	});
});
