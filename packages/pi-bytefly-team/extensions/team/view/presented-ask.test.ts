/**
 * A presented card's row in the Needs you column, measured in the browser.
 *
 * The row prints the card's own sentence, from `reasonFor` — a record whose `text` is the sentence
 * and whose `at` the one row carrying an age restamps. The presented row read that record as a
 * string, so every card a session had presented drew `presented — [object Object]`: the record's
 * `toString`, in the paragraph, in both of the row's hovers, and in the column's signature.
 *
 * Two lanes can hold a live request and `reasonFor` writes the sentence at both sites, so this
 * suite seeds one of each: a contract presented for approval in `plan`, which is the row a reader
 * meets, and a spot-check presented in `execute`, which no other suite holds — the shared fixture
 * stays as it is rather than growing a third ask for one case.
 *
 * It needs a browser; where the machine has none the suite skips, naming PI_CHROME.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "playwright-core";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import type { ElementLike } from "../../../../../test/helpers/board-dom.ts";
import { advance, TEST_CONTRACT } from "../../../../../test/helpers/board-flow.ts";
import {
	BOARD_CHROME as CHROME,
	BOARD_PAINT_MS as PAINT_MS,
	type BoardBrowser,
	drawn,
	openBoardBrowser,
} from "../../../../../test/helpers/board-browser.ts";
import { makeClock } from "../../../../../test/helpers/clock.ts";

/** A fixed clock: the page prints ages, and a test that read the wall clock would drift. */
const clock = makeClock(1_760_000_000_000);

/** How long the suite's one boot and its teardown may take. */
const HOOK_MS = 30_000;

/** The session that presents both cards, and the name each sentence below reads. */
const HOLDER: Actor = { id: "s-holder", label: "billing-core" };

/** The sentence a live request is described by: the pill's word, then who asks and what answers. */
const SENTENCE = "presented by billing-core \u2014 a person signs";

/** A node with the readers these cases use; the DOM lib is not this project's. */
interface Node extends ElementLike {
	querySelector(selector: string): Node | null;
	querySelectorAll(selector: string): ArrayLike<Node>;
}

/** The sliver of the document a case reads. */
interface TeamDoc {
	querySelectorAll(selector: string): ArrayLike<Node>;
}

/** One ask row: the card it describes, the pill it wears, and the sentence it prints twice. */
interface AskRow {
	card: string;
	pill: string;
	said: string;
	hover: string;
}

/**
 * Every ask row the page drew, tied to its card the way the page ties it.
 *
 * An ask row carries no `data-card` — it is a line about a card, not the card — so the handle is
 * the description its title points at, `team-why-<id>`, which is also the paragraph's own id.
 */
const askRows = (page: Page): Promise<AskRow[]> =>
	page.evaluate(() => {
		const document = (globalThis as unknown as { document: TeamDoc }).document;
		return Array.from(document.querySelectorAll("#team-asks .board-queue__row"), (row) => {
			const why = row.querySelector(".board-queue__why");
			const described = row.querySelector(".bf-row__title")?.getAttribute("aria-describedby") ?? "";
			return {
				card: described.replace("team-why-", ""),
				pill: row.querySelector(".bf-tag")?.textContent ?? "",
				said: why?.textContent ?? "",
				hover: why?.getAttribute("title") ?? "",
			};
		});
	});

/** The two cards the column owes a signature on, one per lane a request can be made in. */
let planned = "";
let executing = "";

let board: BoardBrowser;

describe.skipIf(CHROME === undefined)("a presented card's ask row", () => {
	beforeAll(async () => {
		board = await openBoardBrowser({
			now: clock.now,
			seed: async (store, now) => {
				// A contract presented for approval and never signed: the request a reader meets.
				const card = await store.create({ title: "Presented for approval", paths: ["src/plan"] }, HOLDER, now);
				planned = String(card.id);
				const artifact = { record: `${card.id}.md` };
				const claim = await store.mutate(card.id, { kind: "claim" }, HOLDER, now);
				if (!claim.ok) throw new Error(claim.error);
				const contract = await store.mutate(card.id, { kind: "contract", artifact, ...TEST_CONTRACT }, HOLDER, now);
				if (!contract.ok) throw new Error(contract.error);
				const asked = await store.mutate(card.id, { kind: "present", sign: "approve", artifact }, HOLDER, now);
				if (!asked.ok) throw new Error(asked.error);
				// A spot-check presented and never signed: the same sentence out of `execute`.
				const running = await store.create({ title: "Presented for its spot-check", paths: ["src/run"] }, HOLDER, now);
				executing = String(running.id);
				await advance(store, running.id, "execute", { owner: HOLDER }, now);
				const reviewed = await store.mutate(running.id, { kind: "present", sign: "review" }, HOLDER, now);
				if (!reviewed.ok) throw new Error(reviewed.error);
			},
		});
	}, HOOK_MS);

	afterAll(async () => {
		await board?.close();
	}, HOOK_MS);

	test("prints the reason's sentence in both lanes a request is made in", async () => {
		const page = await board.reuse();
		await page.click("#board-view-roster");
		await page.waitForSelector("#team-asks .board-queue__row", { timeout: PAINT_MS });
		await drawn(page);
		const rows = new Map((await askRows(page)).map((row) => [row.card, row]));
		for (const id of [planned, executing]) {
			const row = rows.get(id);
			if (row === undefined) throw new Error("the column drew no ask about card " + id);
			// The pill names the move and the sentence is the card's own: who presented it, and that a
			// person signs. The hover carries the same words, so a tooltip cannot keep the record either.
			expect(row.pill).toBe("presented");
			expect(row.said).toBe(SENTENCE);
			expect(row.hover).toBe(SENTENCE);
		}
	});

	test("prints no ask row an object", async () => {
		const page = await board.reuse();
		await page.click("#board-view-roster");
		await page.waitForSelector("#team-asks .board-queue__row", { timeout: PAINT_MS });
		await drawn(page);
		const said = (await askRows(page)).map((row) => row.said);
		// The class guard: every row hands `add()` a sentence, and one that handed it a record printed
		// its `toString` here — so a row written this way later fails this case, not only the presented one.
		expect(said.length).toBeGreaterThan(0);
		expect(said.filter((text) => text.includes("[object Object]"))).toEqual([]);
		expect(said.filter((text) => text.trim() === "")).toEqual([]);
	});
});
