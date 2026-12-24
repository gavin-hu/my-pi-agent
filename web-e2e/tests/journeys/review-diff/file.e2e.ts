/**
 * The whole-file mode, in a browser: its place and its lifetime on the review page.
 *
 * Carries the retired browser suites `file-chrome.test.ts` and `file-place.test.ts`. Whole-file
 * control, sheet and numbered-row markup lives in the review view's Bun suites; static chrome at
 * 390 and 1280 is owned by the review-whole-file visual cells.
 */

import { describe, expect, test } from "../../../fixtures/test.ts";
import type { DiffLine } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/parse.ts";
import { fileAddress, REVIEW_PAINT_MS, withFilePage, withReviewPage } from "../../../fixtures/code-review.ts";
import { awaitTrackedStream, streamUrls } from "../../../fixtures/stream.ts";
import { CodeReviewPage } from "../../../pages/code-review.page.ts";

const TEXT: DiffLine[] = [
	{ kind: "ctx", text: "const one = 1;", oldNo: 1, newNo: 1 },
	{ kind: "ctx", text: "const two = 2;", oldNo: 2, newNo: 2 },
];

const GRACE_MS = 500;

describe("the whole-file mode on the review page", () => {
	test("the theme toggle reaches the page's own client", async () => {
		await withFilePage(
			async (page) => {
				const review = new CodeReviewPage(page);
				const html = review.html();
				const before = await html.getAttribute("data-theme");
				await review.clickThemeToggle();
				const after = await html.getAttribute("data-theme");
				expect(after).not.toBe(before);
				expect([await html.getAttribute("data-light-palette"), await html.getAttribute("data-dark-palette")]).toContain(
					after,
				);
			},
			{ fileText: TEXT },
		);
	});

	test("a visit to a file keeps the review open, and the page's token with it", async () => {
		await withReviewPage(
			async (page, fixture) => {
				const review = new CodeReviewPage(page);
				const token = await review.islandToken();
				await review.open(fileAddress(fixture.url, "a.ts"));
				await expect(review.numberedPanel()).toBeVisible({ timeout: REVIEW_PAINT_MS });
				await awaitTrackedStream(page);
				const urls = await streamUrls(page);
				expect(urls.some((url) => url.includes(`/events?token=${token}`))).toBe(true);

				fixture.fireGrace();
				expect(fixture.abandoned()).toBe(0);

				await review.open(fixture.url);
				await expect(review.filterInput()).toBeAttached({ timeout: REVIEW_PAINT_MS });
				expect(await review.islandToken()).toBe(token);
			},
			{},
			[],
			false,
			TEXT,
			{ graceMs: GRACE_MS },
		);
	});

	test("a tab that leaves for somewhere else still ends the review", async () => {
		await withFilePage(
			async (page, fixture) => {
				const review = new CodeReviewPage(page);
				await review.open("about:blank");
				await fixture.graceDue();
				fixture.fireGrace();
				expect(fixture.abandoned()).toBe(1);
			},
			{ fileText: TEXT, lifetime: { graceMs: GRACE_MS } },
		);
	});
});

