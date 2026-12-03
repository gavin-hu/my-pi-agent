/**
 * How a session's row is named, and which row the seat marks.
 *
 * The one question this suite asks is which word the frame carries and which row it pins as the
 * lead, because a row has a name and the role has an identity: a name is what a reader looks for,
 * and the lease's holder id is what decides the mark. The rows, lanes and counts are
 * `view.test.ts`'s; the join a card owner makes on the address is `round-text.test.ts`'s.
 */

import { describe, expect, test } from "bun:test";
import type { RosterSession } from "../session/roster.ts";
import { SESSION_TTL_MS } from "../session/roster.ts";
import { buildView } from "../workflow/view.ts";

const NOW = 5_000;
const WHERE = "~/.pi/agent/board/8872d3adda0e";
const REPO = "my-pi-agent";
const ROOT = "/Users/someone/my-pi-agent";

/** A bus record, as `session-bus` writes one: the address a peer sends to. */
function record(overrides: Partial<RosterSession> = {}): RosterSession {
	return { id: "s-sam", label: "my-pi-agent-51d173", mode: "tui", lastSeen: NOW, mail: 0, ...overrides };
}

/** One frame over one row, made as the page's read makes it: a roster, and the seat's holder. */
function viewOf(roster: readonly (RosterSession & { name?: string })[], seat?: string) {
	return buildView({
		cards: [],
		now: NOW,
		bytes: 0,
		where: WHERE,
		repo: REPO,
		root: ROOT,
		roster,
		...(seat === undefined ? {} : { seat }),
	});
}

describe("the name a session's row carries", () => {
	test("draws the team's word and keeps the address beside it", () => {
		const view = viewOf([{ ...record(), name: "sam" }]);
		// Both, because they answer different questions: the row is read by the name, and the address
		// is what a peer copies into `session send` and what a card owner joins on.
		expect(view.teammates?.map((mate) => [mate.name, mate.label])).toEqual([["sam", "my-pi-agent-51d173"]]);
	});

	test("draws the id's tail when the record carries no name", () => {
		// A session nobody named — every session before it joins — is drawn by the tail of its id, which
		// is a word a reader can still match to a row and no peer resolves (#1099).
		expect(viewOf([record()]).teammates?.map((mate) => mate.name)).toEqual(["s-sam"]);
	});

	test("marks the seat's row by the holder id, never by the name a row wears", () => {
		// A lease records an identity, so a row spelled as an address is still the seat, and a row
		// wearing the holder's own name is somebody else.
		const named = viewOf([{ ...record({ id: "s-lead" }), name: "gavin" }], "s-lead");
		expect(named.teammates?.map((mate) => mate.lead)).toEqual([true]);
		const namesake = viewOf([record({ id: "s-lead" }), { ...record({ id: "s-other" }), name: "gavin" }], "s-other");
		expect(namesake.teammates?.map((mate) => [mate.id, mate.lead])).toEqual([
			["s-lead", undefined],
			["s-other", true],
		]);
	});

	test("marks no row when the lease is nobody's", () => {
		const view = viewOf([{ ...record({ id: "s-lead" }), name: "gavin" }]);
		expect(view.teammates?.map((mate) => mate.lead)).toEqual([undefined]);
	});

	test("a rename is news, so the frame signs it", () => {
		// A slot is a file the page's tick does not watch: the standings stamp is what re-reads it, and
		// the signature is what makes the rebuilt frame a frame to push rather than a parse nobody sees.
		const before = viewOf([record()]);
		const after = viewOf([{ ...record(), name: "sam" }]);
		expect(after.sig).not.toBe(before.sig);
	});

	test("carries the record's id, so a row and its cards pair by identity", () => {
		// Two records may hold one name now (#925): the id is the join's key, and the frame signs it too —
		// two rows that differ only by which session they are would otherwise sign the same frame.
		const twins = [record({ id: "s-one" }), record({ id: "s-two" })];
		const view = viewOf(twins);
		expect(view.teammates?.map((mate) => [mate.id, mate.label])).toEqual([
			["s-one", "my-pi-agent-51d173"],
			["s-two", "my-pi-agent-51d173"],
		]);
		expect(view.sig).toContain("s-one:");
		expect(view.sig).toContain("s-two:");
	});
});

describe("the clock a session's activity word is read against", () => {
	const TURN = NOW - 120_000;

	test("carries the turn's start beside the word, so the row can say how long", () => {
		// The word alone cannot tell a long think from a stuck one: the age is the turn's own clock, and
		// it rides the row so the pill can print it without a second read of the record.
		const view = viewOf([record({ turnAt: TURN })]);
		expect(view.teammates?.map((mate) => [mate.working, mate.turnAt])).toEqual([[true, TURN]]);
	});

	test("does not believe a turn the heartbeat no longer backs", () => {
		// A process killed mid-run leaves `turnAt` behind, so the pair is read only beside a fresh
		// heartbeat: what the page then draws is the quiet row, and that row carries no turn at all.
		const view = viewOf([record({ turnAt: TURN, lastSeen: NOW - SESSION_TTL_MS - 1 })]);
		expect(view.teammates?.map((mate) => [mate.state, mate.working, mate.turnAt])).toEqual([
			["quiet", undefined, undefined],
		]);
	});

	test("a turn beginning is news, so the frame signs it", () => {
		// The start is fixed for the length of a turn and the age moves every second: signing the start
		// is one frame per turn, while signing the age would be one per second.
		const before = viewOf([record({ turnAt: TURN })]);
		const after = viewOf([record({ turnAt: TURN + 60_000 })]);
		expect(after.sig).not.toBe(before.sig);
	});
});
