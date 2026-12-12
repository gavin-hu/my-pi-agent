/**
 * The round as text: what `/team` prints — `./round.ts`.
 *
 * Pure cases, because the module is: a card fixture, a clock and a roster, with no store, no mount and
 * no notification. The cap is asserted against the lines a reader would count, so a change to
 * `MAX_ROUND_LINES` has to be paid for in the case rather than absorbed by it.
 *
 * The first section is the team. These cases pin the order, the state word on each row, and the fact
 * that a member the board names and no record answers is still a row (`not on the bus`), because that
 * is the group that regresses the first time somebody reads the roster alone.
 */

import { describe, expect, test } from "bun:test";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { minuteOldCards } from "../../../../../test/helpers/fixtures/board-cards.ts";
import { MAX_ROUND_LINES, roundText } from "./round.ts";

const NOW = 1_760_000_000_000;

// A card a minute old, as the store would have written it.
const card = minuteOldCards(NOW);

/** A complete contract a session has presented a run against: what makes a spot-check owed (#1274). */
const PRESENTED = {
	goal: "g",
	acceptance: "a",
	scopeOut: "s",
	verify: "bun run check",
	request: { by: "billing-core", at: NOW },
};

/** A bus record. */
function mate(label: string, lastSeen: number): RosterSession {
	return { id: `s-${label}`, label, mode: "tui", lastSeen, mail: 0 };
}

/** A record whose process is gone: no host runs a pid that high. */
function dead(label: string): RosterSession {
	return { ...mate(label, NOW - 60_000), pid: 999_999_999 };
}

/** A record wearing a name, which is where a name lives since #1099. */
function wearing(label: string, name: string, lastSeen = NOW): RosterSession {
	return { ...mate(label, lastSeen), details: { team: { name } } };
}

/** One record that is on the bus but will not read its mail. */
function disarmed(label: string): RosterSession {
	return { ...mate(label, NOW), watching: { armed: false, wake: false } };
}

describe("the team first", () => {
	test("an empty board with no bus is one sentence, not a headline of zeroes", () => {
		expect(roundText([], NOW)).toBe("team: nothing to report — the board is empty");
		expect(roundText([], NOW, [])).toBe("team: nothing to report — the board is empty");
	});

	test("an empty board still prints the people, because they are the round's first fact", () => {
		const lines = roundText([], NOW, [mate("billing-lead", NOW)]).split("\n");
		expect(lines).toEqual(["no cards on the board", "billing-lead — idle"]);
	});

	test("one row per member, with the state on the row rather than in a heading", () => {
		const cards = [
			card("1", { lane: "execute", owner: { label: "billing-core" } }),
			card("2", { lane: "plan", owner: { label: "nobody-home" } }),
		];
		const roster = [mate("billing-lead", NOW), dead("billing-core"), mate("ops-helper", NOW - 20 * 60_000)];
		const lines = roundText(cards, NOW, roster).split("\n");
		// Who can take work, who may, who the board names, who has stopped — the order a reader scans.
		expect(lines.slice(0, 4)).toEqual([
			"billing-lead — idle",
			"ops-helper — idle · quiet 20m",
			"nobody-home — #2 plan · not on the bus",
			"billing-core — #1 execute · gone 1m",
		]);
	});

	test("carries the not-listening flag on the row that already names the session", () => {
		const roster = [disarmed("billing-core")];
		expect(roundText([], NOW, roster).split("\n")[1]).toBe("billing-core — idle · not listening");
		// A quiet record that is disarmed is not flagged: the flag marks a live peer whose mail waits for
		// its next turn, and a session that has gone quiet is already the louder fact about it.
		const quiet = [{ ...disarmed("ops-helper"), lastSeen: NOW - 20 * 60_000 }];
		expect(roundText([], NOW, quiet).split("\n")[1]).toBe("ops-helper — idle · quiet 20m");
	});

	test("names a member from the name its record carries, and leaves an owner holding nothing out", () => {
		const cards = [card("2", { lane: "plan", owner: { label: "nobody-home" } })];
		const lines = roundText(cards, NOW, [wearing("profile-7", "billing-core", NOW - 20 * 60_000)]).split("\n");
		expect(lines).toContain("billing-core — idle · quiet 20m");
		// An owner the bus has no record of who holds no card is history, not a member: nothing says it is
		// a session, and `formatDecisions` counts what it finished.
		expect(lines.some((line) => line.startsWith("profile-7"))).toBe(false);
	});
});

