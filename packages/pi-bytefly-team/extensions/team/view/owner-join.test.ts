/**
 * Who holds a card, as the roster knows it: the pair each side recorded, never one word.
 *
 * A card records the word its write knew — the team's name for a claim, the bus's address for a
 * resolved handoff — while a roster row carries the team's name beside the address, and the id above
 * both. Comparing the row's address against a card's name is what never matched (#1081), and three
 * facts came out of that one comparison wrong: the dot read `absent`, the `untouched` ask chased a
 * holder who was inside a turn, and a dead holder's card was never called free.
 *
 * These cases state the two words apart, which is the whole of the point: the fixture's `names` gives
 * a record's address the team's word for it, exactly as a `standings/` slot would, and the cards here
 * are claimed by the name with no id at all, so nothing upstream can resolve them by identity first.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { UNTOUCHED_MS } from "@gavin-hu/pi-bytefly/lib/record/board/round.ts";
import type { ElementLike } from "../../../../../test/helpers/board-dom.ts";
import { untouchedExecution } from "../../../../../test/helpers/board-execution.ts";
import { LEAD } from "../../../../../test/helpers/board-fixture.ts";
import {
	BOARD_CHROME,
	BOARD_PAINT_MS as PAINT_MS,
	type BoardBrowser,
	openBoardBrowser,
	drawn,
} from "../../../../../test/helpers/board-browser.ts";
import { makeClock } from "../../../../../test/helpers/clock.ts";

/** A fixed clock: the page prints ages, and a test that read the wall clock would drift. */
const clock = makeClock(1_760_000_000_000);

/** How long the hooks may take: one boot, and a teardown that closes the browser. */
const HOOK_MS = 30_000;

/** The team's word for the address `billing-core`, which is the session both cards belong to. */
const NAME = "tom";

/** A node with the children these cases query; the DOM lib is not this project's. */
interface Node extends ElementLike {
	querySelector(selector: string): Node | null;
	querySelectorAll(selector: string): ArrayLike<Node>;
}

/** The sliver of the document a case reads. */
interface TeamDoc {
	querySelector(selector: string): Node | null;
	querySelectorAll(selector: string): ArrayLike<Node>;
}

/** The ids the ask rows are about, and the facts a row with that id draws. */
interface RowFacts {
	described: string[];
	/** The state each row's owner dot carries, by the card the row is about. */
	dots: Record<string, string>;
	/** The sentence each row prints, by the card the row is about. */
	said: Record<string, string>;
}

/** Every ask row on the page, read once: the dot and the sentence are the two facts here. */
const askRows = (page: import("playwright-core").Page): Promise<RowFacts> =>
	page.evaluate(() => {
		const document = (globalThis as unknown as { document: TeamDoc }).document;
		const rows = Array.from(document.querySelectorAll("#team-asks .board-queue__row"));
		const dots: Record<string, string> = {};
		const said: Record<string, string> = {};
		const described = rows.map((row) => {
			const id = (row.querySelector(".bf-row__title")?.getAttribute("aria-describedby") ?? "").replace("team-why-", "");
			dots[id] = row.querySelector(".board-dot")?.getAttribute("data-state") ?? "";
			said[id] = row.querySelector(".board-queue__why")?.textContent ?? "";
			return id;
		});
		return { described, dots, said };
	}) as Promise<RowFacts>;

/** The cards the seed leaves behind, which the cases assert about. */
interface Seeded {
	/** An execution nobody has written to, held by `tom`: the ask the column must not raise. */
	quiet: string;
	/** A complete contract nobody has read, held by `tom`: the row the dot is read on. */
	signing: string;
	/** A claim held by `sam`, whose record names it under another address and whose process is dead. */
	dead: string;
}

let board: BoardBrowser;
let seeded: Seeded = { quiet: "", signing: "", dead: "" };

describe.skipIf(BOARD_CHROME === undefined)("a card's holder, as the roster names it", () => {
	beforeAll(async () => {
		board = await openBoardBrowser({
			now: clock.now,
			// Two rows, each named by the team under an address that is not that name. `tom` is inside a
			// turn; `sam`'s process is gone, which is a pid above every host's range.
			roster: (at) => [
				{ id: "s-tom", label: "billing-core", mode: "tui", lastSeen: at, turnAt: at, mail: 0 },
				{ id: "s-sam", label: "ops-dead", mode: "tui", lastSeen: at - 5_000, pid: 999_999_998, mail: 0 },
			],
			names: new Map([
				["billing-core", NAME],
				["ops-dead", "sam"],
			]),
			seed: async (store, at) => {
				const quiet = await untouchedExecution(store, { label: NAME }, at - UNTOUCHED_MS - 6 * 60_000);
				const record = "~/.pi/agent/plans/8872d3adda0e/signed.md";
				const plan = await store.create({ title: "Contract nobody read", paths: ["src/plan"] }, LEAD, at);
				const owner = { label: NAME };
				const claimed = await store.mutate(plan.id, { kind: "claim" }, owner, at);
				if (!claimed.ok) throw new Error(claimed.error);
				const contract = await store.mutate(
					plan.id,
					{
						kind: "contract",
						artifact: { record },
						goal: "The feature does what the card says",
						acceptance: "A reader can tell it is done",
						scopeOut: "Everything the card does not name",
						verify: "bun run check",
					},
					owner,
					at + 1,
				);
				if (!contract.ok) throw new Error(contract.error);
				const gone = await store.create({ title: "Held by a dead name", paths: ["src/dead"] }, LEAD, at);
				const held = await store.mutate(gone.id, { kind: "claim" }, { label: "sam" }, at);
				if (!held.ok) throw new Error(held.error);
				seeded = { quiet: quiet.id, signing: plan.id, dead: gone.id };
			},
		});
	}, HOOK_MS);

	afterAll(async () => {
		await board?.close();
	}, HOOK_MS);

	test("does not chase a holder the page knows by name, and draws the row's state beside it", async () => {
		const page = await board.reuse();
		await page.click("#board-view-roster");
		await page.waitForSelector("#team-asks .board-queue__row", { timeout: PAINT_MS });
		await drawn(page);
		const seen = await askRows(page);
		// The dot: the row the roster names, in the state the bus reports for it.
		expect(seen.dots[seeded.signing]).toBe("live");
		// The asks: the busy holder is not chased, and the card that needs a signature is.
		expect(seen.described).not.toContain(seeded.quiet);
		expect(seen.described).toContain(seeded.signing);
	});

	test("frees a card held by a name whose process is dead, and says so in that word", async () => {
		// The same join, the other way: a row nobody runs must free the card it holds by name, and the
		// sentence names the word the card recorded. Before, the key was the address alone.
		const page = await board.reuse();
		await page.click("#board-view-roster");
		await page.waitForSelector("#team-asks .board-queue__row", { timeout: PAINT_MS });
		await drawn(page);
		const seen = await askRows(page);
		expect(seen.described).toContain(seeded.dead);
		expect(seen.said[seeded.dead]).toBe("sam is not running \u2014 the card is free");
	});
});
