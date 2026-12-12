/**
 * What a path hint says about the other sessions walking it.
 *
 * A hint is the page's own fact — the card names it — so the mark beside it is decided from the frame
 * the page already holds: two cards whose hints nest, held by two sessions that are here now. The
 * question #1595 answered before contracting is the negative this suite pins: a claim file outlives the
 * card that earned it, so a session the roster no longer holds draws plain here rather than naming a
 * holder for a path its card no longer names. The claim keeps its own surface — the door's refusal.
 *
 * It needs a browser; where the machine has none it skips, naming `PI_CHROME`.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "playwright-core";
import {
	BOARD_CHROME as CHROME,
	BOARD_PAINT_MS as PAINT_MS,
	type BoardBrowser,
	openBoardBrowser,
} from "../../../../../test/helpers/board-browser.ts";
import type { ElementLike } from "../../../../../test/helpers/board-dom.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { makeClock } from "../../../../../test/helpers/clock.ts";

/** A fixed clock: the page prints ages, and a test that read the wall clock would drift. */
const clock = makeClock(1_760_000_000_000);

/** The board the suite reads. */
let board: BoardBrowser;

/** The suite's one tab, its document reloaded for each case. */
const openPage = (): Promise<Page> => board.reuse();

/** The sessions this suite holds cards with, and one the roster does not hold at all. */
const ROW: Actor = { id: "s-lead", label: "ops-lead" };
const PEER: Actor = { id: "s-peer", label: "ops-peer" };
const GONE: Actor = { id: "s-gone", label: "ops-gone" };

/** The roster: two sessions here now, and no record for `s-gone` — the card a claim file outlives. */
const sessions = (now: number): RosterSession[] => [
	{ id: "s-peer", label: "ops-peer", mode: "tui", lastSeen: now, mail: 0 },
	{ id: "s-lead", label: "ops-lead", mode: "tui", lastSeen: now, mail: 0 },
];

/** One hint chip as the page drew it: the path, the tone, the hover, and the sentence beside it. */
interface DrawnHint {
	text: string;
	className: string;
	title: string;
	note: string;
}

/** A hint's `li`, with the two children this suite reads. */
interface HintItem extends ElementLike {
	querySelector(selector: string): ElementLike | null;
}

/** The hint chips one card draws, in the order the face drew them. */
async function hintsOf(page: Page, id: string): Promise<DrawnHint[]> {
	const row = `#board-lanes .bf-row[data-card="${id}"]`;
	await page.waitForSelector(`${row} .board-row__paths .bf-tag`, { timeout: PAINT_MS });
	const hints = await page.$$eval(`${row} .board-row__paths li`, (items) =>
		Array.from(items as unknown as ArrayLike<HintItem>, (item) => {
			const chip = item.querySelector(".bf-tag");
			return {
				text: chip?.textContent ?? "",
				className: chip?.getAttribute("class") ?? "",
				title: chip?.getAttribute("title") ?? "",
				note: item.querySelector(".sr-only")?.textContent ?? "",
			};
		}),
	);
	// The list's own text items carry no chip: a hint is what this reads, not the +N count.
	return hints.filter((hint) => hint.className !== "");
}

/** One card, held by `actor`: a card nobody holds never wears a mark, so every case claims its own. */
async function held(title: string, paths: readonly string[], actor: Actor): Promise<string> {
	const card = await board.store.create({ title, paths: [...paths] }, actor, clock.now());
	await board.store.mutate(card.id, { kind: "claim" }, actor, clock.now());
	return card.id;
}

/** The "paths overlap" hovers the roster sheet draws, which is the same rule read on the other surface. */
async function overlapChips(page: Page): Promise<string[]> {
	await page.click("#board-presence");
	await page.waitForSelector("#board-fleet .board-agent", { timeout: PAINT_MS });
	return page.$$eval("#board-fleet .bf-tag", (nodes) =>
		Array.from(nodes as unknown as ArrayLike<ElementLike>, (node) => node.getAttribute("title") ?? "").filter(
			(title) => title.indexOf("Another session here holds") === 0,
		),
	);
}

