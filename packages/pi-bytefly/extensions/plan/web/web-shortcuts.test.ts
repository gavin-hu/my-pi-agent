/**
 * The review's deliberate endings, and the shortcut switch that makes a stray key harmless.
 *
 * Save and Back to Pi used to run on one click or one letter, and the approval dialog
 * let `s` and `?` act behind it. These cases drive the shipped page: a dirty review asks
 * first and Keep reviewing leaves it whole, a clean one acts directly, a modal swallows the
 * content keys, and the `?` sheet's Keyboard shortcuts row persists off across a reload while
 * the buttons and `?` keep working.
 *
 * Where the machine has no browser the suite skips, naming `PI_CHROME`, so `bun run check`
 * stays green there.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "playwright-core";
import { CASE_BUDGET_MS } from "../../../../../test/helpers/budget.ts";
import { type TestBrowser } from "../../../../../test/helpers/browser.ts";
import {
	type Doc,
	mountReview,
	openReview,
	REVIEW_CHROME,
	REVIEW_PAGE,
	REVIEW_PAINT_MS,
	launchReviewBrowser,
} from "../../../../../test/helpers/plan-browser.ts";

let browser: TestBrowser;

/** Wait until the status line reads something matching `pattern`. */
async function awaitStatus(page: Page, pattern: RegExp): Promise<void> {
	await page.waitForFunction(
		(source) => {
			const text = (globalThis as unknown as { document: Doc }).document.querySelector("#status")?.textContent ?? "";
			return new RegExp(source).test(text);
		},
		pattern.source,
		{ timeout: REVIEW_PAINT_MS },
	);
}

/**
 * Wait until a parking door says its own outcome.
 *
 * A save that lands confirms on the control that was pressed — the tick is the door's word, and the
 * line a reader reads for a state stays empty, because a success is not a state (#1739).
 */
async function awaitDoor(page: Page, selector: string): Promise<void> {
	await page.waitForFunction(
		(target) => {
			const word = (globalThis as unknown as { document: Doc }).document.querySelector(`${target} .review-door__word`);
			return word !== null && /\u2713/.test(word.textContent ?? "");
		},
		selector,
		{ timeout: REVIEW_PAINT_MS },
	);
}

/** Add one comment on block 1, which leaves the review's tab dirty. */
async function addComment(page: Page): Promise<void> {
	await page.click('#plan .bf-block[data-line="1"] .bf-block__add');
	await page.fill(".bf-composer textarea", "a note");
	await page.click(".bf-composer .bf-btn--primary");
	await page.waitForFunction(
		() => (globalThis as unknown as { document: Doc }).document.querySelector(".bf-composer") === null,
		undefined,
		{ timeout: REVIEW_PAINT_MS },
	);
}

/** The chip's turn mark, as the browser draws it: the kit's ring, on or off. */
function ring(page: Page): Promise<{ animation: string; on: boolean }> {
	return page.$eval(".bf-live .bf-spin", (node) => {
		const view = globalThis as unknown as {
			getComputedStyle(n: unknown): { animationName: string };
		};
		return {
			animation: view.getComputedStyle(node).animationName,
			on: node.classList.contains("bf-spin--on"),
		};
	});
}

