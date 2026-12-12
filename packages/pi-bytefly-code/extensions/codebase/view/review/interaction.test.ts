/**
 * The review page's reading, in a browser: the cursor, the rail, and the place a reload restores.
 *
 * Each is a DOM fact after an interaction — a row picked, the rail's `aria-current` following the
 * scroll, a hash written back — which is exactly what a string assertion cannot see. What a write
 * does to this page is `writes.test.ts`; the fixture and its waits are
 * `test/helpers/review-browser.ts`.
 *
 * No case sleeps. A fixed wait asserts that this machine was fast enough, which is what reddened
 * a gate under load (#711), so each case waits on the state its assertion reads — a scroll's
 * geometry, the spy's `aria-current`, a restored hash — with `REVIEW_PAINT_MS` as its budget.
 * Those predicates are functions and not strings: the page answers with `script-src 'self'`, and
 * a string predicate is evaluated, which that policy refuses (#764).
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "playwright-core";
import { launchBrowser, type TestBrowser } from "../../../../../../test/helpers/browser.ts";
import {
	CASE_MS,
	REVIEW_CHROME,
	REVIEW_PAINT_MS,
	startComment,
	type ReviewDom,
	type ReviewPageFixture,
	type SnapshotOptions,
	withReviewPage,
} from "../../../../../../test/helpers/review-browser.ts";

const gated = REVIEW_CHROME === undefined ? describe.skip : describe;

gated("the review page's reading", () => {
	let browser: TestBrowser;

	beforeAll(async () => {
		browser = await launchBrowser(REVIEW_CHROME);
	}, 30_000);

	afterAll(async () => {
		await browser?.close();
	}, 30_000);

	/** The one launch, and the fixture-and-page ownership, the helper keeps for each suite. */
	const withPage = (
		run: (page: Page, fixture: ReviewPageFixture) => Promise<void>,
		options: SnapshotOptions = {},
	): Promise<void> => withReviewPage(browser, run, options);

	test(
		"a rail click moves the file without selecting a line",
		async () => {
			await withPage(
				async (page) => {
					await page.locator(".cb-rail-row").nth(1).click();
					expect(await page.locator("[data-picked='true']").count()).toBe(0);
					expect(await page.locator("#rv-selbar").getAttribute("data-open")).toBe("false");
					expect(await page.locator(".cb-rail-row").nth(1).getAttribute("aria-current")).toBe("true");
					expect((await page.evaluate("location.hash")) as string).toBe("#rv-file-1");
				},
				{ second: true },
			);
		},
		CASE_MS,
	);

	test(
		"j puts the cursor on the first line the diff shows, not line 1",
		async () => {
			await withPage(
				async (page) => {
					await page.keyboard.press("j");
					expect(await page.locator("[data-picked='true']").count()).toBe(1);
					expect(await page.locator("#rv-selbar-ref").textContent()).toBe("a.ts:17");
					expect((await page.evaluate("document.activeElement.className")) as string).toContain("bf-diff-line");
				},
				{ start: 17 },
			);
		},
		CASE_MS,
	);

	test(
		"the arrows move the cursor, and a move crosses into the next visible file",
		async () => {
			await withPage(
				async (page) => {
					await page.keyboard.press("j");
					expect(await page.locator("#rv-selbar-ref").textContent()).toBe("a.ts:17");
					await page.keyboard.press("ArrowDown");
					expect(await page.locator("#rv-selbar-ref").textContent()).toBe("a.ts:18");
					await page.keyboard.press("j");
					expect(await page.locator("#rv-selbar-ref").textContent()).toBe("a.ts:19");
					await page.keyboard.press("j");
					expect(await page.locator("#rv-selbar-ref").textContent()).toBe("b.ts:40");
					expect(await page.locator(".cb-rail-row").nth(1).getAttribute("aria-current")).toBe("true");
				},
				{ start: 17, second: true },
			);
		},
		CASE_MS,
	);

	test(
		"Enter and c comment at the cursor",
		async () => {
			await withPage(
				async (page) => {
					await page.keyboard.press("j");
					await page.keyboard.press("Enter");
					expect(await page.locator(".rv-compose__head").textContent()).toContain("a.ts:17");
					await page.keyboard.press("Escape");
					expect(await page.locator(".rv-compose__area").count()).toBe(0);
					await page.keyboard.press("c");
					expect(await page.locator(".rv-compose__head").textContent()).toContain("a.ts:17");
				},
				{ start: 17 },
			);
		},
		CASE_MS,
	);

	test(
		"m marks the current file, and its box names it",
		async () => {
			await withPage(
				async (page) => {
					await page.keyboard.press("j");
					await page.keyboard.press("m");
					await page.waitForSelector('.cb-rail-row[data-state="reviewed"]', { timeout: REVIEW_PAINT_MS });
					expect(await page.locator("[data-reviewed='a.ts']").isChecked()).toBe(true);
					expect(await page.locator("[data-reviewed='a.ts']").getAttribute("aria-label")).toBe("Mark a.ts reviewed");
				},
				{ start: 17 },
			);
		},
		CASE_MS,
	);

	test(
		"the rail marks the file in view while scrolling",
		async () => {
			await withPage(
				async (page) => {
					await page.evaluate('document.querySelectorAll(".rv-file")[1].scrollIntoView({ block: "start" })');
					// The spy repaints on a frame, and the mark it moves is the state this case reads.
					await page.waitForFunction(
						() => {
							const rail = (globalThis as unknown as ReviewDom).document.querySelectorAll(".cb-rail-row");
							return rail[1]?.getAttribute("aria-current") === "true";
						},
						undefined,
						{ timeout: REVIEW_PAINT_MS },
					);
					expect(await page.locator(".cb-rail-row").nth(1).getAttribute("aria-current")).toBe("true");
					expect(await page.locator(".cb-rail-row").nth(0).getAttribute("aria-current")).toBe("false");
				},
				{ second: true, lines: 60 },
			);
		},
		CASE_MS,
	);

	test(
		"a key move brings the rail's current row into view",
		async () => {
			await withPage(
				async (page, fixture) => {
					// Start at the second line of f22.ts; two moves cross into f23.ts.
					await page.goto(`${fixture.url}#rv-file-21:840`, { waitUntil: "networkidle" });
					// A hash-only navigation does not reload; the place is restored by a load.
					await page.reload({ waitUntil: "networkidle" });
					await page.keyboard.press("j");
					await page.keyboard.press("j");
					await page.keyboard.press("j");
					// The third move is the one that crosses into f23.ts; the rail follows the place.
					await page.waitForFunction(
						() =>
							(globalThis as unknown as ReviewDom).document
								.querySelector('.cb-rail-row[aria-current="true"]')
								?.getAttribute("data-path") === "f23.ts",
						undefined,
						{ timeout: REVIEW_PAINT_MS },
					);
					// The box that clips the rail, not the one the client used to scroll: `.rv-side-scroll`
					// spans the whole list, so a row is "inside" it at any scroll. `.bf-rail__list` is the
					// shell's scroll box, and its rect is the band a reader can actually see.
					const row = (await page.evaluate(`(function () {
						var rail = Array.prototype.filter.call(document.querySelectorAll(".cb-rail-row"), function (r) {
							return r.getAttribute("aria-current") === "true";
						})[0];
						var box = document.querySelector(".bf-rail__list");
						var bounds = box.getBoundingClientRect();
						var rect = rail.getBoundingClientRect();
						return {
							path: rail.getAttribute("data-path"),
							inside: rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1,
							scrolled: box.scrollTop > 0
						};
					})()`)) as { path: string; inside: boolean; scrolled: boolean };
					expect(row.path).toBe("f23.ts");
					expect(row.scrolled, "the rail's own box scrolls, rather than a box inside it").toBe(true);
					expect(row.inside, "the rail scrolled to its current row").toBe(true);
				},
				{ files: 24 },
			);
		},
		CASE_MS,
	);

	test(
		"a reload restores the cursor from the place",
		async () => {
			await withPage(
				async (page) => {
					await page.keyboard.press("j");
					expect(await page.locator("#rv-selbar-ref").textContent()).toBe("a.ts:17");
					await page.reload({ waitUntil: "networkidle" });
					expect(await page.locator("#rv-selbar-ref").textContent()).toBe("a.ts:17");
					expect(await page.locator("[data-picked='true']").count()).toBe(1);
				},
				{ start: 17 },
			);
		},
		CASE_MS,
	);

	test(
		"a hash naming a file the render dropped falls back to the first section",
		async () => {
			await withPage(
				async (page, fixture) => {
					await page.goto(`${fixture.url}#rv-file-9`, { waitUntil: "networkidle" });
					await page.reload({ waitUntil: "networkidle" });
					// The restore falls back to the first section and writes the hash as it does, so the
					// hash is the state the assertion reads.
					await page.waitForFunction(
						() => (globalThis as unknown as ReviewDom).location.hash === "#rv-file-0",
						undefined,
						{ timeout: REVIEW_PAINT_MS },
					);
					expect((await page.evaluate("location.hash")) as string).toBe("#rv-file-0");
					expect(await page.locator(".cb-rail-row").first().getAttribute("aria-current")).toBe("true");
				},
				{ start: 17 },
			);
		},
		CASE_MS,
	);

	/**
	 * A surviving row anchors to its new number, so the old column's number is never the ref — and the
	 * page says so instead of renaming the line under the pointer: the number the bar prints is the
	 * number marked, and the other column's title spells out both.
	 */
	test(
		"a click on the old number selects the row and the bar names the new one, marked",
		async () => {
			await withPage(
				async (page) => {
					const numbers = page.locator(".bf-diff-line--ctx").first().locator(".browse-diff-no");
					expect(await numbers.nth(0).textContent()).toBe("16");
					expect(await numbers.nth(1).textContent()).toBe("17");
					await numbers.nth(0).click();
					expect(await page.locator("#rv-selbar-ref").textContent()).toBe("a.ts:17");
					const marked = page.locator('[data-anchor="true"]');
					expect(await marked.count()).toBe(1);
					expect(await marked.textContent()).toBe("17");
					const title = await numbers.nth(0).getAttribute("title");
					expect(title).toContain("old line 16");
					expect(title).toContain("new line 17");
					// A press on the new number moves the mark; it never leaves two on the page.
					await numbers.nth(1).click();
					expect(await page.locator("#rv-selbar-ref").textContent()).toBe("a.ts:17");
					expect(await page.locator('[data-anchor="true"]').count()).toBe(1);
					expect(await numbers.nth(1).getAttribute("data-anchor")).toBe("true");
				},
				{ start: 16, skew: 1 },
			);
		},
		CASE_MS,
	);

	test(
		"a removed row anchors to its old number, and the bar says so",
		async () => {
			await withPage(
				async (page) => {
					const numbers = page.locator(".bf-diff-line--del").first().locator(".browse-diff-no");
					await numbers.nth(0).click();
					expect(await page.locator("#rv-selbar-ref").textContent()).toBe("a.ts:17 (old)");
					expect(await page.locator('[data-anchor="true"]').count()).toBe(1);
					expect(await numbers.nth(0).getAttribute("data-anchor")).toBe("true");
					// The row keeps one number, so there is no other column to explain.
					expect(await numbers.nth(1).textContent()).toBe("");
					expect(await numbers.nth(1).getAttribute("title")).toBeNull();
				},
				{ start: 17, paired: true },
			);
		},
		CASE_MS,
	);

	/**
	 * The sheet's first row is `?`, so the key is the page's to answer: the kit's dialog script wires
	 * only its button's click. Escape is the sheet's own layer, captured by that same script.
	 */
	test(
		"? opens the shortcut sheet, and Escape closes it",
		async () => {
			await withPage(async (page) => {
				await page.keyboard.type("?");
				await page.locator("#keys-dialog").waitFor({ state: "visible", timeout: REVIEW_PAINT_MS });
				await page.keyboard.press("Escape");
				await page.locator("#keys-dialog").waitFor({ state: "hidden", timeout: REVIEW_PAINT_MS });
			});
		},
		CASE_MS,
	);

	/**
	 * A dialog owns the keyboard. On the send dialog the focus sits on a button, and `typing()` only
	 * guards fields, so nothing but this handler stops `m` from writing, `c` from opening a composer
	 * behind the scrim and taking its focus, or `j` from moving the place under the reader.
	 *
	 * The proof is a pair: the place does not move under the dialog, and the same key moves it once
	 * the dialog is closed — so the silence is the layer's, not a key that stopped working.
	 */
	test(
		"the send dialog owns the keyboard: m, c and j act on nothing behind it",
		async () => {
			await withPage(
				async (page) => {
					// A comment to send is the dialog's precondition: Send flushes the composer and opens.
					await startComment(page, "is this ceiling right?");
					await page.locator("#rv-send").click();
					await page.locator("#rv-send-dialog").waitFor({ state: "visible", timeout: REVIEW_PAINT_MS });
					expect((await page.evaluate("document.activeElement.id")) as string).toBe("rv-send-confirm");
					const hash = (await page.evaluate("location.hash")) as string;
					const picked = await page.locator("[data-picked='true']").count();
					await page.keyboard.press("m");
					await page.keyboard.press("c");
					await page.keyboard.press("j");
					// Nothing behind the scrim moved while it was open.
					expect((await page.evaluate("location.hash")) as string).toBe(hash);
					expect(await page.locator("[data-picked='true']").count()).toBe(picked);
					expect((await page.evaluate("document.activeElement.id")) as string).toBe("rv-send-confirm");
					// The dialog closes on the kit's own Escape, and then the same key does move: the place
					// crosses into b.ts, which is what makes the silence above the layer's and not the key's.
					await page.keyboard.press("Escape");
					await page.locator("#rv-send-dialog").waitFor({ state: "hidden", timeout: REVIEW_PAINT_MS });
					await page.keyboard.press("j");
					await page.waitForFunction(
						() =>
							(
								globalThis as unknown as {
									document: {
										getElementById(id: string): { textContent: string | null } | null;
									};
								}
							).document.getElementById("rv-selbar-ref")?.textContent === "b.ts:40",
						undefined,
						{ timeout: REVIEW_PAINT_MS },
					);
					// The key that would have marked the file wrote nothing, and the one that would have
					// commented opened no box: both had the whole dialog to land in.
					expect(await page.locator("[data-reviewed='a.ts']").isChecked()).toBe(false);
					expect(await page.locator(".rv-compose").count()).toBe(0);
				},
				{ second: true },
			);
		},
		CASE_MS,
	);
});
