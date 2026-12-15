/**
 * What the Agents column says beyond who is here: a park's reason, a path collision, and one team.
 *
 * Split out of `team.test.ts`, which is at its line budget, and its own question: that suite holds
 * the tab's shape and its ink, and this one holds the three facts the roster draws *about* its rows —
 * why a card sits where it does, who else is walking the same paths, and that a machine is where a
 * session is rather than a member of the team. Each case mutates the store, so each is its own page.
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

/** A mission, with the one child this suite reads: `ElementLike` reads attributes and text alone. */
interface Mission extends ElementLike {
	querySelector(selector: string): ElementLike | null;
}
import { seedWorkingBoard } from "../../../../../test/helpers/board-fixture.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { makeClock } from "../../../../../test/helpers/clock.ts";

/** A fixed clock: the page prints ages, and a test that read the wall clock would drift. */
const clock = makeClock(1_760_000_000_000);

/** The board the suite reads. */
let board: BoardBrowser;

/** The suite's one tab, its document reloaded for each case. */
const openPage = (): Promise<Page> => board.reuse();

/** The two sessions this suite holds cards with, in the roster it draws. */
const ROW: Actor = { id: "s-lead", label: "ops-lead" };
const PEER: Actor = { id: "s-peer", label: "ops-peer" };

/** The roster: three sessions, so two of them can hold cards that collide. */
const sessions = (now: number): RosterSession[] => [
	{ id: "s-peer", label: "ops-peer", mode: "tui", lastSeen: now - 20_000, mail: 0 },
	{ id: "s-core", label: "ops-core", mode: "tui", lastSeen: now - 5_000, mail: 0 },
	{ id: "s-lead", label: "ops-lead", mode: "tui", lastSeen: now, mail: 0 },
];

describe.skipIf(CHROME === undefined)("the Agents column's own facts", () => {
	beforeAll(async () => {
		board = await openBoardBrowser({
			now: clock.now,
			seed: seedWorkingBoard,
			roster: sessions,
			display: { repo: "my-pi-agent", root: "/Users/someone/my-pi-agent", where: "~/.pi/agent/board/roster" },
		});
	}, 30_000);

	afterAll(async () => {
		await board?.close();
	}, 30_000);

	test("says what a parked card waits on, and says nothing for a card that is only unsigned", async () => {
		const why = "the schema owner has not answered the retry question";
		const parked = await board.store.create({ title: "Parked on a decision", paths: [] }, ROW, clock.now());
		await board.store.mutate(parked.id, { kind: "claim" }, ROW, clock.now());
		await board.store.mutate(parked.id, { kind: "move", lane: "blocked", why, reason: "judgment" }, ROW, clock.now());
		const page = await openPage();
		await page.click("#board-presence");
		await page.waitForSelector("#board-fleet .board-agent", { timeout: PAINT_MS });
		await page.waitForSelector("#board-fleet .board-team__mission-why", { timeout: PAINT_MS });
		// One mission in the column says a reason, because one card is parked: the park is the only reason
		// the roster is owed — an unsigned run and a note are the lane's own state, and they stay off a scan.
		const lines = await page.$$eval("#board-fleet .board-team__mission", (nodes) =>
			Array.from(nodes as unknown as ArrayLike<Mission>, (node) => ({
				lane: node.getAttribute("data-lane"),
				why: node.querySelector(".board-team__mission-why")?.textContent ?? "",
			})),
		);
		expect(lines.filter((line) => line.why !== "")).toEqual([{ lane: "blocked", why }]);
	});

	test("names two sessions whose cards walk the same paths, on both rows", async () => {
		const mine = await board.store.create({ title: "Surface table", paths: ["lib/surface"] }, ROW, clock.now());
		await board.store.mutate(mine.id, { kind: "claim" }, ROW, clock.now());
		const theirs = await board.store.create({ title: "Web under it", paths: ["lib/surface/web"] }, ROW, clock.now());
		await board.store.mutate(theirs.id, { kind: "claim" }, PEER, clock.now());
		const page = await openPage();
		await page.click("#board-presence");
		await page.waitForSelector("#board-fleet .board-agent", { timeout: PAINT_MS });
		await page.waitForSelector("#board-fleet .bf-tag", { timeout: PAINT_MS });
		// A hint is a prefix, so lib/surface and lib/surface/web are the same directory in the end: both
		// rows say so, and each names the peer's card. A card nobody holds is not a collision.
		const chips = await page.$$eval("#board-fleet .bf-tag", (nodes) =>
			nodes
				.map((node) => node.getAttribute("title") ?? "")
				.filter((title) => title.indexOf("Another session here holds") === 0),
		);
		const named = chips.filter((title) => title.includes("#" + mine.id) || title.includes("#" + theirs.id));
		expect(named.length).toBe(2);
		expect(named.some((title) => title.includes("#" + theirs.id))).toBe(true);
		expect(named.some((title) => title.includes("#" + mine.id))).toBe(true);
	});

	test("lists sessions only: a machine is a line under the roster, never a row", async () => {
		const page = await openPage();
		await page.click("#board-presence");
		await page.waitForSelector("#board-fleet .board-agent", { timeout: PAINT_MS });
		// A machine used to draw a card shaped like a teammate's — a monogram, a chip, and a "last seen"
		// mission — so the column answered "who is here" with two populations, and a host counted as a
		// member. Nothing in the list carries a host now.
		expect(await page.$$eval("li[data-host]", (nodes) => nodes.length)).toBe(0);
		// And with no machine that no row names, the line under the roster is not drawn at all.
		expect(await page.$$eval("#board-fleet .board-team__elsewhere", (nodes) => nodes.length)).toBe(0);
	});

	test("reports the sheet's state on the button that opens it", async () => {
		const page = await openPage();
		// The trigger is the only element that can answer "is the sheet open", and it read `false` for
		// the whole life of the page: the script wrote `hidden` on the sheet and never the state on the
		// button, so a reader was told it was shut while it was open.
		expect(await page.getAttribute("#board-presence", "aria-expanded")).toBe("false");
		await page.click("#board-presence");
		await page.waitForSelector("#board-roster-sheet:not([hidden])", { timeout: PAINT_MS });
		expect(await page.getAttribute("#board-presence", "aria-expanded")).toBe("true");
		await page.click("#board-roster-close");
		expect(await page.getAttribute("#board-presence", "aria-expanded")).toBe("false");
	});
});
