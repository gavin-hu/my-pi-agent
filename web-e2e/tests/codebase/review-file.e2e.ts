/**
 * The whole-file mode, in a browser: its chrome, its place, and its lifetime on the review page.
 *
 * Carries the retired browser suites `file-chrome.test.ts` and `file-place.test.ts`.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Browser as TestBrowser } from "@playwright/test";
import type { DiffLine } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/parse.ts";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";
import {
	fileAddress,
	islandToken,
	launchReviewBrowser,
	REVIEW_CHROME,
	REVIEW_PAINT_MS,
	withFilePage,
	withReviewPage,
	waitFor,
} from "../../fixtures/code-review.ts";

let browser: TestBrowser;

beforeAll(async () => {
	if (REVIEW_CHROME !== undefined) browser = await launchReviewBrowser();
}, HOOK_TIMEOUT_MS);

afterAll(async () => {
	await browser?.close();
}, HOOK_TIMEOUT_MS);

const TEXT: DiffLine[] = [
	{ kind: "ctx", text: "const one = 1;", oldNo: 1, newNo: 1 },
	{ kind: "ctx", text: "const two = 2;", oldNo: 2, newNo: 2 },
];

const GRACE_MS = 500;

describe.skipIf(REVIEW_CHROME === undefined)("the whole-file mode's chrome", () => {
	test("the theme toggle reaches the page's own client", async () => {
		await withFilePage(
			browser,
			async (page) => {
				await page.click("#theme-toggle");
				expect(await page.locator("html").getAttribute("data-theme")).toMatch(/^(light|dark)$/);
			},
			{ fileText: TEXT },
		);
	});

	test("draws its panel wrapped, and offers no control that could unwrap it", async () => {
		await withFilePage(
			browser,
			async (page) => {
				const wrap = () =>
					page.locator("pre.bf-code").evaluate((element) => element.classList.contains("bf-code--wrap"));
				expect(await wrap()).toBe(true);
				expect(await page.locator("#rv-wrap").count()).toBe(0);
			},
			{ fileText: TEXT },
		);
	});

	test("on a phone the panel wraps there too, with no control to turn it off", async () => {
		await withFilePage(
			browser,
			async (page) => {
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
	});

	test("a whole file draws one numbered row per line, with no sign and no pick", async () => {
		await withFilePage(
			browser,
			async (page) => {
				expect(await page.locator("pre.bf-code--numbered").count()).toBe(1);
				expect(await page.locator(".bf-code__line").count()).toBe(TEXT.length);
				expect(await page.locator(".browse-diff-no").count()).toBe(0);
				expect(await page.locator(".browse-diff-sign").count()).toBe(0);
			},
			{ fileText: TEXT },
		);
	});

	test("the page offers every control it wires, and the sheet it serves", async () => {
		await withFilePage(
			browser,
			async (page) => {
				expect(await page.locator("#keys-open").count()).toBe(1);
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
	});

	test("a visit to a file keeps the review open, and the page's token with it", async () => {
		await withReviewPage(
			browser,
			async (page, fixture) => {
				const token = await islandToken(page);
				const streamed = page.waitForResponse((response) => response.url().includes("/events?token="), {
					timeout: REVIEW_PAINT_MS,
				});
				await page.goto(fileAddress(fixture.url, "a.ts"), { waitUntil: "load" });
				await streamed;
				await page.waitForSelector("pre.bf-code--numbered", { timeout: REVIEW_PAINT_MS });

				fixture.fireGrace();
				expect(fixture.abandoned()).toBe(0);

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
	});

	test("a tab that leaves for somewhere else still ends the review", async () => {
		await withFilePage(
			browser,
			async (page, fixture) => {
				await page.goto("about:blank", { waitUntil: "load" });
				await waitFor(() => fixture.gracePending(), REVIEW_PAINT_MS);
				fixture.fireGrace();
				expect(fixture.abandoned()).toBe(1);
			},
			{ fileText: TEXT, lifetime: { graceMs: GRACE_MS } },
		);
	});
});

describe.skipIf(REVIEW_CHROME === undefined)("the whole-file mode's place", () => {
	const LINE = 150;
	const LONG: DiffLine[] = Array.from({ length: 220 }, (_, index) => ({
		kind: "ctx" as const,
		text: `const line${index + 1} = ${index + 1};`,
		oldNo: index + 1,
		newNo: index + 1,
	}));

	test("lands on the line the address names, marked and in view, at both widths", async () => {
		await withFilePage(
			browser,
			async (page) => {
				const landed = () =>
					page
						.locator(".bf-code__line")
						.nth(LINE - 1)
						.evaluate((row) => {
							const box = row.getBoundingClientRect();
							const view = globalThis as unknown as { innerHeight: number; scrollY: number };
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
	});

	test("the head's link follows the cursor, and leaves the other files' alone", async () => {
		await withReviewPage(
			browser,
			async (page) => {
				const head = (rel: string) =>
					page.locator(`.rv-file[data-path="${rel}"] .rv-file__acts a[href*="whole=1"]`).getAttribute("href");
				const field = (href: string | null, name: string) =>
					new URL(href ?? "", "http://127.0.0.1").searchParams.get(name);

				expect(field(await head("a.ts"), "line")).toBe("3");
				expect(field(await head("b.ts"), "line")).toBe("42");

				await page.keyboard.press("j");
				expect(field(await head("a.ts"), "line")).toBe("1");
				expect(field(await head("a.ts"), "file")).toBe("a.ts");
				expect(field(await head("b.ts"), "line")).toBe("42");

				await page.keyboard.press("Escape");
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
			browser,
			async (page) => {
				await page.click("#rv-all-files");
				await page.waitForSelector("#cb-filter", { timeout: REVIEW_PAINT_MS });
				const url = new URL(page.url());
				expect(url.searchParams.get("scope")).toBe("branch");
				expect(url.searchParams.get("file")).toBeNull();
				expect(url.searchParams.get("whole")).toBeNull();
				expect(await page.locator("#rv-all-files").count()).toBe(0);
			},
			{ fileText: LONG, line: 2 },
		);
	});

	test("returns to the diff of the same file, from the head's own mode switch", async () => {
		await withFilePage(
			browser,
			async (page) => {
				await page.click(`.rv-file[data-path="a.ts"] .rv-file__acts a[title="Back to this file's diff"]`);
				await page.waitForSelector("#cb-filter", { timeout: REVIEW_PAINT_MS });
				const url = new URL(page.url());
				expect(url.searchParams.get("file")).toBe("a.ts");
				expect(url.searchParams.get("whole")).toBeNull();
				expect(await page.locator(".rv-file").count()).toBe(1);
				expect(await page.locator("#rv-all-files").count()).toBe(1);
			},
			{ fileText: LONG, line: 2 },
		);
	});

	test("places a comment's thread under its own line of the whole file", async () => {
		await withFilePage(
			browser,
			async (page) => {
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
	});

	test("w has no panel to speak for here, and Esc stays on the mode", async () => {
		await withFilePage(
			browser,
			async (page) => {
				const wrapped = () =>
					page.locator("pre.bf-code").evaluate((panel) => panel.classList.contains("bf-code--wrap"));
				expect(await page.locator("#rv-wrap").count()).toBe(0);
				expect(await wrapped()).toBe(true);
				await page.keyboard.press("w");
				expect(await wrapped()).toBe(true);

				await page.keyboard.press("Escape");
				expect(new URL(page.url()).searchParams.get("whole")).toBe("1");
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
			browser,
			async (page) => {
				const offered = async () =>
					(await page.locator('.rv-file[data-path="a.ts"] .rv-file__acts a[data-mode]').getAttribute("href")) ?? "";
				const diffSide = new URL(await offered(), "http://127.0.0.1");
				expect(diffSide.searchParams.get("whole")).toBe("1");

				await page.keyboard.press("v");
				await page.waitForSelector("pre.bf-code--numbered", { timeout: REVIEW_PAINT_MS });
				const wholeSide = new URL(page.url());
				expect(wholeSide.searchParams.get("whole")).toBe("1");
				expect(wholeSide.searchParams.get("file")).toBe("a.ts");
				expect(wholeSide.searchParams.get("scope")).toBe(diffSide.searchParams.get("scope"));

				await page.keyboard.press("v");
				await page.waitForSelector(".rv-diff", { timeout: REVIEW_PAINT_MS });
				expect(new URL(page.url()).searchParams.get("whole")).toBeNull();
			},
			{ second: true },
			[],
			false,
			lines,
		);
	});
});
