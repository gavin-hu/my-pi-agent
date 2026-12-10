/**
 * The file view's place, in a browser: the line the address names, and the trip back to it.
 *
 * Its own suite rather than four more cases in `file-chrome.test.ts`, which is three hundred lines
 * into a four-hundred-line bar: the chrome cases say the page draws its two controls, and these say
 * where the reader lands in it. One suite that answered both would be the bar's next split anyway.
 *
 * The first case is the design's own falsifier (`#1529`): a line is only landed on if the row is
 * *marked and in view*, and which box scrolls — the document or the panel — is the fact that decides
 * how the client is written, so it is measured at the desk width and at the phone's rather than
 * assumed. A mark left off-screen is the same as no mark at all.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { DiffLine } from "../../../../lib/surface/diff/parse.ts";
import { launchBrowser, type TestBrowser } from "../../../../test/helpers/browser.ts";
import {
	CASE_MS,
	REVIEW_CHROME,
	REVIEW_PAINT_MS,
	withFilePage,
	withReviewPage,
} from "../../../../test/helpers/review-browser.ts";

const gated = REVIEW_CHROME === undefined ? describe.skip : describe;

/** The line every case names: far enough down that it cannot be on the first screenful at any width. */
const LINE = 150;

/** A file long enough that line 150 is thousands of pixels down, so landing means scrolling. */
const LONG: DiffLine[] = Array.from({ length: 220 }, (_, index) => ({
	kind: "ctx" as const,
	text: `const line${index + 1} = ${index + 1};`,
	oldNo: index + 1,
	newNo: index + 1,
}));

