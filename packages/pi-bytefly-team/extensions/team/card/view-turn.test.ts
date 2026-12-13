/**
 * A card's ring: whether the session holding it is inside a turn.
 *
 * One predicate and its six answers, asked through the snapshot the page is drawn from — because the
 * answer needs both records, the card's owner and the roster row that session answers to, and neither
 * side alone can hold it. The rule the file is here for is the negative ones: a dead, quiet or idle
 * session never turns a ring, and a card waiting on a signature never wears its holder's turn.
 */

import { describe, expect, test } from "bun:test";
import { boardCard as cardFixture } from "../../../../../test/helpers/fixtures/board-cards.ts";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { buildView } from "./view.ts";

const NOW = 5_000;
const WHERE = "~/.pi/agent/board/8872d3adda0e";
const REPO = "my-pi-agent";
const ROOT = "/Users/someone/my-pi-agent";

/** The owner every case but the pool's starts from. */
const OWNER = { id: "s-core", label: "billing-core" };

/** A complete contract: the promise a presentation is read against. */
const COMPLETE = { goal: "g", acceptance: "a", scopeOut: "s", verify: "bun run check" };

/** The card, in the lane the case names. */
function card(overrides: Partial<Card> = {}): Card {
	return cardFixture("1", { updatedAt: NOW, lane: "execute", owner: OWNER, ...overrides });
}

/** The bus's record for a session, as the roster draws it. */
function session(overrides: Partial<RosterSession> = {}): RosterSession {
	return { id: "s-core", label: "billing-core", mode: "tui", lastSeen: NOW - 1_000, mail: 0, ...overrides };
}

const TURNING: RosterSession[] = [session({ turnAt: NOW - 2_000 })];

/** The page's answer for the one card, `rows` as the roster; `undefined` is a page with no bus at all. */
function working(drawn: Card, rows: RosterSession[] | undefined): boolean | undefined {
	const view = buildView({
		cards: [drawn],
		...(rows === undefined ? {} : { roster: rows }),
		now: NOW,
		bytes: 2_048,
		where: WHERE,
		repo: REPO,
		root: ROOT,
	});
	return view.lanes.flatMap((lane) => lane.cards)[0]?.working;
}

describe("a card's ring", () => {
	test("turns for a card a live session holds inside a turn", () => {
		expect(working(card(), TURNING)).toBe(true);
		// `plan` is a lane work happens in too: a contract being written is a turn, not a signature.
		expect(working(card({ lane: "plan" }), TURNING)).toBe(true);
	});

	test("stays off when the holder is between turns, quiet, or not on the bus at all", () => {
		// Live, and outside a turn: idle is not working, and the lane's age is what says how long.
		expect(working(card(), [session()])).toBeUndefined();
		// A quiet heartbeat carrying a turn stamp is the wreckage of a crash, not a turn in progress.
		expect(working(card(), [session({ lastSeen: NOW - 20 * 60_000, turnAt: NOW - 30 * 60_000 })])).toBeUndefined();
		// An owner the bus holds no record for, and a page with no bus at all.
		expect(working(card(), [session({ id: "s-other" })])).toBeUndefined();
		expect(working(card(), undefined)).toBeUndefined();
	});

	test("stays off for a card nobody holds, a parked one, and a finished one", () => {
		expect(working(card({ owner: undefined, lane: "backlog" }), TURNING)).toBeUndefined();
		expect(working(card({ lane: "blocked" }), TURNING)).toBeUndefined();
		expect(working(card({ lane: "done" }), TURNING)).toBeUndefined();
	});

	test("stays off once the card asks for a signature, whatever its holder is doing", () => {
		// The rule #1274 gave the round: a presented card waits on a hand, so the turn says nothing about it.
		const presented = { ...COMPLETE, request: { by: "billing-core", at: NOW - 1_000 } };
		expect(working(card({ contract: presented }), TURNING)).toBeUndefined();
		expect(working(card({ lane: "plan", contract: presented }), TURNING)).toBeUndefined();
	});
});
