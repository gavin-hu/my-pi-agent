/**
 * The board page, served over a fresh fixture store and driven in headless Chrome.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "bun:test";
import { expect, type Browser } from "@playwright/test";
import { findChrome, launchChrome } from "../../fixtures/chrome.ts";
import { type BoardSession, CARDS, FLOW_CONTRACT, LEAD, openBoardSession } from "../../fixtures/board.ts";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";

const chrome = findChrome();

describe.skipIf(chrome === undefined)("the shipped board page", () => {
	let browser: Browser;
	let session: BoardSession;

	beforeAll(async () => {
		browser = await launchChrome(chrome ?? "");
	}, HOOK_TIMEOUT_MS);

	afterAll(async () => {
		await browser?.close();
	}, HOOK_TIMEOUT_MS);

	beforeEach(async () => {
		session = await openBoardSession(browser);
	}, HOOK_TIMEOUT_MS);

	afterEach(async () => {
		await session?.close();
	}, HOOK_TIMEOUT_MS);

	test("draws each lane with the seeded cards", async () => {
		const board = session.page;
		for (const lane of ["backlog", "plan", "execute", "blocked", "done"] as const) {
			await expect(board.laneSection(lane)).toBeVisible();
		}
		await expect(board.cardInLane("backlog", CARDS.flow)).toBeVisible();
		await expect(board.cardInLane("backlog", CARDS.backlog)).toBeVisible();
		await expect(board.cardInLane("execute", CARDS.working)).toBeVisible();
		await expect(board.cardInLane("done", CARDS.done)).toBeVisible();
		expect(await board.titlesIn("execute")).toEqual([CARDS.working]);
	});

	test("opens a card's record and closes it", async () => {
		const board = session.page;
		await board.openCard(CARDS.working);
		await expect(board.dialog()).toBeVisible();
		await expect(board.dialogTitle()).toHaveText(CARDS.working);
		await expect(board.dialogField("goal")).toHaveText("A webhook order is stored once");
		await expect(board.dialogField("acceptance")).toHaveText("A retried delivery leaves one order");
		await expect(board.dialogField("verify")).toHaveText(FLOW_CONTRACT.verify);
		await expect(board.dialogSign()).toContainText("approved by the person");

		await board.page.keyboard.press("Escape");
		await expect(board.dialog()).toBeHidden();

		await board.openCard(CARDS.working);
		await expect(board.dialog()).toBeVisible();
		await board.closeCard();
		await expect(board.dialog()).toBeHidden();
	});

	test("shows a new card written to the store", async () => {
		const board = session.page;
		const before = await board.page.evaluate(
			() => ((globalThis as unknown as { __e2eMarker?: boolean }).__e2eMarker = true),
		);
		expect(before).toBe(true);

		await session.store.create({ title: "Add CSV totals", paths: ["src/reports/totals"] }, LEAD, session.tick());
		await expect(board.cardInLane("backlog", "Add CSV totals")).toBeVisible();
		const sameDocument = await board.page.evaluate(
			() => (globalThis as unknown as { __e2eMarker?: boolean }).__e2eMarker === true,
		);
		expect(sameDocument).toBe(true);
	});
});