gated("the file view's place", () => {
	let browser: TestBrowser;

	beforeAll(async () => {
		browser = await launchBrowser(REVIEW_CHROME);
	}, 30_000);

	afterAll(async () => {
		await browser?.close();
	}, 30_000);

	test(
		"lands on the line the address names, marked and in view, at both widths",
		async () => {
			await withFilePage(
				browser,
				async (page) => {
					// The row, its marker, and whether it is actually readable: a case that asserted the
					// attribute alone would pass on a page that marked line 30 and left the reader at line 1.
					const landed = () =>
						page
							.locator(".bf-code__line")
							.nth(LINE - 1)
							.evaluate((row) => {
								const box = row.getBoundingClientRect();
								const view = globalThis as unknown as { innerHeight: number; scrollY: number };
								// Which box moved is the page's answer, not the case's: the panel on a short file, an
								// ancestor pane on a long one, the window on neither. Walking up from the row asks the
								// page instead of guessing which of the three it was.
								let moved = view.scrollY > 0;
								for (let node = row.parentNode; node !== null && !moved; node = node.parentNode) {
									moved = node.scrollTop > 0;
								}
								return {
									marked: row.getAttribute("data-at") === "true",
									inView: box.top >= 0 && box.bottom <= view.innerHeight,
									scrolled: moved,
								};
							});

					for (const width of [1440, 390]) {
						// One address, two widths: the phone's panel wraps, so a row that is 26px tall at the
						// desk is taller there — and the landing has to hold at both or it holds at neither.
						await page.setViewportSize({ width, height: 900 });
						await page.reload({ waitUntil: "load" });
						await page.waitForSelector("pre.bf-code--numbered", { timeout: REVIEW_PAINT_MS });
						const at = await landed();
						expect(at.marked).toBe(true);
						expect(at.inView).toBe(true);
						expect(at.scrolled).toBe(true);
					}
				},
				{ fileText: LONG, line: LINE },
			);
		},
		CASE_MS,
	);

	test(
		"the head's link follows the cursor, and leaves the other files' alone",
		async () => {
			await withReviewPage(
				browser,
				async (page) => {
					const head = (rel: string) =>
						page.locator(`.rv-file[data-path="${rel}"] .rv-file__acts a[href*="/file?"]`).getAttribute("href");
					const field = (href: string | null, name: string) =>
						new URL(href ?? "", "http://127.0.0.1").searchParams.get(name);

					// The server draws each head at the file's first changed row — the added line of a three-row
					// file, and of the second file's own three rows.
					expect(field(await head("a.ts"), "line")).toBe("3");
					expect(field(await head("b.ts"), "line")).toBe("42");

					// A key move is a cursor, so the link the reader can now reach names that row — and the
					// provenance the server drew survives the rewrite.
					await page.keyboard.press("j");
					expect(field(await head("a.ts"), "line")).toBe("1");
					expect(field(await head("a.ts"), "back")).toBe("0");
					// A cursor in one file is not the other's business: its head keeps what the server drew.
					expect(field(await head("b.ts"), "line")).toBe("42");

					// Clearing the cursor puts the seed back rather than leaving the last line behind.
					await page.keyboard.press("Escape");
					expect(field(await head("a.ts"), "line")).toBe("3");
				},
				{ second: true },
				[],
				false,
				LONG,
			);
		},
		CASE_MS,
	);

	test(
		"returns to the full review at the line, when that is where the reader came from",
		async () => {
			// The line has to exist in the *diff* to be placed: the whole-file text and the comparison are
			// two fixtures, and a line only the file has would fall back to the section's first row.
			await withFilePage(
				browser,
				async (page) => {
					await page.click("#rv-back");
					await page.waitForSelector("#rv-filter", { timeout: REVIEW_PAINT_MS });
					const url = new URL(page.url());
					expect(url.hash).toBe("#rv-file-0:2");
					// The cursor is on the line the link named: the picked row, and the bar's ref over it.
					expect(await page.locator('.bf-diff-line[data-picked="true"]').count()).toBe(1);
					expect(await page.locator("#rv-selbar-ref").textContent()).toBe("a.ts:2");
					// The full review is what returned, not the one-file page: no `file=` in the address, and no
					// way out of a focus the reader was never in.
					expect(url.searchParams.get("file")).toBeNull();
					expect(await page.locator("#rv-all-files").count()).toBe(0);
				},
				{ fileText: LONG, line: 2, back: "0" },
			);
		},
		CASE_MS,
	);

	test(
		"returns to the focused page when that is where the reader came from",
		async () => {
			await withFilePage(
				browser,
				async (page) => {
					await page.click("#rv-back");
					await page.waitForSelector("#rv-filter", { timeout: REVIEW_PAINT_MS });
					const url = new URL(page.url());
					expect(url.searchParams.get("file")).toBe("a.ts");
					expect(url.hash).toBe("#rv-file-0:2");
					// One section, and the control that leaves it — the page the reader was on.
					expect(await page.locator(".rv-file").count()).toBe(1);
					expect(await page.locator("#rv-all-files").count()).toBe(1);
					expect(await page.locator('.bf-diff-line[data-picked="true"]').count()).toBe(1);
				},
				{ fileText: LONG, line: 2, back: "focus" },
			);
		},
		CASE_MS,
	);

	test(
		"w wraps and Esc leaves, as the page's two controls promise",
		async () => {
			await withFilePage(
				browser,
				async (page) => {
					const wrapped = () =>
						page.locator("pre.bf-code").evaluate((panel) => panel.classList.contains("bf-code--wrap"));
					const pressed = () => page.locator("#rv-wrap").getAttribute("aria-pressed");
					// The page draws the panel wrapped, so the key starts from the covered mode rather than from
					// a window width it would have to guess.
					expect(await wrapped()).toBe(true);
					expect(await pressed()).toBe("true");
					await page.keyboard.press("w");
					expect(await wrapped()).toBe(false);
					expect(await pressed()).toBe("false");
					await page.keyboard.press("w");
					expect(await wrapped()).toBe(true);

					// Escape loads the review's address, which is the page the way back names.
					await page.keyboard.press("Escape");
					await page.waitForSelector("#rv-filter", { timeout: REVIEW_PAINT_MS });
					expect(new URL(page.url()).pathname).toBe("/codebase/review/new");
				},
				{ fileText: LONG, line: 2 },
			);
		},
		CASE_MS,
	);
});
