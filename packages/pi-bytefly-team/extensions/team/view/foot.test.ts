/**
 * The lane's foot, measured in the browser: the one line that says what is wrong with a lane.
 *
 * The arithmetic is `debt.test.ts`'s, so these cases are only about the drawing — which lanes get a
 * foot, what it says, and that a healthy lane draws no paragraph at all rather than an empty one.
 * It needs a browser; where the machine has none the suite skips, naming PI_CHROME.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "playwright-core";
import { UNTOUCHED_MS } from "@gavin-hu/pi-bytefly/lib/record/board/round.ts";
import { untouchedExecution } from "../../../../../test/helpers/board-execution.ts";
import { type BoardBrowser, drawn, openBoardBrowser } from "../../../../../test/helpers/board-browser.ts";
import { LEAD, seedWorkingBoard } from "../../../../../test/helpers/board-fixture.ts";
import { makeClock } from "../../../../../test/helpers/clock.ts";

/** A fixed clock: the foot prints an age, and a case that read the wall clock would drift. */
const clock = makeClock(1_760_000_000_000);

/** How long a suite's hooks may take: a boot, and a teardown that closes the browser. */
const HOOK_MS = 30_000;

/** The sliver of the document a case reads; this project's TypeScript has no DOM lib. */
interface Node {
	textContent: string | null;
	getAttribute(name: string): string | null;
	querySelector(selector: string): Node | null;
}

interface Doc {
	querySelector(selector: string): Node | null;
	querySelectorAll(selector: string): ArrayLike<Node>;
}

/** Every lane's foot by lane: the words it printed, or nothing when the paragraph is hidden. */
async function feetOf(page: Page): Promise<Record<string, string | undefined>> {
	return page.evaluate(() => {
		const dom = globalThis as unknown as { document: Doc };
		const feet: Record<string, string | undefined> = {};
		const lanes = dom.document.querySelectorAll(".bf-lane.board-lane");
		for (let index = 0; index < lanes.length; index++) {
			const lane = lanes[index];
			if (lane === undefined) continue;
			const foot = lane.querySelector(".board-lane__foot");
			const hidden = foot === null || foot.getAttribute("hidden") !== null;
			feet[lane.getAttribute("data-lane") ?? ""] = hidden ? undefined : (foot?.textContent ?? "");
		}
		return feet;
	});
}

describe("a lane's foot", () => {
	let board: BoardBrowser | undefined;

	beforeAll(async () => {
		board = await openBoardBrowser({
			now: clock.now,
			seed: async (store, at) => {
				await seedWorkingBoard(store, at);
				// A claimed card that has gone quiet past the bound: the one fault a foot raises.
				await untouchedExecution(store, { label: LEAD.label }, at - UNTOUCHED_MS - 6 * 60_000);
			},
		});
	}, HOOK_MS);

	afterAll(async () => {
		await board?.close();
	}, HOOK_MS);

	test("says what is wrong with the lane, and stays quiet about a healthy one", async () => {
		if (board === undefined) return;
		const page = await board.reuse();
		await drawn(page);
		const feet = await feetOf(page);
		expect(feet.execute ?? "").toMatch(/\d+ stranded/);
		// The pool is a pool: its count is the head's, and unowned cards are not a fault.
		expect(feet.backlog).toBeUndefined();
	});

	test("a lane with nothing wrong draws no paragraph, rather than an empty one", async () => {
		if (board === undefined) return;
		const page = await board.reuse();
		await drawn(page);
		const hidden = await page.$$eval(".board-lane__foot[hidden]", (nodes) => nodes.length);
		expect(hidden).toBeGreaterThan(0);
	});

	test("the count carries the ink and the word beside it is muted", async () => {
		if (board === undefined) return;
		const page = await board.reuse();
		await drawn(page);
		const colours = await page.evaluate(() => {
			const dom = globalThis as unknown as {
				document: Doc;
				getComputedStyle(node: unknown): { color: string };
			};
			const count = dom.document.querySelector(".board-lane__foot .board-lane__foot-count");
			const foot = dom.document.querySelector(".board-lane__foot:not([hidden])");
			if (count === null || foot === null) return undefined;
			return { count: dom.getComputedStyle(count).color, foot: dom.getComputedStyle(foot).color };
		});
		expect(colours).toBeDefined();
		// The number is the one fact that changes, so it is the ink that differs from its sentence.
		expect(colours?.count).not.toBe(colours?.foot);
	});

	test("the foot's text sits on the cards' text edge", async () => {
		if (board === undefined) return;
		const page = await board.reuse();
		await drawn(page);
		const x = await page.evaluate(() => {
			const dom = globalThis as unknown as {
				document: Doc;
				getComputedStyle(node: unknown): { paddingLeft: string };
			};
			const lane = dom.document.querySelector('.bf-lane.board-lane[data-lane="execute"]');
			const foot = lane?.querySelector(".board-lane__foot") ?? null;
			const body = lane?.querySelector(".board-row__body") ?? null;
			if (foot === null || body === null) return undefined;
			const box = (node: Node) =>
				(node as unknown as { getBoundingClientRect(): { left: number } }).getBoundingClientRect();
			return {
				foot: Math.round(box(foot).left + Number.parseFloat(dom.getComputedStyle(foot).paddingLeft)),
				card: Math.round(box(body).left),
			};
		});
		expect(x).toBeDefined();
		// The paper bleeds to the lane's edge; the words do not. A foot that started at the edge
		// would break the one spine the head and the cards share.
		expect(Math.abs((x?.foot ?? 0) - (x?.card ?? 0))).toBeLessThanOrEqual(1);
	});

	test("the foot is painted after a frame, not only on the first one", async () => {
		if (board === undefined) return;
		const page = await board.reuse();
		await drawn(page);
		await board.ticked(page);
		expect((await feetOf(page)).execute ?? "").toMatch(/stranded/);
	});
});
