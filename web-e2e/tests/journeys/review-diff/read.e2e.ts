/**
 * The review page's reading and place, in a browser.
 *
 * Carries the retired browser suites `interaction.test.ts` and `place.test.ts`: the cursor, the
 * rail following the scroll, a reload's restored place, the reading line, tail room, hunk jumps
 * and the two keys' filename scopes.
 */

import { describe, expect, test } from "../../../fixtures/test.ts";
import {
	REVIEW_PAINT_MS,
	type ReviewPageFixture,
	type SnapshotOptions,
	withReviewPage,
} from "../../../fixtures/code-review.ts";
import { CodeReviewPage } from "../../../pages/code-review.page.ts";

const withPage = (
	run: (review: CodeReviewPage, fixture: ReviewPageFixture) => Promise<void>,
	options: SnapshotOptions = {},
): Promise<void> =>
	withReviewPage(async (page, fixture) => {
		await run(new CodeReviewPage(page), fixture);
	}, options);

describe("the review page's reading", () => {
	test("a rail click moves the file without selecting a line", async () => {
		await withPage(
			async (review) => {
				await review.clickRailRow(1);
				await expect(review.pickedRows()).toHaveCount(0);
				await expect(review.selectionBar()).toHaveAttribute("data-open", "false");
				await expect(review.railRow(1)).toHaveAttribute("aria-current", "true");
				expect(await review.hash()).toBe("#rv-file-1");
			},
			{ second: true },
		);
	});

	test("j puts the cursor on the first line the diff shows, not line 1", async () => {
		await withPage(
			async (review) => {
				await review.press("j");
				await expect(review.pickedRows()).toHaveCount(1);
				await expect(review.selectionRef()).toHaveText("a.ts:17");
				expect(await review.activeElementClassName()).toContain("bf-diff-line");
			},
			{ start: 17 },
		);
	});

	test("the arrows move the cursor, and a move crosses into the next visible file", async () => {
		await withPage(
			async (review) => {
				await review.press("j");
				await expect(review.selectionRef()).toHaveText("a.ts:17");
				await review.press("ArrowDown");
				await expect(review.selectionRef()).toHaveText("a.ts:18");
				await review.press("j");
				await expect(review.selectionRef()).toHaveText("a.ts:19");
				await review.press("j");
				await expect(review.selectionRef()).toHaveText("b.ts:40");
				await expect(review.railRow(1)).toHaveAttribute("aria-current", "true");
			},
			{ start: 17, second: true },
		);
	});

	test("Enter and c comment at the cursor", async () => {
		await withPage(
			async (review) => {
				await review.press("j");
				await review.press("Enter");
				await expect(review.composerHead()).toContainText("a.ts:17");
				await review.press("Escape");
				await expect(review.composerText()).toHaveCount(0);
				await review.press("c");
				await expect(review.composerHead()).toContainText("a.ts:17");
			},
			{ start: 17 },
		);
	});

	test("m marks the current file, and its box names it", async () => {
		await withPage(
			async (review) => {
				await review.press("j");
				await review.press("m");
				await expect(review.railRowsInState("reviewed")).toBeAttached({ timeout: REVIEW_PAINT_MS });
				await expect(review.reviewedBox("a.ts")).toBeChecked();
				await expect(review.reviewedBox("a.ts")).toHaveAttribute("aria-label", "Mark a.ts reviewed");
			},
			{ start: 17 },
		);
	});

	test("the rail marks the file in view while scrolling", async () => {
		await withPage(
			async (review) => {
				await review.scrollFileIntoView(1);
				await expect(review.railRow(1)).toHaveAttribute("aria-current", "true", {
					timeout: REVIEW_PAINT_MS,
				});
				await expect(review.railRow(0)).toHaveAttribute("aria-current", "false");
			},
			{ second: true, lines: 60 },
		);
	});

	test("a key move brings the rail's current row into view", async () => {
		await withPage(
			async (review, fixture) => {
				await review.open(`${fixture.url}#rv-file-21:840`);
				await review.reload();
				await expect(review.selectionRef()).toHaveText("f22.ts:840", { timeout: REVIEW_PAINT_MS });
				await review.press("j");
				await review.press("j");
				await review.press("j");
				await expect(review.currentRailRow()).toHaveAttribute("data-path", "f23.ts", {
					timeout: REVIEW_PAINT_MS,
				});
				const row = await review.railScrollState();
				expect(row.path).toBe("f23.ts");
				expect(row.scrolled, "the rail's own box scrolls, rather than a box inside it").toBe(true);
				expect(row.inside, "the rail scrolled to its current row").toBe(true);
			},
			{ files: 24 },
		);
	});

	test("a reload restores the cursor from the place @smoke", async () => {
		await withPage(
			async (review) => {
				await review.press("j");
				await expect(review.selectionRef()).toHaveText("a.ts:17");
				await review.reload();
				await expect(review.selectionRef()).toHaveText("a.ts:17", { timeout: REVIEW_PAINT_MS });
				await expect(review.pickedRows()).toHaveCount(1);
			},
			{ start: 17 },
		);
	});

	test("a hash naming a file the render dropped falls back to the first section", async () => {
		await withPage(
			async (review, fixture) => {
				await review.open(`${fixture.url}#rv-file-9`);
				await review.reload();
				await review.waitForUrl(/#rv-file-0$/, REVIEW_PAINT_MS);
				expect(await review.hash()).toBe("#rv-file-0");
				await expect(review.railRow(0)).toHaveAttribute("aria-current", "true");
			},
			{ start: 17 },
		);
	});

	test("a click on the old number selects the row and the bar names the new one, marked", async () => {
		await withPage(
			async (review) => {
				await expect(review.numberInRow("ctx", 0, 0)).toHaveText("16");
				await expect(review.numberInRow("ctx", 0, 1)).toHaveText("17");
				await review.clickLineNumber("ctx", 0, 0);
				await expect(review.selectionRef()).toHaveText("a.ts:17");
				await expect(review.anchoredNumbers()).toHaveCount(1);
				await expect(review.anchoredNumbers()).toHaveText("17");
				await expect(review.numberInRow("ctx", 0, 0)).toHaveAttribute("title", /old line 16/);
				await expect(review.numberInRow("ctx", 0, 0)).toHaveAttribute("title", /new line 17/);
				await review.clickLineNumber("ctx", 0, 1);
				await expect(review.selectionRef()).toHaveText("a.ts:17");
				await expect(review.anchoredNumbers()).toHaveCount(1);
				await expect(review.numberInRow("ctx", 0, 1)).toHaveAttribute("data-anchor", "true");
			},
			{ start: 16, skew: 1 },
		);
	});

	test("a removed row anchors to its old number, and the bar says so", async () => {
		await withPage(
			async (review) => {
				await review.clickLineNumber("del", 0, 0);
				await expect(review.selectionRef()).toHaveText("a.ts:17 (old)");
				await expect(review.anchoredNumbers()).toHaveCount(1);
				await expect(review.numberInRow("del", 0, 0)).toHaveAttribute("data-anchor", "true");
				await expect(review.numberInRow("del", 0, 1)).toHaveText("");
				await expect(review.numberInRow("del", 0, 1)).not.toHaveAttribute("title", /.*/);
			},
			{ start: 17, paired: true },
		);
	});

	test("? opens the shortcut sheet, and Escape closes it", async () => {
		await withPage(async (review) => {
			await review.type("?");
			await expect(review.keysDialog()).toBeVisible({ timeout: REVIEW_PAINT_MS });
			await review.press("Escape");
			await expect(review.keysDialog()).toBeHidden({ timeout: REVIEW_PAINT_MS });
		});
	});

	test("the send dialog owns the keyboard: m, c and j act on nothing behind it", async () => {
		await withPage(
			async (review) => {
				await review.startComment("is this ceiling right?");
				await review.clickSend();
				await expect(review.sendDialog()).toBeVisible({ timeout: REVIEW_PAINT_MS });
				expect(await review.activeElementId()).toBe("rv-send-confirm");
				const hash = await review.hash();
				const picked = await review.pickedRows().count();
				await review.press("m");
				await review.press("c");
				await review.press("j");
				expect(await review.hash()).toBe(hash);
				expect(await review.pickedRows().count()).toBe(picked);
				expect(await review.activeElementId()).toBe("rv-send-confirm");
				await review.press("Escape");
				await expect(review.sendDialog()).toBeHidden({ timeout: REVIEW_PAINT_MS });
				await review.press("j");
				await expect(review.selectionRef()).toHaveText("b.ts:40", { timeout: REVIEW_PAINT_MS });
				await expect(review.reviewedBox("a.ts")).not.toBeChecked();
				await expect(review.composers()).toHaveCount(0);
			},
			{ second: true },
		);
	});
});

describe("the review page's place", () => {
	async function nextPlace(review: CodeReviewPage): Promise<void> {
		await expect(review.pickedRows().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
		await expect(review.selectionRef()).not.toHaveText("", { timeout: REVIEW_PAINT_MS });
	}

	test("a deep link lands the row on the reading line, with its file's lines above it", async () => {
		await withPage(
			async (review, fixture) => {
				await review.open(`${fixture.url}#rv-file-1:60`);
				await review.reload();
				await nextPlace(review);
				const place = await review.place();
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
			async (review, fixture) => {
				await review.open(`${fixture.url}#rv-file-2:120`);
				await review.reload();
				await nextPlace(review);
				const place = await review.place();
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
			async (review) => {
				await review.press("]");
				await nextPlace(review);
				const first = await review.place();
				expect(first.ref, "the jump lands on the hunk's first changed row").toBe("f2.ts:80");
				expect(first.changed, "and on a changed row, not a context line").toBe(true);
				expect(first.offset).toBeGreaterThanOrEqual(-1);
				expect(first.offset).toBeLessThanOrEqual(1);
				expect(first.hash).toBe("#rv-file-1:80");
				expect(first.path, "the rail follows the jump").toBe("f2.ts");

				await review.press("]");
				await expect(review.selectionRef()).toHaveText("f3.ts:120", { timeout: REVIEW_PAINT_MS });
				const last = await review.place();
				expect(last.path).toBe("f3.ts");
				expect(last.changed).toBe(true);

				await review.press("]");
				await expect(review.toast()).toHaveText("No more changes", { timeout: REVIEW_PAINT_MS });
				const after = await review.place();
				expect(after.ref).toBe("f3.ts:120");
				expect(after.hash).toBe("#rv-file-2:120");
			},
			{ files: 3, lines: 40 },
		);
	});

	test("n stays inside the file while ] crosses into the next one", async () => {
		await withPage(
			async (review) => {
				await review.press("]");
				await nextPlace(review);
				expect((await review.place()).ref).toBe("f2.ts:80");

				await review.press("n");
				await expect(review.toast()).toHaveText("No more changes in f2.ts", {
					timeout: REVIEW_PAINT_MS,
				});
				const inside = await review.place();
				expect(inside.ref, "the place did not move past its file").toBe("f2.ts:80");
				expect(inside.path).toBe("f2.ts");

				await review.press("]");
				await expect(review.selectionRef()).toHaveText("f3.ts:120", { timeout: REVIEW_PAINT_MS });
				expect((await review.place()).path, "the review-wide key crossed the file").toBe("f3.ts");
			},
			{ files: 3, lines: 40 },
		);
	});

	test("a hash-only navigation restores the place", async () => {
		await withPage(
			async (review) => {
				await review.navigateToHash("#rv-file-1:60");
				await expect(review.selectionRef()).toHaveText("f2.ts:60", { timeout: REVIEW_PAINT_MS });
				const place = await review.place();
				expect(place.offset).toBeGreaterThanOrEqual(-1);
				expect(place.offset).toBeLessThanOrEqual(1);
				expect(place.hash, "the hash the reader typed is the place").toBe("#rv-file-1:60");
			},
			{ files: 3, lines: 40 },
		);
	});

	test("a restored draft above the line leaves the line on the reading line", async () => {
		await withPage(
			async (review, fixture) => {
				await review.press("j");
				await review.press("Enter");
				await expect(review.composerText()).toBeVisible({ timeout: REVIEW_PAINT_MS });
				await review.type("unsent note");
				await review.disableOverflowAnchor();
				await review.open(`${fixture.url}#rv-file-1:60`);
				await review.reload();
				await nextPlace(review);
				const place = await review.place();
				expect(place.ref).toBe("f2.ts:60");
				expect(place.offset, "the restored composer did not push the line down").toBeGreaterThanOrEqual(-1);
				expect(place.offset).toBeLessThanOrEqual(1);
			},
			{ files: 3, lines: 40 },
		);
	});

	test("a hunk jump lands on the reading line at 390 too", async () => {
		await withPage(
			async (review) => {
				await review.setViewportSize(390, 844);
				await review.waitForHeadLever(REVIEW_PAINT_MS);
				await review.press("]");
				await nextPlace(review);
				const place = await review.place();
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
		await withPage(async (review, fixture) => {
			await review.open(fixture.at({ file: "a.ts", line: "2" }));
			await expect(review.pickedRows().first()).toBeAttached({ timeout: REVIEW_PAINT_MS });
			expect(await review.hash()).toBe("#rv-file-0:2");
		}, {});
	});
});