describe.skipIf(CHROME === undefined)("the mark a shared path hint wears", () => {
	beforeAll(async () => {
		board = await openBoardBrowser({
			now: clock.now,
			seed: async () => {},
			roster: sessions,
			display: { repo: "my-pi-agent", root: "/Users/someone/my-pi-agent", where: "~/.pi/agent/board/paths" },
		});
	}, 30_000);

	afterAll(async () => {
		await board?.close();
	}, 30_000);

	test("marks a nested hint on both faces, and names the card on the other side", async () => {
		const mine = await held("Surface table", ["lib/surface"], ROW);
		const theirs = await held("Web under it", ["lib/surface/web"], PEER);
		const page = await openPage();
		// Containment rather than equality: a card claiming a directory is the collision a reader hits,
		// and lib/surface under lib/surface/web is the same directory in the end.
		const one = (await hintsOf(page, mine))[0];
		const other = (await hintsOf(page, theirs))[0];
		expect(one.className).toContain("bf-tone--warn");
		expect(other.className).toContain("bf-tone--warn");
		// The sentence says *names*, never *holds*: the page draws the cards, and the claim is the door's
		// own sentence. The lane rides along, because plan's hint is intent and execute's is work.
		expect(one.title).toBe(`lib/surface \u2014 also named by #${theirs} (ops-peer, Plan)`);
		expect(other.title).toBe(`lib/surface/web \u2014 also named by #${mine} (ops-lead, Plan)`);
		// The accessibility half is the same sentence: a mark only a colour carries is a mark a reader
		// without a pointer never hears.
		expect(one.note).toBe(`also named by #${theirs} (ops-peer, Plan)`);
		expect(other.note).toBe(`also named by #${mine} (ops-lead, Plan)`);
	});

	test("draws plain for a session the roster no longer holds", async () => {
		const mine = await held("Routes table", ["lib/routes"], ROW);
		const dead = await held("Routes under it", ["lib/routes/web"], GONE);
		const page = await openPage();
		// The claim this card still holds on the bus is exactly what a stale mark would draw: a name for
		// a session that is not here. The page reads the roster, so the hint stays a path.
		const one = (await hintsOf(page, mine))[0];
		const other = (await hintsOf(page, dead))[0];
		expect(one.className).not.toContain("bf-tone--warn");
		expect(one.title).toBe("lib/routes");
		expect(one.note).toBe("");
		expect(other.title).toBe("lib/routes/web");
	});

	test("leaves one session's two nested cards unmarked, on both tabs", async () => {
		const one = await held("Seats table", ["lib/seats"], ROW);
		const two = await held("Seats under it", ["lib/seats/deep"], ROW);
		const page = await openPage();
		// The bus grants one session a path twice, so a mark here would refuse nothing and mean nothing.
		expect((await hintsOf(page, one))[0].className).not.toContain("bf-tone--warn");
		expect((await hintsOf(page, two))[0].className).not.toContain("bf-tone--warn");
		// And the Team tab answers the same way, because the two surfaces share one pair rule. Earlier cases'
		// cards are still on this board, so the reading is the ids this case holds.
		const named = (await overlapChips(page)).flatMap((title) =>
			title
				.replace(/^.*paths: /, "")
				.split(", ")
				.map((part) => part.replace(/^#/, "")),
		);
		expect(named).not.toContain(one);
		expect(named).not.toContain(two);
	});

	test("leaves a card nobody holds out of the collision", async () => {
		const mine = await held("Polls table", ["lib/polls"], ROW);
		const pooled = await board.store.create({ title: "Polls under it", paths: ["lib/polls/web"] }, PEER, clock.now());
		const page = await openPage();
		// A card in the pool is work to pick up, not a collision: it is held by nobody.
		expect((await hintsOf(page, mine))[0].className).not.toContain("bf-tone--warn");
		expect((await hintsOf(page, pooled.id))[0].className).not.toContain("bf-tone--warn");
	});
});
