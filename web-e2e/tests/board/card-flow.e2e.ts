/**
 * One card advancing through the shipped gates, with the page following each lane.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "bun:test";
import { expect, type Browser } from "@playwright/test";
import { findChrome, launchChrome } from "../../fixtures/chrome.ts";
import {
	type BoardSession,
	CARDS,
	FLOW_CONTRACT,
	FLOW_OWNER,
	FLOW_PLAN,
	openBoardSession,
	PERSON,
} from "../../fixtures/board.ts";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";

const chrome = findChrome();
const PLAN = FLOW_PLAN;

describe.skipIf(chrome === undefined)("the card lifecycle on the shipped page", () => {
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

	test("walks a card from backlog to done through the shipped gates", async () => {
		const board = session.page;
		const id = session.ids.flow;

		await expect(board.cardInLane("backlog", CARDS.flow)).toBeVisible();

		// claim: the pool's card becomes held work in plan
		await session.mutate(id, { kind: "claim" }, FLOW_OWNER);
		await expect(board.cardInLane("plan", CARDS.flow)).toBeVisible();
		await expect(board.cardInLane("backlog", CARDS.flow)).toHaveCount(0);

		// contract: the card stays in plan and its record shows the promise
		await session.mutate(id, { kind: "contract", artifact: { record: PLAN }, ...FLOW_CONTRACT }, FLOW_OWNER);
		await expect(board.cardInLane("plan", CARDS.flow)).toBeVisible();
		await board.openCard(CARDS.flow);
		await expect(board.dialogField("goal")).toHaveText(FLOW_CONTRACT.goal);
		await expect(board.dialogField("acceptance")).toHaveText(FLOW_CONTRACT.acceptance);
		await expect(board.dialogField("scope-out")).toHaveText(FLOW_CONTRACT.scopeOut);
		await board.closeCard();

		// present/approve: the holder presents and the person signs, opening execute
		await session.mutate(id, { kind: "present", sign: "approve", artifact: { record: PLAN } }, FLOW_OWNER);
		await expect(board.cardInLane("plan", CARDS.flow)).toBeVisible();
		await session.mutate(id, { kind: "approve", artifact: { record: PLAN } }, PERSON);
		await expect(board.cardInLane("execute", CARDS.flow)).toBeVisible();
		await board.openCard(CARDS.flow);
		await expect(board.dialogSign()).toContainText("approved by the person");
		await board.closeCard();

		// review: the holder presents the run and the person reviews it
		await session.mutate(
			id,
			{ kind: "present", sign: "review", verified: { cmd: FLOW_CONTRACT.verify, exit: 0, at: session.tick() } },
			FLOW_OWNER,
		);
		await expect(board.cardInLane("execute", CARDS.flow)).toBeVisible();
		await session.mutate(id, { kind: "review" }, PERSON);
		await expect(board.cardInLane("execute", CARDS.flow)).toBeVisible();

		// done: the landing closes the card
		await session.mutate(
			id,
			{
				kind: "move",
				lane: "done",
				artifact: { record: PLAN },
				landed: { landing: { sha: "9a7d2e00000000000000000000000000000000000" } },
			},
			FLOW_OWNER,
		);
		await expect(board.cardInLane("done", CARDS.flow)).toBeVisible();
		await board.openCard(CARDS.flow);
		await expect(board.dialogField("reviewed")).toBeVisible();
		await expect(board.dialogField("landed")).toBeVisible();
		await board.closeCard();
	});
});
