/**
 * The whole-file mode's chrome, in a browser: the controls the page draws, the facts that say which
 * file and which side are drawn, and the stream the page keeps while it is being read.
 *
 * A string suite can read the markup the server wrote; only a browser can say that a click reaches
 * the client the page serves. The mode is a mode *on* the page — one script, one frame, one sheet —
 * so what these cases hold is that nothing about the page stops working when the pane draws a whole
 * file instead of a diff: the theme toggle, the wrap button, the key sheet and the island are the
 * page's own.
 *
 * The last two cases need the shipping mount, not the bare handler: a review's lifetime is its
 * page's streams, and only a real registry can say a page was abandoned. `GRACE_MS` is that
 * fixture's own grace, so the wait past it is bounded by the feature rather than a sleep.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { DiffLine } from "@gavin-hu/pi-bytefly/lib/surface/diff/parse.ts";
import { launchBrowser, type TestBrowser } from "../../../../../../test/helpers/browser.ts";
import { waitFor } from "../../../../../../test/helpers/process.ts";
import {
	CASE_MS,
	fileAddress,
	islandToken,
	REVIEW_CHROME,
	REVIEW_PAINT_MS,
	withFilePage,
	withReviewPage,
} from "../../../../../../test/helpers/review-browser.ts";

const gated = REVIEW_CHROME === undefined ? describe.skip : describe;

/** Two context lines, numbered as a whole file's are. */
const TEXT: DiffLine[] = [
	{ kind: "ctx", text: "const one = 1;", oldNo: 1, newNo: 1 },
	{ kind: "ctx", text: "const two = 2;", oldNo: 2, newNo: 2 },
];

/** The fixture's own closed-tab grace, short enough that a case can outlive it. */
const GRACE_MS = 500;

gated("the whole-file mode's chrome", () => {
	let browser: TestBrowser;

	beforeAll(async () => {
		browser = await launchBrowser(REVIEW_CHROME);
	}, 30_000);

	afterAll(async () => {
		await browser?.close();
	}, 30_000);

	test(
		"the theme toggle reaches the page's own client",
		async () => {
			await withFilePage(
				browser,
				async (page) => {
					// The header draws it, so it has to work: before this card the file view shipped the
					// button and none of the wiring, and a click changed nothing.
					await page.click("#theme-toggle");
					expect(await page.locator("html").getAttribute("data-theme")).toMatch(/^(light|dark)$/);
				},
				{ fileText: TEXT },
			);
		},
		CASE_MS,
	);

	test(
		"draws its panel wrapped, and offers no control that could unwrap it",
		async () => {
			await withFilePage(
				browser,
				async (page) => {
					const wrap = () =>
						page.locator("pre.bf-code").evaluate((element) => element.classList.contains("bf-code--wrap"));
					// A file reads across the pane, so the mode draws it wrapped — and the page's wrap button speaks
					// for the diff's panels, of which this mode has none, so it is not drawn rather than drawn dead.
					expect(await wrap()).toBe(true);
					expect(await page.locator("#rv-wrap").count()).toBe(0);
				},
				{ fileText: TEXT },
			);
		},
		CASE_MS,
	);

	test(
		"on a phone the panel wraps there too, with no control to turn it off",
		async () => {
			await withFilePage(
				browser,
				async (page) => {
					// The wrap is a class the server drew, not a width the client guesses at: the panel is the same
					// mode at 390 as at 1440, and the rule that makes a line `pre-wrap` is the class's own.
					await page.setViewportSize({ width: 390, height: 900 });
					await page.reload({ waitUntil: "load" });
					await page.waitForSelector("pre.bf-code--numbered", { timeout: REVIEW_PAINT_MS });
					const lineWhiteSpace = () =>
						page
							.locator(".bf-code__line")
							.first()
							.evaluate(
								(element) =>
									(
										globalThis as unknown as { getComputedStyle: (n: unknown) => { whiteSpace: string } }
									).getComputedStyle(element).whiteSpace,
							);

					expect(await page.locator("#rv-wrap").count()).toBe(0);
					expect(
						await page.locator("pre.bf-code").evaluate((element) => element.classList.contains("bf-code--wrap")),
					).toBe(true);
					expect(await lineWhiteSpace()).toBe("pre-wrap");
				},
				{ fileText: TEXT },
			);
		},
		CASE_MS,
	);

	test(
		"a whole file draws one numbered row per line, with no sign and no pick",
		async () => {
			await withFilePage(
				browser,
				async (page) => {
					// The kit numbers by CSS counter, so a row is one span with no gutter of its own: no sign, no
					// second column, and nothing that looks like the diff page's pick target.
					expect(await page.locator("pre.bf-code--numbered").count()).toBe(1);
					expect(await page.locator(".bf-code__line").count()).toBe(TEXT.length);
					expect(await page.locator(".browse-diff-no").count()).toBe(0);
					expect(await page.locator(".browse-diff-sign").count()).toBe(0);
				},
				{ fileText: TEXT },
			);
		},
		CASE_MS,
	);

	test(
		"the page offers every control it wires, and the sheet it serves",
		async () => {
			await withFilePage(
				browser,
				async (page) => {
					// The mode is the page, so the page's own sheet is reachable here: the trigger is drawn because
					// the script behind it is the one the page already served.
					expect(await page.locator("#keys-open").count()).toBe(1);
					// The text is a named tab stop: the scroll region is reachable by keyboard.
					await page.locator("pre.bf-code").focus();
					expect(
						await page.evaluate(
							() =>
								(globalThis as unknown as { document: { activeElement: { tagName: string } } }).document.activeElement
									.tagName,
						),
					).toBe("PRE");
				},
				{ fileText: TEXT },
			);
		},
		CASE_MS,
	);

	test(
		"a visit to a file keeps the review open, and the page's token with it",
		async () => {
			await withReviewPage(
				browser,
				async (page, fixture) => {
					const token = await islandToken(page);
					// Registered before the visit: the response is the proof that the page's stream survived a
					// navigation to its own whole mode, which is the fact the page's lifetime hangs on.
					const streamed = page.waitForResponse((response) => response.url().includes("/events?token="), {
						timeout: REVIEW_PAINT_MS,
					});
					await page.goto(fileAddress(fixture.url, "a.ts"), { waitUntil: "load" });
					await streamed;
					await page.waitForSelector("pre.bf-code--numbered", { timeout: REVIEW_PAINT_MS });

					// The diff page's departure armed a grace; the file page's stream stood it down, so firing
					// it does nothing. Before this fix the same fire abandoned the review.
					fixture.fireGrace();
					expect(fixture.abandoned()).toBe(0);

					// And going back is the same page, not a fresh review minted over the old one.
					await page.goto(fixture.url, { waitUntil: "load" });
					await page.waitForSelector("#cb-filter", { timeout: REVIEW_PAINT_MS });
					expect(await islandToken(page)).toBe(token);
				},
				{},
				[],
				false,
				TEXT,
				{ graceMs: GRACE_MS },
			);
		},
		CASE_MS,
	);

	test(
		"a tab that leaves for somewhere else still ends the review",
		async () => {
			await withFilePage(
				browser,
				async (page, fixture) => {
					// The control: the same mount, a tab that goes nowhere near the file view. Without this,
					// a broken grace would read as the fix working.
					await page.goto("about:blank", { waitUntil: "load" });
					await waitFor(() => fixture.gracePending(), REVIEW_PAINT_MS);
					fixture.fireGrace();
					expect(fixture.abandoned()).toBe(1);
				},
				{ fileText: TEXT, lifetime: { graceMs: GRACE_MS } },
			);
		},
		CASE_MS,
	);
});
