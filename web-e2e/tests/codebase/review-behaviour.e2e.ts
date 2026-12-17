/**
 * The review page's reading and place, in a browser.
 *
 * Carries the retired browser suites `interaction.test.ts` and `place.test.ts`: the cursor, the
 * rail following the scroll, a reload's restored place, the reading line, tail room, hunk jumps
 * and the two keys' filename scopes.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Browser as TestBrowser, Page } from "@playwright/test";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";
import {
	launchReviewBrowser,
	REVIEW_CHROME,
	REVIEW_PAINT_MS,
	type ReviewDom,
	type ReviewPageFixture,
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

describe.skipIf(REVIEW_CHROME === undefined)("the review page's reading", () => {
	const withPage = (
		run: (page: Page, fixture: ReviewPageFixture) => Promise<void>,
		options: SnapshotOptions = {},
	): Promise<void> => withReviewPage(browser, run, options);

	test("a rail click moves the file without selecting a line", async () => {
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
	});

	test("j puts the cursor on the first line the diff shows, not line 1", async () => {
		await withPage(
			async (page) => {
				await page.keyboard.press("j");
				expect(await page.locator("[data-picked='true']").count()).toBe(1);
				expect(await page.locator("#rv-selbar-ref").textContent()).toBe("a.ts:17");
				expect((await page.evaluate("document.activeElement.className")) as string).toContain("bf-diff-line");
			},
			{ start: 17 },
		);
	});

	test("the arrows move the cursor, and a move crosses into the next visible file", async () => {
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
	});

	test("Enter and c comment at the cursor", async () => {
		await withPage(
			async (page) => {
				await page.keyboard.press("j");
				await page.keyboard.press("Enter");
				expect(await page.locator(".bf-composer__head").textContent()).toContain("a.ts:17");
				await page.keyboard.press("Escape");
				expect(await page.locator(".bf-textarea").count()).toBe(0);
				await page.keyboard.press("c");
				expect(await page.locator(".bf-composer__head").textContent()).toContain("a.ts:17");
			},
			{ start: 17 },
		);
	});

	test("m marks the current file, and its box names it", async () => {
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
	});

	test("the rail marks the file in view while scrolling", async () => {
		await withPage(
			async (page) => {
				await page.evaluate('document.querySelectorAll(".rv-file")[1].scrollIntoView({ block: "start" })');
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
	});

	test("a key move brings the rail's current row into view", async () => {
		await withPage(
			async (page, fixture) => {
				await page.goto(`${fixture.url}#rv-file-21:840`, { waitUntil: "load" });
				await page.reload({ waitUntil: "load" });
				await page.waitForSelector("#cb-filter", { timeout: REVIEW_PAINT_MS });
				await page.waitForFunction(
					() =>
						(globalThis as unknown as ReviewDom).document.getElementById("rv-selbar-ref")?.textContent === "f22.ts:840",
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				await page.keyboard.press("j");
				await page.keyboard.press("j");
				await page.keyboard.press("j");
				await page.waitForFunction(
					() =>
						(globalThis as unknown as ReviewDom).document
							.querySelector('.cb-rail-row[aria-current="true"]')
							?.getAttribute("data-path") === "f23.ts",
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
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
	});

	test("a reload restores the cursor from the place", async () => {
		await withPage(
			async (page) => {
				await page.keyboard.press("j");
				expect(await page.locator("#rv-selbar-ref").textContent()).toBe("a.ts:17");
				await page.reload({ waitUntil: "load" });
				await page.waitForSelector("#cb-filter", { timeout: REVIEW_PAINT_MS });
				await page.waitForFunction(
					() =>
						(globalThis as unknown as ReviewDom).document.getElementById("rv-selbar-ref")?.textContent === "a.ts:17",
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				expect(await page.locator("#rv-selbar-ref").textContent()).toBe("a.ts:17");
				expect(await page.locator("[data-picked='true']").count()).toBe(1);
			},
			{ start: 17 },
		);
	});

	test("a hash naming a file the render dropped falls back to the first section", async () => {
		await withPage(
			async (page, fixture) => {
				await page.goto(`${fixture.url}#rv-file-9`, { waitUntil: "load" });
				await page.reload({ waitUntil: "load" });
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
	});

	test("a click on the old number selects the row and the bar names the new one, marked", async () => {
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
				await numbers.nth(1).click();
				expect(await page.locator("#rv-selbar-ref").textContent()).toBe("a.ts:17");
				expect(await page.locator('[data-anchor="true"]').count()).toBe(1);
				expect(await numbers.nth(1).getAttribute("data-anchor")).toBe("true");
			},
			{ start: 16, skew: 1 },
		);
	});

	test("a removed row anchors to its old number, and the bar says so", async () => {
		await withPage(
			async (page) => {
				const numbers = page.locator(".bf-diff-line--del").first().locator(".browse-diff-no");
				await numbers.nth(0).click();
				expect(await page.locator("#rv-selbar-ref").textContent()).toBe("a.ts:17 (old)");
				expect(await page.locator('[data-anchor="true"]').count()).toBe(1);
				expect(await numbers.nth(0).getAttribute("data-anchor")).toBe("true");
				expect(await numbers.nth(1).textContent()).toBe("");
				expect(await numbers.nth(1).getAttribute("title")).toBeNull();
			},
			{ start: 17, paired: true },
		);
	});

	test("? opens the shortcut sheet, and Escape closes it", async () => {
		await withPage(async (page) => {
			await page.keyboard.type("?");
			await page.locator("#keys-dialog").waitFor({ state: "visible", timeout: REVIEW_PAINT_MS });
			await page.keyboard.press("Escape");
			await page.locator("#keys-dialog").waitFor({ state: "hidden", timeout: REVIEW_PAINT_MS });
		});
	});

	test("the send dialog owns the keyboard: m, c and j act on nothing behind it", async () => {
		await withPage(
			async (page) => {
				await startComment(page, "is this ceiling right?");
				await page.locator("#rv-send").click();
				await page.locator("#rv-send-dialog").waitFor({ state: "visible", timeout: REVIEW_PAINT_MS });
				expect((await page.evaluate("document.activeElement.id")) as string).toBe("rv-send-confirm");
				const hash = (await page.evaluate("location.hash")) as string;
				const picked = await page.locator("[data-picked='true']").count();
				await page.keyboard.press("m");
				await page.keyboard.press("c");
				await page.keyboard.press("j");
				expect((await page.evaluate("location.hash")) as string).toBe(hash);
				expect(await page.locator("[data-picked='true']").count()).toBe(picked);
				expect((await page.evaluate("document.activeElement.id")) as string).toBe("rv-send-confirm");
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
				expect(await page.locator("[data-reviewed='a.ts']").isChecked()).toBe(false);
				expect(await page.locator(".rv-compose").count()).toBe(0);
			},
			{ second: true },
		);
	});
});

describe.skipIf(REVIEW_CHROME === undefined)("the review page's place", () => {
	interface Place {
		scroll: number;
		max: number;
		offset: number | null;
		headPinned: boolean;
		headHeight: number;
		headLever: number;
		hunkMargin: number;
		ref: string;
		hash: string;
		toast: string;
		path: string;
		changed: boolean;
	}

	function placeOf(page: Page): Promise<Place> {
		return page.evaluate(`(function () {
		var doc = document;
		var main = doc.getElementById("rv-main");
		var box = main.getBoundingClientRect();
		var picked = doc.querySelector('[data-picked="true"]');
		var section = picked ? picked.closest(".rv-file") : null;
		var head = section ? section.querySelector(".rv-file__head") : null;
		var height = head ? head.offsetHeight : 0;
		var lever = section ? section.style.getPropertyValue("--diff-head-h") : "";
		var hunk = section ? section.querySelector(".bf-diff-line--hunk") : null;
		var line = box.top + height + (main.clientHeight - height) / 3;
		var rect = picked ? picked.getBoundingClientRect() : null;
		return {
			scroll: Math.round(main.scrollTop),
			max: Math.round(main.scrollHeight - main.clientHeight),
			offset: rect ? Math.round((rect.top - line) * 10) / 10 : null,
			headPinned: head ? Math.abs(head.getBoundingClientRect().top - box.top) <= 1 : false,
			headHeight: height,
			headLever: parseFloat(lever) || 0,
			hunkMargin: hunk ? parseFloat(doc.defaultView.getComputedStyle(hunk).scrollMarginTop) || 0 : 0,
			ref: doc.getElementById("rv-selbar-ref").textContent,
			hash: location.hash,
			toast: doc.getElementById("rv-toast").textContent,
			path: section ? section.getAttribute("data-path") : "",
			changed: picked ? picked.className.indexOf("bf-diff-line--ctx") < 0 : false
		};
	})()`) as Promise<Place>;
	}

	interface AnchorDom {
		document: {
			head: { appendChild(node: unknown): void } | null;
			createElement(tag: string): { textContent: string };
		};
		MutationObserver: new (
			callback: () => void,
		) => {
			observe(target: unknown, options: unknown): void;
			disconnect(): void;
		};
	}

	function nextPlace(page: Page): Promise<void> {
		return page
			.waitForFunction(
				() => {
					const doc = (globalThis as unknown as ReviewDom).document;
					const row = doc.querySelector("[data-picked='true']");
					return row !== null && (doc.getElementById("rv-selbar-ref")?.textContent ?? "") !== "";
				},
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			)
			.then(() => undefined);
	}

	const withPage = (
		run: (page: Page, fixture: ReviewPageFixture) => Promise<void>,
		options: SnapshotOptions = {},
	): Promise<void> => withReviewPage(browser, run, options);

	test("a deep link lands the row on the reading line, with its file's lines above it", async () => {
		await withPage(
			async (page, fixture) => {
				await page.goto(`${fixture.url}#rv-file-1:60`, { waitUntil: "load" });
				await page.reload({ waitUntil: "load" });
				await nextPlace(page);
				const place = await placeOf(page);
				expect(place.path).toBe("f2.ts");
				expect(place.ref).toBe("f2.ts:60");
				expect(place.offset, "the row sits on the reading line").toBeGreaterThanOrEqual(-1);
				expect(place.offset).toBeLessThanOrEqual(1);
				expect(place.scroll, "the file's lines above it are reachable").toBeGreaterThan(0);
				expect(place.headPinned, "the file's head is pinned above the row").toBe(true);
			},
			{ files: 3, lines: 40 },
		);
	});

	test("the review's last line reaches the reading line, short of the scroll's end", async () => {
		await withPage(
			async (page, fixture) => {
				await page.goto(`${fixture.url}#rv-file-2:120`, { waitUntil: "load" });
				await page.reload({ waitUntil: "load" });
				await nextPlace(page);
				const place = await placeOf(page);
				expect(place.ref).toBe("f3.ts:120");
				expect(place.offset, "the last row still lands on the line").toBeGreaterThanOrEqual(-1);
				expect(place.offset).toBeLessThanOrEqual(1);
				expect(place.scroll, "the tail, not the content's end, decides the place").toBeLessThan(place.max);
			},
			{ files: 3, lines: 40 },
		);
	});

	test("a hunk jump moves the place to the changed row, and the end says no more", async () => {
		await withPage(
			async (page) => {
				await page.keyboard.press("]");
				await nextPlace(page);
				const first = await placeOf(page);
				expect(first.ref, "the jump lands on the hunk's first changed row").toBe("f2.ts:80");
				expect(first.changed, "and on a changed row, not a context line").toBe(true);
				expect(first.offset).toBeGreaterThanOrEqual(-1);
				expect(first.offset).toBeLessThanOrEqual(1);
				expect(first.hash).toBe("#rv-file-1:80");
				expect(first.path, "the rail follows the jump").toBe("f2.ts");

				await page.keyboard.press("]");
				await page.waitForFunction(
					() =>
						(globalThis as unknown as ReviewDom).document.getElementById("rv-selbar-ref")?.textContent === "f3.ts:120",
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				const last = await placeOf(page);
				expect(last.path).toBe("f3.ts");
				expect(last.changed).toBe(true);

				await page.keyboard.press("]");
				await page.waitForFunction(
					() =>
						(globalThis as unknown as ReviewDom).document.getElementById("rv-toast")?.textContent === "No more changes",
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				const after = await placeOf(page);
				expect(after.ref).toBe("f3.ts:120");
				expect(after.hash).toBe("#rv-file-2:120");
			},
			{ files: 3, lines: 40 },
		);
	});

	test("n stays inside the file while ] crosses into the next one", async () => {
		await withPage(
			async (page) => {
				await page.keyboard.press("]");
				await nextPlace(page);
				expect((await placeOf(page)).ref).toBe("f2.ts:80");

				await page.keyboard.press("n");
				await page.waitForFunction(
					() =>
						(globalThis as unknown as ReviewDom).document.getElementById("rv-toast")?.textContent ===
						"No more changes in f2.ts",
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				const inside = await placeOf(page);
				expect(inside.ref, "the place did not move past its file").toBe("f2.ts:80");
				expect(inside.path).toBe("f2.ts");

				await page.keyboard.press("]");
				await page.waitForFunction(
					() =>
						(globalThis as unknown as ReviewDom).document.getElementById("rv-selbar-ref")?.textContent === "f3.ts:120",
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				expect((await placeOf(page)).path, "the review-wide key crossed the file").toBe("f3.ts");
			},
			{ files: 3, lines: 40 },
		);
	});

	test("a hash-only navigation restores the place", async () => {
		await withPage(
			async (page) => {
				await page.evaluate('location.hash = "#rv-file-1:60"');
				await page.waitForFunction(
					() =>
						(globalThis as unknown as ReviewDom).document.getElementById("rv-selbar-ref")?.textContent === "f2.ts:60",
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				const place = await placeOf(page);
				expect(place.offset).toBeGreaterThanOrEqual(-1);
				expect(place.offset).toBeLessThanOrEqual(1);
				expect(place.hash, "the hash the reader typed is the place").toBe("#rv-file-1:60");
			},
			{ files: 3, lines: 40 },
		);
	});

	test("a restored draft above the line leaves the line on the reading line", async () => {
		await withPage(
			async (page, fixture) => {
				await page.keyboard.press("j");
				await page.keyboard.press("Enter");
				await page.locator(".bf-textarea").waitFor({ timeout: REVIEW_PAINT_MS });
				await page.keyboard.type("unsent note");
				await page.addInitScript(() => {
					const host = globalThis as unknown as AnchorDom;
					let seen: { observe(target: unknown, options: unknown): void; disconnect(): void };
					seen = new host.MutationObserver(() => {
						if (host.document.head === null) return;
						const style = host.document.createElement("style");
						style.textContent = ".rv-main{overflow-anchor:none}";
						host.document.head.appendChild(style);
						seen.disconnect();
					});
					seen.observe(host.document, { childList: true, subtree: true });
				});
				await page.goto(`${fixture.url}#rv-file-1:60`, { waitUntil: "load" });
				await page.reload({ waitUntil: "load" });
				await nextPlace(page);
				const place = await placeOf(page);
				expect(place.ref).toBe("f2.ts:60");
				expect(place.offset, "the restored composer did not push the line down").toBeGreaterThanOrEqual(-1);
				expect(place.offset).toBeLessThanOrEqual(1);
			},
			{ files: 3, lines: 40 },
		);
	});

	test("a hunk jump lands on the reading line at 390 too", async () => {
		await withPage(
			async (page) => {
				await page.setViewportSize({ width: 390, height: 844 });
				await page.waitForFunction(
					() => {
						const doc = (globalThis as unknown as ReviewDom).document;
						const side = doc.querySelector("details.bf-app__sidebar");
						if (side !== null && side.getAttribute("open") !== null) return false;
						const section = doc.querySelector(".rv-file");
						const head = section?.querySelector(".rv-file__head");
						if (section === null || head === null || head === undefined) return false;
						return section.style.getPropertyValue("--diff-head-h") === `${head.offsetHeight}px`;
					},
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				await page.keyboard.press("]");
				await nextPlace(page);
				const place = await placeOf(page);
				expect(place.ref).toBe("f2.ts:80");
				expect(place.headLever, "the section writes the kit's head-height lever").toBe(place.headHeight);
				expect(place.hunkMargin, "the hunk clears the pinned head by that lever").toBe(place.headHeight);
				expect(place.offset).toBeGreaterThanOrEqual(-1);
				expect(place.offset).toBeLessThanOrEqual(1);
			},
			{ files: 3, lines: 40 },
		);
	});

	test("a crossing's line in the query places the cursor when the hash names nothing", async () => {
		await withPage(async (page, fixture) => {
			await page.goto(fixture.at({ file: "a.ts", line: "2" }), { waitUntil: "load" });
			await page.waitForSelector('[data-picked="true"]', { timeout: REVIEW_PAINT_MS });
			expect((await page.evaluate("location.hash")) as string).toBe("#rv-file-0:2");
		}, {});
	});
});
