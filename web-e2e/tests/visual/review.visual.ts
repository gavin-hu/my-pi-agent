/**
 * The code review surface's visual matrix: the diff and the whole-file mode at 390 and 1280, in
 * both appearances, over one fixed snapshot and one fixed file.
 */

import { describe, expect, test, harness } from "../../fixtures/test.ts";
import type { DiffLine } from "@gavin-hu/pi-bytefly-code/extensions/codebase/diff/parse.ts";
import { fileAddress, mountReviewPage, REVIEW_PAINT_MS, type ReviewPageFixture } from "../../fixtures/code-review.ts";
import { awaitTrackedStream } from "../../fixtures/stream.ts";
import { settle, snapshot, visualCells, type VisualCell } from "../../fixtures/visual.ts";

const FILE_TEXT: DiffLine[] = [
	{ kind: "ctx", text: "const limit = 60;", oldNo: 1, newNo: 1 },
	{ kind: "ctx", text: "const window = 1000;", oldNo: 2, newNo: 2 },
	{ kind: "del", text: "const burst = 10;", oldNo: 3 },
	{ kind: "add", text: "const burst = 20;", newNo: 3 },
	{ kind: "ctx", text: "export function allow(token: string): boolean {", oldNo: 4, newNo: 4 },
	{ kind: "ctx", text: "  return tokens.take(token, burst, window, limit);", oldNo: 5, newNo: 5 },
	{ kind: "ctx", text: "}", oldNo: 6, newNo: 6 },
];

const CELLS = visualCells("review-diff", "review-whole-file");

describe("the code review surface's visual matrix", () => {
	for (const cell of CELLS) {
		test(`${cell.id}`, async () => {
			await capture(cell);
		});
	}
});

async function capture(cell: VisualCell): Promise<void> {
	const fixture: ReviewPageFixture = await mountReviewPage({}, [], FILE_TEXT);
	const page = await harness().newPage(
		{
			viewport: { width: cell.width, height: cell.height },
			deviceScaleFactor: 1,
			reducedMotion: "reduce",
		},
		{ trackStreams: true },
	);
	try {
		const url = cell.surface === "review-whole-file" ? fileAddress(fixture.url, "a.ts") : fixture.url;
		await page.goto(url, { waitUntil: "load" });
		if (cell.surface === "review-whole-file") {
			await expect(page.locator("pre.bf-code--numbered, .rv-file__note").first()).toBeAttached({
				timeout: REVIEW_PAINT_MS,
			});
		} else {
			await expect(page.locator("#cb-filter")).toBeAttached({ timeout: REVIEW_PAINT_MS });
		}
		await awaitTrackedStream(page);
		if (cell.surface === "review-diff") {
			// Hold the selection bar and a toast open so the cell owns their static geometry too.
			await page.keyboard.press("j");
			await page.keyboard.press("]");
			await expect(page.locator("#rv-selbar")).toHaveAttribute("data-open", "true", {
				timeout: REVIEW_PAINT_MS,
			});
			await expect(page.locator("#rv-toast")).toHaveAttribute("data-open", "true", {
				timeout: REVIEW_PAINT_MS,
			});
		}
		await settle(page, cell.theme);
		await snapshot(page, cell.id);
	} finally {
		await page.close().catch(() => undefined);
		await fixture.close();
	}
}
