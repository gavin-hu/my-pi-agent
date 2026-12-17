/**
 * The review page's chrome and the rail's row shape, in a browser.
 *
 * Carries the retired browser suites `chrome.test.ts` and `rail-row.test.ts`: what the rail's
 * controls do, the band it folds into, the wrap toggle, selection bar and toast geometry, the send
 * dialog's focus exits, and the rail row's measured height and edges.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Browser as TestBrowser, Page } from "@playwright/test";
import { REVIEW_NARROW_PX } from "@gavin-hu/pi-bytefly-code/extensions/codebase/view/review/styles.ts";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";
import {
	launchReviewBrowser,
	REVIEW_CHROME,
	REVIEW_PAINT_MS,
	type ReviewDom,
	type ReviewPageFixture,
	type SeedComment,
	type SnapshotOptions,
	startComment,
	withReviewPage,
} from "../../fixtures/code-review.ts";

let browser: TestBrowser;

beforeAll(async () => {
	if (REVIEW_CHROME !== undefined) browser = await launchReviewBrowser();
}, HOOK_TIMEOUT_MS);

afterAll(async () => {
	await browser?.close();
}, HOOK_TIMEOUT_MS);

describe.skipIf(REVIEW_CHROME === undefined)("the review page's chrome", () => {
	const withPage = (
		run: (page: Page, fixture: ReviewPageFixture) => Promise<void>,
		options: SnapshotOptions = {},
		seed: readonly SeedComment[] = [],
	): Promise<void> => withReviewPage(browser, run, options, seed);

	test("a filter that matches nothing leaves the diff readable and offers a clear", async () => {
		await withPage(async (page) => {
			await page.fill("#cb-filter", "zzz");
			await page.waitForSelector("#rv-rail-empty", { state: "visible", timeout: REVIEW_PAINT_MS });
			expect(await page.locator("#rv-rail-empty-text").textContent()).toBe('No files match "zzz"');
			expect(await page.locator("#cb-count").textContent()).toBe("0 of 1 files");
			expect(await page.locator(".rv-file").isVisible()).toBe(true);
			expect(await page.locator("#rv-filter-note").isVisible()).toBe(true);
			expect(await page.locator("#rv-filter-note-text").textContent()).toContain('Showing 0 of 1 files · filter "zzz"');

			await page.locator("#rv-rail-clear").click();
			expect(await page.locator("#cb-filter").inputValue()).toBe("");
			expect(await page.locator("#rv-rail-empty").isHidden()).toBe(true);
			expect(await page.locator(".cb-rail-row").first().isVisible()).toBe(true);
			expect(await page.locator("#rv-filter-note").isHidden()).toBe(true);
		});
	});

	test("a focused page's Commented view says why the rail is empty, not that a filter matched nothing", async () => {
		await withPage(
			async (page, fixture) => {
				await page.goto(fixture.at({ file: "a.ts" }), { waitUntil: "load" });
				await page.waitForSelector("#cb-filter", { timeout: REVIEW_PAINT_MS });
				expect(await page.locator("#cb-count").textContent()).toBe("1 of 2 files");

				await page.locator("#cb-filter-mode-commented").click();
				expect(await page.locator("#cb-count").textContent()).toBe("0 of 2 files");
				expect(await page.locator("#rv-rail-empty-text").textContent()).toBe(
					"No comments in this file — clear Commented to see it",
				);
				await page.locator("#cb-filter-mode-all").click();
				expect(await page.locator(".cb-rail-row").first().isVisible()).toBe(true);
			},
			{ second: true },
			[{ rel: "b.ts", line: 1, side: "new", body: "on the other file" }],
		);
	});

	test("an unmark names the state it leaves, which for a file with no comment is not commented", async () => {
		await withPage(async (page) => {
			const mark = page.locator("[data-reviewed='a.ts']");
			await mark.click();
			await page.waitForFunction(
				() =>
					(globalThis as unknown as ReviewDom).document
						.querySelector("#rv-toast")
						?.textContent?.includes("Marked reviewed") === true,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.locator("#rv-toast").textContent()).toBe("Marked reviewed — a.ts");

			await mark.click();
			await page.waitForFunction(
				() =>
					(globalThis as unknown as ReviewDom).document
						.querySelector("#rv-toast")
						?.textContent?.includes("no comment") === true,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.locator("#rv-toast").textContent()).toBe("no comment — a.ts");
		});
	});

	test("the Commented view says what it hides, before and after the first comment", async () => {
		await withPage(async (page) => {
			await page.locator("#cb-filter-mode-commented").click();
			expect(await page.locator("#cb-filter-mode-commented").getAttribute("aria-pressed")).toBe("true");
			expect(await page.locator("#cb-filter-mode-all").getAttribute("aria-pressed")).toBe("false");
			expect(await page.locator("#cb-count").textContent()).toBe("0 of 1 files");
			expect(await page.locator("#rv-rail-empty-text").textContent()).toBe("No comments on this review yet");
			expect(await page.locator(".rv-file").isVisible()).toBe(true);

			await page.locator("#rv-rail-clear").click();
			expect(await page.locator("#cb-filter-mode-all").getAttribute("aria-pressed")).toBe("true");

			await startComment(page, "one note");
			await page.locator(".bf-composer__row .bf-btn--primary").click();
			await page.waitForSelector(".rv-thread", { timeout: REVIEW_PAINT_MS });

			await page.locator("#cb-filter-mode-commented").click();
			expect(await page.locator("#cb-count").textContent()).toBe("1 of 1 files");
			expect(await page.locator("#rv-filter-note-text").textContent()).toContain(
				"Showing 1 of 1 files · only commented",
			);
			expect(await page.locator(".rv-file").isVisible()).toBe(true);
		});
	});

	test("the wrap button speaks for the row, above and below the fold", async () => {
		await withPage(async (page) => {
			const rowWrap = () =>
				page.evaluate(() => {
					const doc = (globalThis as unknown as ReviewDom).document;
					const row = doc.querySelector(".rv-diff .bf-diff-line");
					const style = (
						globalThis as unknown as { getComputedStyle: (node: unknown) => { whiteSpace: string } }
					).getComputedStyle(row);
					return style.whiteSpace;
				});
			const pressed = () => page.locator("#rv-wrap").getAttribute("aria-pressed");

			expect(await rowWrap()).toBe("pre");
			expect(await pressed()).toBe("false");
			await page.locator("#rv-wrap").click();
			expect(await rowWrap()).toBe("pre-wrap");
			expect(await pressed()).toBe("true");

			await page.setViewportSize({ width: 760, height: 900 });
			await page.reload({ waitUntil: "load" });
			await page.waitForFunction(
				() =>
					(globalThis as unknown as ReviewDom).document.getElementById("rv-wrap")?.getAttribute("aria-pressed") ===
					"true",
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await rowWrap()).toBe("pre-wrap");
			await page.locator("#rv-wrap").click();
			expect(await rowWrap()).toBe("pre");
			expect(await pressed()).toBe("false");
		});
	});

	test("the rail is the kit's band below the page's fold", async () => {
		await withPage(async (page) => {
			expect(await page.locator(".bf-app__sidebar .bf-panel__summary").isHidden()).toBe(true);

			await page.setViewportSize({ width: REVIEW_NARROW_PX, height: 800 });
			await page.waitForFunction(
				() => {
					const doc = (globalThis as unknown as ReviewDom).document;
					const bar = doc.querySelector(".bf-app__sidebar");
					const sum = doc.querySelector(".bf-app__sidebar .bf-panel__summary");
					return bar !== null && sum !== null && bar.getAttribute("open") === null && sum.offsetHeight > 0;
				},
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.locator(".bf-app__sidebar .bf-panel__summary").isVisible()).toBe(true);
			const sidebarOpen = async () => (await page.locator(".bf-app__sidebar").getAttribute("open")) !== null;
			expect(await sidebarOpen(), "the band starts shut below the fold").toBe(false);
			await page.reload({ waitUntil: "load" });
			expect(await sidebarOpen(), "a load below the fold starts shut").toBe(false);
			await page.locator(".bf-app__sidebar .bf-panel__summary").click();
			expect(await sidebarOpen(), "the summary opens the band").toBe(true);
			const band = await page.locator(".bf-app__sidebar").boundingBox();
			const main = await page.locator("#rv-main").boundingBox();
			const viewport = page.viewportSize();
			expect(band?.width, "the band spans the page").toBe(viewport?.width);
			expect(main?.y ?? 0, "the diff starts under the band").toBeGreaterThanOrEqual(
				(band?.y ?? 0) + (band?.height ?? 0) - 1,
			);
		});
	});

	test("a toast after a save sits above the selection bar, not on it", async () => {
		await withPage(async (page) => {
			await startComment(page, "one note");
			await page.locator(".bf-composer__row .bf-btn--primary").click();
			await page.waitForSelector(".rv-thread", { timeout: REVIEW_PAINT_MS });
			const boxes = await page.evaluate(() => {
				const doc = (globalThis as unknown as ReviewDom).document;
				const bar = doc.querySelector("#rv-selbar");
				const toast = doc.querySelector("#rv-toast");
				if (bar === null || toast === null) return null;
				const barBox = bar.getBoundingClientRect();
				const toastBox = toast.getBoundingClientRect();
				return {
					open: [bar.getAttribute("data-open"), toast.getAttribute("data-open")],
					bar: { top: barBox.top, bottom: barBox.bottom },
					toast: { top: toastBox.top, bottom: toastBox.bottom },
				};
			});
			expect(boxes).not.toBeNull();
			if (boxes === null) return;
			expect(boxes.open).toEqual(["true", "true"]);
			expect(boxes.toast.bottom, "the toast ends above the bar").toBeLessThanOrEqual(boxes.bar.top);
		});
	});

	test("the send dialog hands focus back on every exit", async () => {
		await withPage(async (page) => {
			await startComment(page, "one note");
			await page.locator(".bf-composer__row .bf-btn--primary").click();
			await page.waitForSelector(".rv-thread", { timeout: REVIEW_PAINT_MS });

			const openDialog = async () => {
				await page.locator("#rv-send").click();
				await page.waitForFunction(
					() => (globalThis as unknown as ReviewDom).document.getElementById("rv-send-dialog")?.hidden === false,
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
			};
			const active = async () =>
				(await page.evaluate("document.activeElement && document.activeElement.id")) as string | null;

			await openDialog();
			expect(await active()).toBe("rv-send-confirm");
			await page.keyboard.press("Escape");
			await page.waitForFunction(
				() => (globalThis as unknown as ReviewDom).document.getElementById("rv-send-dialog")?.hidden === true,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await active(), "Escape returns to the Send button").toBe("rv-send");
			expect(await page.locator("#rv-selbar").getAttribute("data-open"), "one layer closes").toBe("true");

			await openDialog();
			await page.locator("#rv-send-close").click();
			expect(await active()).toBe("rv-send");

			await openDialog();
			await page.locator("#rv-send-cancel").click();
			expect(await active()).toBe("rv-send");

			await openDialog();
			await page.locator("#rv-send-confirm").click();
			await page.waitForFunction(
				() =>
					(globalThis as unknown as ReviewDom).document.querySelector("#rv-toast")?.textContent?.includes("sent") ===
					true,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await active(), "the diff takes focus once Send is disabled").toBe("rv-main");
		});
	});

	test("a picked line reserves the bar's height, so the last row clears it", async () => {
		await withPage(
			async (page) => {
				await page.keyboard.press("j");
				await page.waitForFunction(
					() => {
						const doc = globalThis as unknown as ReviewDom;
						const section = doc.document.querySelector(".rv-file:last-child");
						if (section === null) return false;
						return (
							doc.document.getElementById("rv-selbar")?.getAttribute("data-open") === "true" &&
							Number.parseFloat(doc.getComputedStyle(section).paddingBottom) > 0
						);
					},
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				const ends = await page.evaluate(() => {
					const doc = (globalThis as unknown as ReviewDom).document;
					const main = doc.getElementById("rv-main");
					const bar = doc.getElementById("rv-selbar");
					if (main === null || bar === null) return { row: 0, barTop: 0 };
					main.scrollTop = 1e6;
					const rows = doc.querySelectorAll(".rv-diff .bf-diff-line");
					const row = rows[rows.length - 1]?.getBoundingClientRect();
					return { row: Math.round(row?.bottom ?? 0), barTop: Math.round(bar.getBoundingClientRect().top) };
				});
				expect(ends.row, "the last row ends above the bar, not in it").toBeLessThanOrEqual(ends.barTop);
				await page.locator("#rv-sel-clear").click();
				await page.waitForFunction(
					() => {
						const doc = globalThis as unknown as ReviewDom;
						const section = doc.document.querySelector(".rv-file:last-child");
						return section !== null && doc.getComputedStyle(section).paddingBottom === "0px";
					},
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
			},
			{ lines: 60 },
		);
	});
});

describe.skipIf(REVIEW_CHROME === undefined)("the rail's row", () => {
	const withPage = (
		run: (page: Page, fixture: ReviewPageFixture) => Promise<void>,
		options: SnapshotOptions = {},
	): Promise<void> => withReviewPage(browser, run, options);

	test("a row's state takes no line of its own, and no rule marks its left edge", async () => {
		await withPage(
			async (page) => {
				const heights = (): Promise<number[]> =>
					page.evaluate(() => {
						const dom = globalThis as unknown as ReviewDom;
						return Array.from(dom.document.querySelectorAll(".cb-rail-row"), (row) =>
							Math.round(row.getBoundingClientRect().height),
						);
					});
				const before = await heights();
				await page.evaluate(() => {
					const dom = globalThis as unknown as ReviewDom;
					for (const notes of Array.from(dom.document.querySelectorAll(".cb-rail-row__notes"))) notes.hidden = true;
				});
				expect(await heights(), "the state word spends a line of its own").toEqual(before);
				expect(before[0], "every row is the same height").toBe(before[1]);

				const edges = await page.evaluate(() => {
					const dom = globalThis as unknown as ReviewDom;
					return Array.from(dom.document.querySelectorAll(".cb-rail-row, .rv-file__head"), (node) => {
						const style = dom.getComputedStyle(node);
						return { left: style.borderLeftWidth, top: style.borderTopWidth };
					});
				});
				expect(
					edges.filter((edge) => edge.left !== edge.top),
					"a left rule the other edges do not share",
				).toEqual([]);
			},
			{ second: true },
		);
	});

	test("marking a file reviewed keeps the row's text and moves the state into its title", async () => {
		await withPage(
			async (page) => {
				const before = await page.locator(".cb-rail-row").first().textContent();
				await page.locator("[data-reviewed]").first().check();
				await page.waitForSelector('.cb-rail-row[data-state="reviewed"]', { timeout: REVIEW_PAINT_MS });
				const row = page.locator(".cb-rail-row").first();
				expect(await row.textContent()).toBe(before);
				expect(await row.getAttribute("title")).toContain("marked reviewed");
			},
			{ second: true },
		);
	});

	test("the count fits the name's line on a phone-width page", async () => {
		await withPage(
			async (page) => {
				await startComment(page, "one note");
				await page.locator(".bf-composer__row .bf-btn--primary").click();
				await page.waitForSelector(".rv-thread", { timeout: REVIEW_PAINT_MS });
				await page.setViewportSize({ width: 420, height: 844 });
				const measured = await page.evaluate(() => {
					const dom = globalThis as unknown as ReviewDom;
					const row = dom.document.querySelector(".cb-rail-row");
					const count = row?.querySelector(".cb-rail-row__notes") ?? null;
					if (row === null || count === null) return null;
					const box = count.getBoundingClientRect();
					const outer = row.getBoundingClientRect();
					return {
						visible: !count.hidden && box.width > 0 && box.right <= outer.right + 1,
						clipped: count.scrollWidth > count.clientWidth,
						overflow: row.scrollWidth > row.clientWidth,
					};
				});
				expect(measured, "the rail row was not drawn").not.toBeNull();
				expect(measured?.visible, "the count is inside the row").toBe(true);
				expect(measured?.clipped, "the count is not ellipsized").toBe(false);
				expect(measured?.overflow, "the row does not overflow").toBe(false);
			},
			{ second: true },
		);
	});

	test("a mark moves the rail's progress and leaves the footer alone", async () => {
		await withPage(
			async (page) => {
				const facts = await page.locator("#cb-facts").textContent();
				expect(await page.locator("#cb-progress").textContent()).toContain("0 of ");
				await page.keyboard.press("j");
				await page.keyboard.press("m");
				await page.waitForSelector('.cb-rail-row[data-state="reviewed"]', { timeout: REVIEW_PAINT_MS });
				expect(await page.locator("#cb-progress").textContent()).toContain("1 of ");
				expect(await page.locator("#cb-facts").textContent()).toBe(facts);
			},
			{ start: 17 },
		);
	});

	test("a focused page's count and progress name the whole scope", async () => {
		await withPage(
			async (page, fixture) => {
				await page.goto(fixture.at({ file: "a.ts" }), { waitUntil: "load" });
				await page.waitForSelector("#cb-filter", { timeout: REVIEW_PAINT_MS });
				await page.locator("#cb-filter").fill("zzz");
				expect(await page.locator("#cb-count").textContent()).toBe("0 of 2 files");
				await page.locator("#cb-filter").fill("");
				expect(await page.locator("#cb-count").textContent()).toBe("1 of 2 files");
				await page
					.locator('.rv-file[data-path="a.ts"] .bf-diff-line--add .browse-diff-no')
					.filter({ hasText: /^\d+$/ })
					.first()
					.click();
				await page.keyboard.press("m");
				await page.waitForSelector('.cb-rail-row[data-state="reviewed"]', { timeout: REVIEW_PAINT_MS });
				expect(await page.locator("#cb-progress").textContent()).toBe("1 of 2 reviewed");
			},
			{ second: true },
		);
	});
});