describe("the whole-file mode's place", () => {
	const LINE = 150;
	const LONG: DiffLine[] = Array.from({ length: 220 }, (_, index) => ({
		kind: "ctx" as const,
		text: `const line${index + 1} = ${index + 1};`,
		oldNo: index + 1,
		newNo: index + 1,
	}));

	test("lands on the line the address names, marked and in view, at both widths", async () => {
		await withFilePage(
			async (page) => {
				const review = new CodeReviewPage(page);
				for (const width of [1440, 390]) {
					await review.setViewportSize(width, 900);
					await review.reload();
					await expect(review.numberedPanel()).toBeAttached({ timeout: REVIEW_PAINT_MS });
					const at = await review.wholeFileLanding(LINE);
					expect(at.marked).toBe(true);
					expect(at.inView).toBe(true);
					expect(at.scrolled).toBe(true);
				}
			},
			{ fileText: LONG, line: LINE },
		);
	});

	test("the head's link follows the cursor, and leaves the other files' alone", async () => {
		await withReviewPage(
			async (page) => {
				const review = new CodeReviewPage(page);
				const head = async (rel: string) => review.modeHref(rel);
				const field = (href: string | null, name: string) =>
					new URL(href ?? "", "http://127.0.0.1").searchParams.get(name);

				expect(field(await head("a.ts"), "line")).toBe("3");
				expect(field(await head("b.ts"), "line")).toBe("42");

				await review.press("j");
				expect(field(await head("a.ts"), "line")).toBe("1");
				expect(field(await head("a.ts"), "file")).toBe("a.ts");
				expect(field(await head("b.ts"), "line")).toBe("42");

				await review.press("Escape");
				expect(field(await head("a.ts"), "line")).toBe("3");
			},
			{ second: true },
			[],
			false,
			LONG,
		);
	});

	test("leaves the mode for the full review at the line, from the rail's own link", async () => {
		await withFilePage(
			async (page) => {
				const review = new CodeReviewPage(page);
				await review.clickAllFiles();
				await expect(review.filterInput()).toBeAttached({ timeout: REVIEW_PAINT_MS });
				const url = new URL(review.currentUrl());
				expect(url.searchParams.get("scope")).toBe("branch");
				expect(url.searchParams.get("file")).toBeNull();
				expect(url.searchParams.get("whole")).toBeNull();
				await expect(review.allFilesLink()).toHaveCount(0);
			},
			{ fileText: LONG, line: 2 },
		);
	});

	test("returns to the diff of the same file, from the head's own mode switch", async () => {
		await withFilePage(
			async (page) => {
				const review = new CodeReviewPage(page);
				await review.clickBackLink("a.ts");
				await expect(review.filterInput()).toBeAttached({ timeout: REVIEW_PAINT_MS });
				const url = new URL(review.currentUrl());
				expect(url.searchParams.get("file")).toBe("a.ts");
				expect(url.searchParams.get("whole")).toBeNull();
				await expect(review.files()).toHaveCount(1);
				await expect(review.allFilesLink()).toHaveCount(1);
			},
			{ fileText: LONG, line: 2 },
		);
	});

	test("places a comment's thread under its own line of the whole file", async () => {
		await withFilePage(
			async (page) => {
				const review = new CodeReviewPage(page);
				await expect(review.threads()).toHaveCount(1);
				await expect(review.orphans()).toBeHidden();
				const under = await review.wholeFileLineNextClass(2);
				expect(under).toContain("rv-thread");
			},
			{
				fileText: LONG,
				line: 2,
				comments: [{ rel: "a.ts", line: 2, side: "new", body: "written against the second line" }],
			},
		);
	});

	test("w has no panel to speak for here, and Esc stays on the mode", async () => {
		await withFilePage(
			async (page) => {
				const review = new CodeReviewPage(page);
				await expect(review.wrapButton()).toHaveCount(0);
				await expect(review.wholePanel()).toHaveClass(/bf-code--wrap/);
				await review.press("w");
				await expect(review.wholePanel()).toHaveClass(/bf-code--wrap/);

				await review.press("Escape");
				expect(new URL(review.currentUrl()).searchParams.get("whole")).toBe("1");
			},
			{ fileText: LONG, line: 2 },
		);
	});

	test("v reads the file whole and back, following the head's own link", async () => {
		const lines: DiffLine[] = [
			{ kind: "ctx", text: "const one = 1;", oldNo: 1, newNo: 1 },
			{ kind: "ctx", text: "const two = 2;", oldNo: 2, newNo: 2 },
		];
		await withReviewPage(
			async (page) => {
				const review = new CodeReviewPage(page);
				const offered = async () => (await review.modeHref("a.ts")) ?? "";
				const diffSide = new URL(await offered(), "http://127.0.0.1");
				expect(diffSide.searchParams.get("whole")).toBe("1");

				await review.press("v");
				await expect(review.numberedPanel()).toBeAttached({ timeout: REVIEW_PAINT_MS });
				const wholeSide = new URL(review.currentUrl());
				expect(wholeSide.searchParams.get("whole")).toBe("1");
				expect(wholeSide.searchParams.get("file")).toBe("a.ts");
				expect(wholeSide.searchParams.get("scope")).toBe(diffSide.searchParams.get("scope"));

				await review.press("v");
				await expect(review.diff()).toBeAttached({ timeout: REVIEW_PAINT_MS });
				expect(new URL(review.currentUrl()).searchParams.get("whole")).toBeNull();
			},
			{ second: true },
			[],
			false,
			lines,
		);
	});
});