describe("the decisions after it", () => {
	test("names a stopped owner's cards, and says so rather than counting them", () => {
		const cards = [
			card("1", { lane: "execute", owner: { label: "billing-core" } }),
			card("2", { lane: "blocked", owner: { label: "billing-core" } }),
			card("3", { lane: "done", owner: { label: "billing-core" } }),
		];
		const lines = roundText(cards, NOW, [dead("billing-core")]).split("\n");
		// The instruction comes before nothing else: who died is the fact a lead acts on.
		expect(lines).toContain("card release #1, #2 from billing-core — billing-core is not running");
		expect(lines).toContain("billing-core — #1 execute +1 · gone 1m");
	});

	test("prints the people, then one line per queue, and no headline above them", () => {
		const cards = [
			card("2", { lane: "plan" }),
			card("3", { lane: "backlog" }),
			card("4", { lane: "execute", owner: { label: "billing-core" }, planPath: "p.md", contract: PRESENTED }),
		];
		const lines = roundText(cards, NOW, [mate("billing-core", NOW)]).split("\n");
		// The first line is a person, not a census: every count the headline carried is a queue below it,
		// and a queue's heading already names the lane its ids are in. #4 is in two queues on purpose: the
		// spot-check its presentation asked for is owed, and it is one a keyboard can give now (#1274).
		expect(lines).toEqual([
			"billing-core — #4 execute",
			"",
			"unassigned (1): #3",
			"unplanned (1): #2",
			"unreviewed (1): #4",
			"requested (1): #4",
		]);
	});

	test("separates the people from the queues with one blank row", () => {
		const lines = roundText([card("2", { lane: "plan" })], NOW, [mate("billing-core", NOW)]).split("\n");
		// One row of the cap is spent on the break: a member's row and a queue's heading are the same
		// shape of line, so without it the reader has to work out where the team stops.
		expect(lines).toEqual(["billing-core — idle", "", "unplanned (1): #2"]);
	});

	test("spends no break when there is no queue to separate", () => {
		const lines = roundText([], NOW, [mate("billing-core", NOW)]).split("\n");
		expect(lines).toEqual(["no cards on the board", "billing-core — idle"]);
	});

	test("bounds a board shaped like this repository's: one line a queue, eight refs and a count", () => {
		const pool = Array.from({ length: 10 }, (_, index) => card(String(index + 1)));
		const finished = Array.from({ length: 12 }, (_, index) =>
			card(String(index + 100), { lane: "done", notesDropped: 2 }),
		);
		const roster = Array.from({ length: 4 }, (_, index) => mate(`session-${index}`, NOW));
		const lines = roundText([...pool, ...finished], NOW, roster).split("\n");
		// The screen is the people, one line a queue, then the history — never one id per card, and never a
		// line a 100-column terminal wraps. The bound is `MAX_ROUND_LINES`, which the fold still owns.
		expect(lines.length).toBeLessThanOrEqual(MAX_ROUND_LINES);
		for (const line of lines) expect(line.length).toBeLessThanOrEqual(100);
		expect(lines).toContain("unassigned (10): #1, #2, #3, #4, #5, #6, #7, #8 +2 more");
		// The history is a count, which is the half `done (12): …` used to spend on ids nobody needs, and
		// the one list it keeps is the capped one — the screen prints the index, the report the why.
		expect(lines).toContain("12 done, 12 archivable");
		expect(lines).toContain("dropped history: #100, #101, #102, #103, #104, #105, #106, #107, +4 more");
	});
});

describe("one cap", () => {
	test("folds the whole print at one number, and says what draws the rest", () => {
		const roster = Array.from({ length: MAX_ROUND_LINES + 4 }, (_, index) => mate(`session-${index}`, NOW));
		const lines = roundText([], NOW, roster).split("\n");
		expect(lines).toHaveLength(MAX_ROUND_LINES);
		// One elision for the print, not one per section: it counts every line it dropped and names the two
		// surfaces that draw them — `/mails` for the people, the `board` tool for the cards.
		const dropped = roster.length + 1 - (MAX_ROUND_LINES - 1);
		expect(lines.at(-1)).toBe(`… ${dropped} lines more — /mails names the people, board draws the rest`);
	});

	test("elides nothing under the cap, however long the team fits", () => {
		const roster = Array.from({ length: MAX_ROUND_LINES - 1 }, (_, index) => mate(`session-${index}`, NOW));
		const lines = roundText([], NOW, roster).split("\n");
		expect(lines).toHaveLength(MAX_ROUND_LINES);
		expect(lines.some((line) => line.includes("more"))).toBe(false);
	});
});
