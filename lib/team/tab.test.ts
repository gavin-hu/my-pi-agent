/**
 * How a session's row is named: the team's word when a slot holds it, the bus's address otherwise.
 *
 * The one question this suite asks is which word the frame carries and which one it marks, because
 * since #1059 a session has two: the address the bus derives and the name its slot gives it. The
 * rows, lanes and counts are `view.test.ts`'s; the join a card owner makes on the address is
 * `round-text.test.ts`'s.
 */

import { describe, expect, test } from "bun:test";
import type { RosterSession } from "../session/roster.ts";
import { buildView } from "../workflow/view.ts";

const NOW = 5_000;
const WHERE = "~/.pi/agent/board/8872d3adda0e";
const REPO = "my-pi-agent";
const ROOT = "/Users/someone/my-pi-agent";

/** A bus record, as `session-bus` writes one: the address a peer sends to. */
function record(overrides: Partial<RosterSession> = {}): RosterSession {
	return { id: "s-sam", label: "my-pi-agent-51d173", mode: "tui", lastSeen: NOW, mail: 0, ...overrides };
}

/** One frame over one row, made as the page's start makes it. */
function viewOf(roster: readonly (RosterSession & { name?: string })[], me = { label: "gavin" }, lead = "gavin") {
	return buildView({ me, cards: [], now: NOW, bytes: 0, where: WHERE, repo: REPO, root: ROOT, roster, lead });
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

	test("marks the seat's row by its name, which is the only word team.lead can match", () => {
		// `team.lead` is a name a person configured, so a row spelled as an address could never be
		// the seat: on this board the serving session's record is `my-pi-agent` and its slot is `gavin`.
		const named = viewOf([{ ...record({ id: "s-lead" }), name: "gavin" }]);
		expect(named.teammates?.map((mate) => mate.lead)).toEqual([true]);
		const addressed = viewOf([record({ id: "s-lead" })]);
		expect(addressed.teammates?.map((mate) => mate.lead)).toEqual([undefined]);
	});

	test("marks the page's own row by the name the seat answers to", () => {
		// The page is served as the lead's name rather than as whoever holds the record, so `you` is
		// the same comparison `lead` makes, from the actor's side.
		const view = viewOf([{ ...record({ id: "s-lead" }), name: "gavin" }]);
		expect(view.teammates?.map((mate) => mate.you)).toEqual([true]);
	});

	test("leaves another machine's row unmarked even when a local address matches", () => {
		// A label is a name two machines can hold at once, so a foreign record is never this page's row.
		const view = viewOf([{ ...record({ id: "s-lead", foreign: true, host: "elsewhere" }), name: "gavin" }]);
		expect(view.teammates?.map((mate) => mate.you)).toEqual([false]);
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