describe.skipIf(REVIEW_CHROME === undefined)("the review's deliberate endings", () => {
	beforeAll(async () => {
		browser = await launchReviewBrowser();
	}, 30_000);

	afterAll(async () => {
		await browser?.close();
	}, 30_000);

	test("Save asks first while a comment is unsaved, and Keep reviewing keeps it", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			await addComment(page);
			await page.click("#save");
			expect(await page.isVisible("#confirm-dialog")).toBe(true);
			expect(await page.textContent("#confirm-title")).toBe("Save and send?");

			// Keep reviewing is the dialog's first control and the safe default: the review
			// stays, and the comment with it.
			await page.click("#confirm-cancel");
			expect(await page.isVisible("#confirm-dialog")).toBe(false);
			expect(await page.$eval("#plan", (node) => node.isConnected)).toBe(true);
			expect(await page.textContent("#comment-total")).toBe("2");

			await page.click("#save");
			await page.click("#confirm-accept");
			await awaitDoor(page, "#save");
			expect(await page.textContent("#status")).toBe("");
			// The page does not leave: it stays for the revision the model writes next.
			expect(await page.textContent("#review-state")).toContain("with Pi");
		} finally {
			await local.close();
		}
	});

	test("a parked page keeps one door and its ring, and the revision hands every verb back", async () => {
		// The turn as a reader meets it (#1738): the ask answers, the page waits with Back alone while the
		// kit's ring turns, and the revision that lands hands the four verbs back — with the revision they
		// post, not the one before it, which is why the frame alone cannot release them.
		let landed = false;
		const revised = { ...REVIEW_PAGE, round: 1, rev: "rev-2" };
		const local = await mountReview(() => (landed ? revised : REVIEW_PAGE), {
			save: async () => {
				landed = true;
				return { ok: true, rev: "rev-1" };
			},
		});
		const page = await openReview(browser, local.url);
		try {
			await addComment(page);
			await page.click("#save");
			await page.click("#confirm-accept");
			await awaitDoor(page, "#save");
			expect(await page.textContent("#status")).toBe("");
			expect(await page.textContent("#review-state")).toContain("with Pi");
			// Parked: the round is Pi's, so the three dispositions are off, Back is the reader's one door,
			// and the chip's mark is the kit's ring, turning.
			expect(await page.isDisabled("#approve")).toBe(true);
			expect(await page.isDisabled("#refine")).toBe(true);
			expect(await page.isDisabled("#save")).toBe(true);
			expect(await page.isDisabled("#cancel")).toBe(false);
			// The harness's tabs are a reduced-motion reader (test/helpers/browser.ts), so the ring is the
			// static one: the arc closed into a ring, which states the turn without moving. The turning
			// branch is the sheet's, held in the kit's own suite.
			expect(await ring(page)).toEqual({ animation: "none", on: true });

			// The revision arrives: the frame names the round it moved to, and the island the revision the
			// verbs will post.
			local.push("plan", { round: 1, rev: "rev-2" });
			await awaitStatus(page, /The revision is here/);
			expect(await page.isDisabled("#approve")).toBe(false);
			expect(await page.isDisabled("#refine")).toBe(false);
			expect(await page.isDisabled("#save")).toBe(false);
			// A review again: the ring is off and the chip is the stream's.
			expect(await ring(page)).toEqual({ animation: "none", on: false });

			// And Approve reaches its own dialog instead of refusing silently.
			await page.click("#approve");
			expect(await page.isVisible("#approve-dialog")).toBe(true);
		} finally {
			await local.close();
		}
	});

	test("Back to Pi asks first, and leaving discards the tab's draft", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			await addComment(page);
			await page.click("#cancel");
			expect(await page.textContent("#confirm-title")).toBe("Leave without saving?");
			await page.click("#confirm-cancel");
			expect(await page.$eval("#plan", (node) => node.isConnected)).toBe(true);

			await page.click("#cancel");
			await page.click("#confirm-accept");
			await awaitStatus(page, /Closed/);
			const draft = await page.evaluate(() =>
				(globalThis as unknown as { sessionStorage: { getItem(key: string): string | null } }).sessionStorage.getItem(
					"bf-review-draft",
				),
			);
			expect(draft).toBeNull();
		} finally {
			await local.close();
		}
	});

	test("Escape opens the same prompt while comments are unsaved", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			await addComment(page);
			await page.keyboard.press("Escape");
			expect(await page.isVisible("#confirm-dialog")).toBe(true);
			expect(await page.textContent("#confirm-title")).toBe("Leave without saving?");
			await page.click("#confirm-cancel");
			expect(await page.$eval("#plan", (node) => node.isConnected)).toBe(true);
		} finally {
			await local.close();
		}
	});

	test("a clean review saves without asking", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			await page.click("#save");
			expect(await page.isVisible("#confirm-dialog")).toBe(false);
			await awaitDoor(page, "#save");
			expect(await page.textContent("#status")).toBe("");
			expect(await page.textContent("#review-state")).toContain("with Pi");
		} finally {
			await local.close();
		}
	});

	test("a modal owns the keyboard, including ?", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			await addComment(page);
			await page.click("#save");
			expect(await page.isVisible("#confirm-dialog")).toBe(true);
			// The sheet must not open behind a dialog, and no content key may act there.
			await page.keyboard.press("?");
			expect(await page.isVisible("#keys-dialog")).toBe(false);
			await page.keyboard.press("c");
			expect(await page.$$eval(".bf-composer", (nodes) => nodes.length)).toBe(0);
			await page.click("#confirm-cancel");

			// The approval dialog is modal in the same way.
			await page.keyboard.press("a");
			expect(await page.isVisible("#approve-dialog")).toBe(true);
			await page.keyboard.press("?");
			expect(await page.isVisible("#keys-dialog")).toBe(false);
			await page.click("#approve-cancel");
		} finally {
			await local.close();
		}
	});

	test("the shortcut toggle turns the content keys off and survives a reload", async () => {
		const local = await mountReview(REVIEW_PAGE);
		const page = await openReview(browser, local.url);
		try {
			await page.click("#keys-open");
			await page.uncheck("#shortcuts-toggle");
			expect(await page.textContent("#status")).toContain("Keyboard shortcuts off.");
			await page.click("#keys-close");
			// The sheet's own list is the page's one copy of the keymap, so "off" reads on it.
			expect(
				await page.$eval("#keys-dialog .bf-keys", (node) => (node as unknown as { className: string }).className),
			).toContain("bf-keys--off");

			// No content key acts, and the buttons stop advertising one.
			await page.keyboard.press("a");
			expect(await page.isVisible("#approve-dialog")).toBe(false);
			await page.keyboard.press("c");
			expect(await page.$$eval(".bf-composer", (nodes) => nodes.length)).toBe(0);
			expect(await page.$eval("#approve", (node) => node.getAttribute("aria-keyshortcuts"))).toBeNull();

			// `?` still opens the sheet that turns them back on.
			await page.keyboard.press("?");
			expect(await page.isVisible("#keys-dialog")).toBe(true);
			expect(await page.$eval("#shortcuts-toggle", (node) => (node as unknown as { checked: boolean }).checked)).toBe(
				false,
			);

			await page.reload({ waitUntil: "load" });
			await page.waitForSelector("#plan .bf-block", { timeout: REVIEW_PAINT_MS });
			expect(
				await page.$eval("#keys-dialog .bf-keys", (node) => (node as unknown as { className: string }).className),
			).toContain("bf-keys--off");
			await page.click("#keys-open");
			expect(await page.$eval("#shortcuts-toggle", (node) => (node as unknown as { checked: boolean }).checked)).toBe(
				false,
			);
			await page.check("#shortcuts-toggle");
			await page.click("#keys-close");
			await page.keyboard.press("a");
			expect(await page.isVisible("#approve-dialog")).toBe(true);
		} finally {
			await local.close();
		}
	});

	test(
		"the door's confirmation expires, and the page's own word comes back",
		async () => {
			// A confirmation nobody asked for must not outlive its press: the tick is the door's for
			// DOOR_WORDS_MS and then the label is the page's again. The sentence it replaced stays in the
			// tooltip and the announce region, so the rev proof is still there after the word has gone (#1739).
			const local = await mountReview(REVIEW_PAGE);
			const page = await openReview(browser, local.url);
			try {
				await page.click("#save");
				await awaitDoor(page, "#save");
				expect(await page.$eval("#save", (node) => node.getAttribute("title"))).toContain("Filed into rev");
				expect(await page.textContent("#review-announce")).toContain("Filed into rev");
				// The chip carries the turn and the plan's count, never the tab's unsent notes.
				expect(await page.textContent("#review-state")).not.toContain("unsaved");
				await page.waitForFunction(
					() => {
						const word = (globalThis as unknown as { document: Doc }).document.querySelector(
							"#save .review-door__word",
						);
						return word !== null && !/\u2713/.test(word.textContent ?? "");
					},
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				expect(await page.textContent("#save .review-door__word")).toBe("Save feedback");
			} finally {
				await local.close();
			}
		},
		CASE_BUDGET_MS,
	);
});
