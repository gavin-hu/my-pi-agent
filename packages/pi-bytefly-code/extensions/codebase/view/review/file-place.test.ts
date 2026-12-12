/**
 * The whole-file mode's place, in a browser: the line the address names, the key that enters and leaves
 * it, and the trips back out.
 *
 * Its own suite rather than four more cases in `file-chrome.test.ts`, which is three hundred lines into
 * a four-hundred-line bar: the chrome cases say the page draws its controls, and these say where the
 * reader lands and how they leave. One suite that answered both would be the bar's next split anyway.
 *
 * The first case is the design's own falsifier (`#1529`): a line is only landed on if the row is
 * *marked and in view*, and which box scrolls — the document or the panel — is the fact that decides
 * how the client is written, so it is measured at the desk width and at the phone's rather than
 * assumed. A mark left off-screen is the same as no mark at all.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { DiffLine } from "@gavin-hu/pi-bytefly/lib/surface/diff/parse.ts";
import { launchBrowser, type TestBrowser } from "../../../../../../test/helpers/browser.ts";
import {
	CASE_MS,
	REVIEW_CHROME,
	REVIEW_PAINT_MS,
	withFilePage,
	withReviewPage,
} from "../../../../../../test/helpers/review-browser.ts";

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

gated("the whole-file mode's place", () => {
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
						page.locator(`.rv-file[data-path="${rel}"] .rv-file__acts a[href*="whole=1"]`).getAttribute("href");
					const field = (href: string | null, name: string) =>
						new URL(href ?? "", "http://127.0.0.1").searchParams.get(name);

					// The server draws each head at the file's first changed row — the added line of a three-row
					// file, and of the second file's own three rows.
					expect(field(await head("a.ts"), "line")).toBe("3");
					expect(field(await head("b.ts"), "line")).toBe("42");

					// A key move is a cursor, so the link the reader can now reach names that row — and the file
					// it names is the one the cursor is in.
					await page.keyboard.press("j");
					expect(field(await head("a.ts"), "line")).toBe("1");
					expect(field(await head("a.ts"), "file")).toBe("a.ts");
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
		"leaves the mode for the full review at the line, from the rail's own link",
		async () => {
			// The line has to exist in the *diff* to be placed: the whole-file text and the comparison are
			// two fixtures, and a line only the file has would fall back to the section's first row.
			await withFilePage(
				browser,
				async (page) => {
					await page.click("#rv-all-files");
					await page.waitForSelector("#cb-filter", { timeout: REVIEW_PAINT_MS });
					const url = new URL(page.url());
					// The comparison is the one the mode was reading, and neither the selection nor the mode
					// survives: this is the rail's own way out, not a second document's back button.
					expect(url.searchParams.get("scope")).toBe("branch");
					expect(url.searchParams.get("file")).toBeNull();
					expect(url.searchParams.get("whole")).toBeNull();
					expect(await page.locator("#rv-all-files").count()).toBe(0);
				},
				{ fileText: LONG, line: 2 },
			);
		},
		CASE_MS,
	);

	test(
		"returns to the diff of the same file, from the head's own mode switch",
		async () => {
			await withFilePage(
				browser,
				async (page) => {
					await page.click(`.rv-file[data-path="a.ts"] .rv-file__acts a[title="Back to this file's diff"]`);
					await page.waitForSelector("#cb-filter", { timeout: REVIEW_PAINT_MS });
					const url = new URL(page.url());
					// One file, one section: the mode dropped and the selection kept, which is the whole of what
					// the head's switch promises.
					expect(url.searchParams.get("file")).toBe("a.ts");
					expect(url.searchParams.get("whole")).toBeNull();
					expect(await page.locator(".rv-file").count()).toBe(1);
					expect(await page.locator("#rv-all-files").count()).toBe(1);
				},
				{ fileText: LONG, line: 2 },
			);
		},
		CASE_MS,
	);

	test(
		"places a comment's thread under its own line of the whole file",
		async () => {
			await withFilePage(
				browser,
				async (page) => {
					// A whole file is numbered by the file itself, so the row a comment names is its line's own:
					// the thread lands under that row of the counting panel, which is the acceptance's "with its
					// comments" — not the orphan list a page shows for a line this render does not draw.
					expect(await page.locator(".rv-file .rv-thread").count()).toBe(1);
					expect(await page.locator("#rv-orphans").isHidden()).toBe(true);
					const under = await page.evaluate(() => {
						const doc = (globalThis as unknown as { document: { querySelectorAll: (s: string) => ArrayLike<unknown> } })
							.document;
						const rows = doc.querySelectorAll("pre.bf-code--numbered .bf-code__line") as unknown as Array<{
							nextElementSibling: { className: string } | null;
						}>;
						return rows[1]?.nextElementSibling?.className ?? "";
					});
					expect(under).toContain("rv-thread");
				},
				{
					fileText: LONG,
					line: 2,
					comments: [{ rel: "a.ts", line: 2, side: "new", body: "written against the second line" }],
				},
			);
		},
		CASE_MS,
	);

	test(
		"w has no panel to speak for here, and Esc stays on the mode",
		async () => {
			await withFilePage(
				browser,
				async (page) => {
					const wrapped = () =>
						page.locator("pre.bf-code").evaluate((panel) => panel.classList.contains("bf-code--wrap"));
					// A whole file reads across the pane, so this mode draws it wrapped and offers no control that
					// could unwrap it: the page's wrap button speaks for the diff's panels, and there is none here.
					expect(await page.locator("#rv-wrap").count()).toBe(0);
					expect(await wrapped()).toBe(true);
					await page.keyboard.press("w");
					expect(await wrapped()).toBe(true);

					// Escape belongs to the diff's cursor, which this body has none of. The way out of the mode is
					// a link the server drew — the head's `diff`, or the rail's `all files` — so the address the
					// reader is on is still the mode after the key that used to leave the old document.
					await page.keyboard.press("Escape");
					expect(new URL(page.url()).searchParams.get("whole")).toBe("1");
				},
				{ fileText: LONG, line: 2 },
			);
		},
		CASE_MS,
	);

	test(
		"v reads the file whole and back, following the head's own link",
		async () => {
			// The whole-file answer the mode reads: two context lines, numbered as a file's own are.
			const lines: DiffLine[] = [
				{ kind: "ctx", text: "const one = 1;", oldNo: 1, newNo: 1 },
				{ kind: "ctx", text: "const two = 2;", oldNo: 2, newNo: 2 },
			];
			await withReviewPage(
				browser,
				async (page) => {
					// The head draws the act, so the key follows it rather than building a second address: what the
					// key lands on is what the link offered, comparison and file included.
					const offered = async () =>
						(await page.locator('.rv-file[data-path="a.ts"] .rv-file__acts a[data-mode]').getAttribute("href")) ?? "";
					const diffSide = new URL(await offered(), "http://127.0.0.1");
					expect(diffSide.searchParams.get("whole")).toBe("1");

					await page.keyboard.press("v");
					await page.waitForSelector("pre.bf-code--numbered", { timeout: REVIEW_PAINT_MS });
					const wholeSide = new URL(page.url());
					expect(wholeSide.searchParams.get("whole")).toBe("1");
					expect(wholeSide.searchParams.get("file")).toBe("a.ts");
					// The comparison is the one the reader was on: the mode is a mode, not another page.
					expect(wholeSide.searchParams.get("scope")).toBe(diffSide.searchParams.get("scope"));

					// The same key leaves, on the head's other act: the diff.
					await page.keyboard.press("v");
					await page.waitForSelector(".rv-diff", { timeout: REVIEW_PAINT_MS });
					expect(new URL(page.url()).searchParams.get("whole")).toBeNull();
				},
				{ second: true },
				[],
				false,
				lines,
			);
		},
		CASE_MS,
	);
});
