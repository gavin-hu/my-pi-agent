/**
 * The plan review surface's visual matrix: the document, rail and notes at 390, 900 and 1280, in
 * both appearances, over one fixed review.
 */

import { describe, expect, test } from "../../fixtures/test.ts";
import { mountReview, openPlanTab, REVIEW_PAGE } from "../../fixtures/plan.ts";
import { settle, snapshot, visualCells, type VisualCell } from "../../fixtures/visual.ts";

const CELLS = visualCells("plan");

describe("the plan review surface's visual matrix", () => {
	for (const cell of CELLS) {
		test(`${cell.id}`, async () => {
			await capture(cell);
		});
	}
});

async function capture(cell: VisualCell): Promise<void> {
	const mount = await mountReview(REVIEW_PAGE);
	const page = await openPlanTab(mount.url, { width: cell.width, height: cell.height });
	try {
		await expect(page.locator("#plan .bf-block").first()).toBeVisible();
		await settle(page, cell.theme);
		await snapshot(page, cell.id);
	} finally {
		await page.close().catch(() => undefined);
		await mount.close();
	}
}
