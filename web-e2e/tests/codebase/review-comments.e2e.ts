/**
 * The review page's comments, in a browser: their faces, their threads and the writes that make them.
 *
 * Carries the retired browser suites `face.test.ts`, `threads.test.ts` and `writes.test.ts`.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Browser as TestBrowser, Page } from "@playwright/test";
import { MAX_COMMENTS } from "@gavin-hu/pi-bytefly-code/extensions/codebase/comment/store.ts";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";
import {
	launchReviewBrowser,
	reloadReview,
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

describe.skipIf(REVIEW_CHROME === undefined)("the review page's comment faces", () => {
	async function openComposer(page: Page): Promise<void> {
		await page.locator(".bf-diff-line--add .browse-diff-no").filter({ hasText: /^\d+$/ }).first().click();
		await page.locator("#rv-sel-comment").click();
		await page.waitForSelector(".bf-textarea", { timeout: REVIEW_PAINT_MS });
	}

	async function faceOf(page: Page, selector: string): Promise<string> {
		return page.evaluate((sel) => {
			const view = globalThis as unknown as {
				document: { querySelector(s: string): unknown };
				getComputedStyle(node: unknown): { fontFamily: string };
			};
			return view.getComputedStyle(view.document.querySelector(sel)).fontFamily;
		}, selector);
	}

	async function widthsOf(page: Page, selector: string): Promise<{ scrollWidth: number; clientWidth: number }> {
		return page.evaluate((sel) => {
			const view = globalThis as unknown as {
				document: { querySelector(s: string): { scrollWidth: number; clientWidth: number } | null };
			};
			const node = view.document.querySelector(sel);
			return { scrollWidth: node === null ? -1 : node.scrollWidth, clientWidth: node === null ? -1 : node.clientWidth };
		}, selector);
	}

	async function seedQuotedComment(page: Page): Promise<number> {
		const island = JSON.parse((await page.locator("#rv-data").textContent()) ?? "{}") as {
			token: string;
			rev: string;
		};
		return page.evaluate(
			(payload) => {
				const view = globalThis as unknown as {
					document: { documentElement: { getAttribute(name: string): string | null } };
					fetch(input: string, init: unknown): Promise<{ status: number }>;
				};
				const base = view.document.documentElement.getAttribute("data-base") ?? "";
				return view
					.fetch(`${base}/api/comment`, {
						method: "POST",
						headers: { "content-type": "application/json" },
						body: JSON.stringify(payload),
					})
					.then((answer) => answer.status);
			},
			{
				token: island.token,
				rev: island.rev,
				comment: {
					rel: "a.ts",
					line: 3,
					side: "new",
					quote: "const three = 3;",
					body: "Two sentences of prose, so the thread reads as a paragraph instead of as code. The second gives the wrap something to do at the narrow width.",
				},
			},
		);
	}

	test("a comment's thread is prose in the page's face, and the code it quotes stays code", async () => {
		await withReviewPage(browser, async (page) => {
			expect(await seedQuotedComment(page), "the page's own route took the comment").toBe(200);
			await reloadReview(page);
			await page.waitForSelector(".rv-thread", { timeout: REVIEW_PAINT_MS });

			const prose = await faceOf(page, "body");
			const thread = await faceOf(page, ".rv-thread .bf-comment__body");
			expect(thread, "the thread is prose, like the page it sits in").toBe(prose);

			await openComposer(page);
			expect(await faceOf(page, ".bf-textarea"), "the composer and the thread agree").toBe(thread);
			await page.locator(".bf-composer__row .bf-btn--ghost").click();

			const code = await faceOf(page, "pre.rv-diff");
			expect(await faceOf(page, ".rv-thread .bf-comment__quote"), "a quoted line is code").toBe(code);
			expect(thread, "and the prose beside it is not").not.toBe(code);

			await page.locator("#rv-send").click();
			await page.waitForSelector(".bf-option__text", { timeout: REVIEW_PAINT_MS });
			expect(await faceOf(page, ".bf-option__text"), "the dialog's comment is prose").toBe(prose);
			expect(await faceOf(page, ".bf-option__ref"), "the path it names is code").toBe(code);
			await page.locator("#rv-send-close").click();

			for (const width of [1280, 420]) {
				if (width !== 1280) await page.setViewportSize({ width, height: 900 });
				const box = await widthsOf(page, ".rv-thread");
				expect(box.scrollWidth, `the thread at ${width}px wraps`).toBeLessThanOrEqual(box.clientWidth);
				expect(await faceOf(page, ".rv-thread .bf-comment__body"), `the thread at ${width}px is prose`).toBe(prose);
			}
		});
	});
});

describe.skipIf(REVIEW_CHROME === undefined)("the review page's threads", () => {
	const withPage = (
		run: (page: Page, fixture: ReviewPageFixture) => Promise<void>,
		options: SnapshotOptions = {},
		seed: readonly SeedComment[] = [],
	): Promise<void> => withReviewPage(browser, run, options, seed);

	test("comments on one line read oldest first, and a reply sits under its comment", async () => {
		await withPage(async (page) => {
			await startComment(page, "older");
			await page.locator(".bf-composer__row .bf-btn--primary").click();
			await page.waitForSelector(".rv-thread", { timeout: REVIEW_PAINT_MS });
			await startComment(page, "newer");
			await page.locator(".bf-composer__row .bf-btn--primary").click();
			await page.waitForFunction(
				() => (globalThis as unknown as ReviewDom).document.querySelectorAll(".rv-thread").length === 2,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.locator(".rv-thread .bf-comment__body").allTextContents()).toEqual(["older", "newer"]);

			await page.locator(".rv-thread", { hasText: "older" }).locator("button", { hasText: "reply" }).click();
			await page.locator(".bf-textarea").fill("answering older");
			await page.locator(".bf-composer__row .bf-btn--primary").click();
			await page.waitForFunction(
				() => (globalThis as unknown as ReviewDom).document.querySelectorAll(".rv-thread").length === 3,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.locator(".rv-thread .bf-comment__body").allTextContents()).toEqual([
				"older",
				"answering older",
				"newer",
			]);
			expect(await page.locator(".rv-thread[data-parent] .bf-comment__body").textContent()).toBe("answering older");
			expect(await page.locator(".rv-thread[data-parent] .bf-comment__row button").count()).toBe(1);
			expect(await page.locator(".rv-thread[data-parent] .bf-comment__row button").textContent()).toBe("delete");
		});
	});

	test("reply adopts the composer already open on the line", async () => {
		await withPage(async (page) => {
			await startComment(page, "older");
			await page.locator(".bf-composer__row .bf-btn--primary").click();
			await page.waitForSelector(".rv-thread", { timeout: REVIEW_PAINT_MS });
			await startComment(page, "typed as a comment");
			expect(await page.locator(".bf-composer__head").textContent()).toContain("comment on a.ts:3");

			await page.locator(".rv-thread").first().locator("button", { hasText: "reply" }).click();
			await page.waitForFunction(
				() =>
					(globalThis as unknown as ReviewDom).document
						.querySelector(".bf-composer__head")
						?.textContent?.startsWith("reply on") === true,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.locator(".bf-composer__head").textContent()).toContain("reply on a.ts:3");
			await page.locator(".bf-composer__row .bf-btn--primary").click();
			await page.waitForFunction(
				() => (globalThis as unknown as ReviewDom).document.querySelectorAll(".rv-thread[data-parent]").length === 1,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.locator(".rv-thread[data-parent] .bf-comment__body").textContent()).toBe("typed as a comment");
		});
	});

	test("a reply whose parent is deleted reads as a comment, on the write and after a reload", async () => {
		await withPage(async (page) => {
			await startComment(page, "older");
			await page.locator(".bf-composer__row .bf-btn--primary").click();
			await page.waitForSelector(".rv-thread", { timeout: REVIEW_PAINT_MS });
			await page.locator(".rv-thread").first().locator("button", { hasText: "reply" }).click();
			await page.locator(".bf-textarea").fill("answering older");
			await page.locator(".bf-composer__row .bf-btn--primary").click();
			await page.waitForFunction(
				() => (globalThis as unknown as ReviewDom).document.querySelectorAll(".rv-thread").length === 2,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.locator(".rv-thread[data-parent]").count()).toBe(1);

			await page.locator(".rv-thread").first().locator("button", { hasText: "delete" }).click();
			await page.waitForFunction(
				() => (globalThis as unknown as ReviewDom).document.querySelectorAll(".rv-thread").length === 1,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.locator(".rv-thread .bf-comment__body").textContent()).toBe("answering older");
			expect(await page.locator(".rv-thread[data-parent]").count()).toBe(0);

			await reloadReview(page);
			expect(await page.locator(".rv-thread").count()).toBe(1);
			expect(await page.locator(".rv-thread[data-parent]").count()).toBe(0);
		});
	});

	test("reply and delete name the comment they act on, not only what they do", async () => {
		await withPage(async (page) => {
			await startComment(page, "older");
			await page.locator(".bf-composer__row .bf-btn--primary").click();
			await page.waitForSelector(".rv-thread", { timeout: REVIEW_PAINT_MS });
			await startComment(page, "newer");
			await page.locator(".bf-composer__row .bf-btn--primary").click();
			await page.waitForFunction(
				() => (globalThis as unknown as ReviewDom).document.querySelectorAll(".rv-thread").length === 2,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			const labels: Array<string | null> = [];
			for (let index = 0; index < 4; index += 1) {
				labels.push(await page.locator(".rv-thread .bf-comment__row button").nth(index).getAttribute("aria-label"));
			}
			expect(labels).toEqual([
				'Reply to the comment on a.ts:3 — "older"',
				'Delete the comment on a.ts:3 — "older"',
				'Reply to the comment on a.ts:3 — "newer"',
				'Delete the comment on a.ts:3 — "newer"',
			]);
		});
	});

	test("an orphaned comment on a deleted line is listed with the ref the terminal prints", async () => {
		await withPage(
			async (page) => {
				expect(await page.locator("#rv-orphans").isVisible()).toBe(true);
				expect(await page.locator(".rv-orphans__ref").textContent()).toBe("a.ts:3 (old)");
			},
			{ start: 17 },
			[{ rel: "a.ts", line: 3, side: "old", body: "written on a deleted line" }],
		);
	});

	test("a press on one line takes the span away from the composer already open", async () => {
		await withPage(async (page) => {
			const rows = page.locator(".bf-diff-line--ctx");
			await rows.nth(0).locator(".browse-diff-no").nth(1).click();
			await page.keyboard.press("Shift+ArrowDown");
			await page.keyboard.press("Enter");
			await page.locator(".rv-compose").waitFor({ timeout: REVIEW_PAINT_MS });
			expect(await page.locator(".rv-compose").getAttribute("data-end-line")).toBe("2");
			expect(await page.locator(".bf-composer__head").textContent()).toContain("a.ts:1-2");
			await rows.nth(0).locator(".browse-diff-no").nth(1).click();
			await page.keyboard.press("c");
			await page.waitForFunction(
				() =>
					(
						globalThis as unknown as {
							document: { querySelector(selector: string): { getAttribute(name: string): string | null } | null };
						}
					).document
						.querySelector(".rv-compose")
						?.getAttribute("data-end-line") === null,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.locator(".rv-compose").count()).toBe(1);
			expect(await page.locator(".bf-composer__head").textContent()).toContain("a.ts:1");
			expect(await page.locator(".bf-composer__head").textContent()).not.toContain("-2");
			expect(await page.locator(".rv-compose").getAttribute("data-quote")).toBeNull();
		});
	});
});

describe.skipIf(REVIEW_CHROME === undefined)("the review page's writes", () => {
	const withPage = (
		run: (page: Page, fixture: ReviewPageFixture) => Promise<void>,
		options: SnapshotOptions = {},
		seed: readonly SeedComment[] = [],
	): Promise<void> => withReviewPage(browser, run, options, seed);

	test("a write against a moved diff reveals the reload chip and keeps the text", async () => {
		await withPage(async (page, fixture) => {
			await startComment(page, "stale note");
			fixture.move();
			await page.locator(".bf-composer__row .bf-btn--primary").click();

			await page.waitForSelector("#reload-hint", { state: "visible", timeout: REVIEW_PAINT_MS });
			expect(await page.locator("#rv-toast").textContent()).toContain("reload");
			expect(await page.locator(".bf-textarea").inputValue()).toBe("stale note");
		});
	});

	test("Send carries the comment still being typed, and the dialog names it", async () => {
		await withPage(async (page) => {
			await startComment(page, "saved one");
			await page.locator(".bf-composer__row .bf-btn--primary").click();
			await page.waitForSelector(".rv-thread", { timeout: REVIEW_PAINT_MS });

			await page
				.locator(".bf-diff-line")
				.nth(1)
				.locator(".browse-diff-no")
				.filter({ hasText: /^\d+$/ })
				.first()
				.click();
			await page.locator("#rv-sel-comment").click();
			await page.locator(".bf-textarea").fill("still typing this");
			expect(await page.locator("#rv-send").textContent()).toBe("Send feedback 2");

			await page.locator("#rv-send").click();
			await page.waitForFunction(
				() => (globalThis as unknown as ReviewDom).document.querySelector("#rv-send-dialog")?.hidden === false,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.locator("#rv-send-list .bf-option__text").allTextContents()).toEqual([
				"saved one",
				"still typing this",
			]);

			await page.locator("#rv-send-confirm").click();
			await page.waitForFunction(
				() =>
					(globalThis as unknown as ReviewDom).document.querySelector("#rv-toast")?.textContent?.includes("sent") ===
					true,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.locator(".rv-compose").count()).toBe(0);
			await reloadReview(page);
			expect(await page.locator(".rv-compose").count()).toBe(0);
			expect(await page.locator("#rv-send").textContent()).toBe("Send feedback 0");
		});
	});

	test("a flush that stops halfway keeps the dialog shut and the rest in place", async () => {
		const seed = Array.from({ length: MAX_COMMENTS - 1 }, (_unused, index) => ({
			rel: "a.ts",
			line: 17,
			body: `seed ${index}`,
		}));
		await withPage(
			async (page) => {
				await page
					.locator(".bf-diff-line")
					.nth(1)
					.locator(".browse-diff-no")
					.filter({ hasText: /^\d+$/ })
					.first()
					.click();
				await page.locator("#rv-sel-comment").click();
				await page.locator(".bf-textarea").fill("the two hundredth");
				await page.locator(".bf-diff-line--add .browse-diff-no").filter({ hasText: /^\d+$/ }).first().click();
				await page.locator("#rv-sel-comment").click();
				await page.locator(".rv-compose", { hasText: "a.ts:19" }).locator(".bf-textarea").fill("over the cap");
				expect(await page.locator("#rv-send").textContent()).toBe(`Send feedback ${MAX_COMMENTS + 1}`);

				await page.locator("#rv-send").click();
				await page.waitForFunction(
					() =>
						(globalThis as unknown as ReviewDom).document
							.querySelector("#rv-toast")
							?.textContent?.includes("at most 200 comments") === true,
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				expect(await page.locator("#rv-send-dialog").isVisible()).toBe(false);
				expect(await page.locator(".rv-compose").count()).toBe(1);
				expect(await page.locator(".bf-textarea").inputValue()).toBe("over the cap");
				expect(await page.locator("#rv-send").textContent()).toBe(`Send feedback ${MAX_COMMENTS + 1}`);
			},
			{ start: 17 },
			seed,
		);
	});

	test("a span is what the selection names, and the thread quotes its rows", async () => {
		await withPage(
			async (page) => {
				await page
					.locator(".bf-diff-line")
					.nth(1)
					.locator(".browse-diff-no")
					.filter({ hasText: /^\d+$/ })
					.first()
					.click();
				await page
					.locator(".bf-diff-line--add .browse-diff-no")
					.filter({ hasText: /^\d+$/ })
					.first()
					.click({ modifiers: ["Shift"] });
				expect(await page.locator("#rv-selbar-ref").textContent()).toBe("a.ts:17-19");

				await page.keyboard.press("c");
				expect(await page.locator(".bf-composer__head").textContent()).toContain("comment on a.ts:17-19");
				await page.locator(".bf-textarea").fill("these three");
				await page.locator(".bf-composer__row .bf-btn--primary").click();
				await page.waitForSelector(".rv-thread", { timeout: REVIEW_PAINT_MS });

				expect(await page.locator(".rv-thread .bf-comment__quote").textContent()).toBe(
					"const one = 1;\nconst two = 2;\nconst three = 3;",
				);
				await page.locator("#rv-send").click();
				await page.waitForFunction(
					() => (globalThis as unknown as ReviewDom).document.querySelector("#rv-send-dialog")?.hidden === false,
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				expect(await page.locator("#rv-send-list .bf-option__ref").textContent()).toBe("a.ts:17-19");

				await reloadReview(page);
				expect(await page.locator(".rv-thread .bf-comment__quote").textContent()).toContain("const two = 2;");
			},
			{ start: 17 },
		);
	});

	test("a selection across the two sides opens no composer, and says why", async () => {
		await withPage(
			async (page) => {
				await page.locator(".bf-diff-line--del .browse-diff-no").filter({ hasText: /^\d+$/ }).first().click();
				await page
					.locator(".bf-diff-line--add .browse-diff-no")
					.filter({ hasText: /^\d+$/ })
					.first()
					.click({ modifiers: ["Shift"] });
				await page.keyboard.press("c");
				await page.waitForFunction(
					() =>
						(globalThis as unknown as ReviewDom).document
							.querySelector("#rv-toast")
							?.textContent?.includes("A range stays on one side of the diff") === true,
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				expect(await page.locator(".rv-compose").count()).toBe(0);
			},
			{ start: 17, paired: true },
		);
	});

	test("a shift-click writes the place, so a reload lands on the line it clicked", async () => {
		await withPage(
			async (page) => {
				await page.keyboard.press("j");
				await page
					.locator('.rv-file[data-path="a.ts"] .bf-diff-line--add .browse-diff-no')
					.filter({ hasText: /^\d+$/ })
					.first()
					.click({ modifiers: ["Shift"] });
				await reloadReview(page);
				expect(await page.locator("#rv-selbar-ref").textContent()).toBe("a.ts:19");
			},
			{ start: 17 },
		);
	});

	test("a shift-click in another file starts a new selection, not a span across files", async () => {
		await withPage(
			async (page) => {
				await page
					.locator('.rv-file[data-path="a.ts"] .bf-diff-line--add .browse-diff-no')
					.filter({ hasText: /^\d+$/ })
					.first()
					.click();
				await page
					.locator('.rv-file[data-path="b.ts"] .bf-diff-line--add .browse-diff-no')
					.filter({ hasText: /^\d+$/ })
					.first()
					.click({ modifiers: ["Shift"] });
				expect(await page.locator("#rv-selbar-ref").textContent()).toBe("b.ts:42");
				expect(await page.locator("[data-picked='true']").count()).toBe(1);
			},
			{ start: 17, second: true },
		);
	});

	test("the footer names the comparison, and a second write lands", async () => {
		await withPage(
			async (page) => {
				await startComment(page, "one");
				await page.locator(".bf-composer__row .bf-btn--primary").click();
				await page.waitForSelector(".rv-thread", { timeout: REVIEW_PAINT_MS });
				const facts = await page.locator("#cb-facts").textContent();
				expect(facts).toContain("main...HEAD");
				expect(facts).not.toContain("draft");
				expect(await page.locator("#rv-send").textContent()).toBe("Send feedback 1");

				await startComment(page, "two");
				await page.locator(".bf-composer__row .bf-btn--primary").click();
				await page.waitForFunction(
					() => (globalThis as unknown as ReviewDom).document.querySelectorAll(".rv-thread").length === 2,
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				expect(await page.locator(".rv-thread").count()).toBe(2);
				expect(await page.locator("#rv-send").textContent()).toBe("Send feedback 2");
			},
			{ start: 17 },
		);
	});

	test("a comment the diff no longer draws is listed, and deleting it empties the review", async () => {
		await withPage(
			async (page) => {
				expect(await page.locator("#rv-orphans").isVisible()).toBe(true);
				expect(await page.locator(".rv-orphans__ref").textContent()).toBe("a.ts:3");
				expect(await page.locator(".rv-thread").count()).toBe(0);
				expect(await page.locator("#rv-send").textContent()).toBe("Send feedback 1");

				await page.locator(".rv-orphans__item .bf-btn").click();
				await page.waitForFunction(
					() => (globalThis as unknown as ReviewDom).document.querySelector("#rv-orphans")?.hidden === true,
					undefined,
					{ timeout: REVIEW_PAINT_MS },
				);
				expect(await page.locator("#rv-send").textContent()).toBe("Send feedback 0");
				expect(await page.locator(".rv-orphans__item").count()).toBe(0);
			},
			{ start: 17 },
			[{ rel: "a.ts", line: 3, body: "a line this hunk stopped drawing" }],
		);
	});

	test("a refused mark puts the reviewed box back where the server has it", async () => {
		await withPage(async (page, fixture) => {
			fixture.closePage();
			await page.locator("[data-reviewed='a.ts']").click();
			await page.waitForFunction(
				() =>
					(globalThis as unknown as ReviewDom).document
						.querySelector("#rv-toast")
						?.textContent?.includes("no review page open") === true,
				undefined,
				{ timeout: REVIEW_PAINT_MS },
			);
			expect(await page.locator("[data-reviewed='a.ts']").isChecked()).toBe(false);
		});
	});
});
