/**
 * The board result's rollup side: the line a round draws, and the sections it unfolds into.
 *
 * A rollup is what a `list` answers when the board is wide: the line says what a reader is asked
 * to decide, and the sections draw every card once, in the order the model reads them. The row's
 * own grammar — a lane's colour, a gate's word — is `result.test.ts`'s subject.
 */

import { describe, expect, test } from "bun:test";
import { coloringTheme } from "../../../../test/helpers/fakes.ts";
import {
	PEER,
	RESULT_WIDTH as WIDTH,
	SELF as ME,
	paintedRole as colour,
	resultCard as card,
	resultRollup as rollup,
} from "../../../../test/helpers/fixtures/board-cards.ts";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { RoundSummary } from "@gavin-hu/pi-bytefly/lib/record/board/round.ts";
import { collapsedLine, resultInput } from "./render.ts";

describe("the line a rollup draws", () => {
	/** One card in each group a reader acts on, so every count on the line is the round's own fact. */
	const asking: RoundSummary = {
		owners: [{ label: PEER.label, cards: [], done: [] }],
		ready: [],
		unassigned: [],
		shelved: [],
		unplanned: [],
		unapproved: [card({ id: "3" })],
		unreviewed: [card({ id: "7", lane: "execute" })],
		untold: [],
		requested: [],
		blocked: [card({ id: "4", lane: "blocked" })],
		untouched: [],
		done: [],
		archivable: [],
	};

	test("counts what the rollup asks a reader for, not what the board is made of", () => {
		const line = collapsedLine(coloringTheme, { action: "list", me: ME, cards: [], round: asking });
		expect(line).toContain("1 awaiting approval");
		expect(line).toContain("1 awaiting review");
		expect(line).toContain("1 blocked");
		// In the order the model's own first line prints them, so one board counts one way.
		expect(line.indexOf("awaiting approval")).toBeLessThan(line.indexOf("awaiting review"));
		expect(line.indexOf("awaiting review")).toBeLessThan(line.indexOf("1 blocked"));
		// A count of owners is what the board is made of, not what it asks: the line it used to lead
		// with is gone the moment the rollup names something to decide.
		expect(line).not.toContain("owner");
	});

	test("falls back to the board's size when the rollup asks nobody for anything", () => {
		const settled: RoundSummary = { ...asking, unapproved: [], unreviewed: [], blocked: [] };
		const line = collapsedLine(coloringTheme, { action: "list", me: ME, cards: [], round: settled });
		expect(line).toContain("1 owner");
		expect(line).not.toContain("awaiting");
	});
});

describe("a rollup under a narrowed listing", () => {
	/** A rollup holding one card, owned by the peer: the whole board's answer, which is not this session's. */
	const round = rollup({ owners: [{ label: PEER.label, cards: [card({ id: "4" })], done: [] }] });

	test("draws the slice first, unlabelled, and marks only its rows", () => {
		const mine = card({ id: "1", owner: { label: ME.label, id: ME.id } });
		const input = resultInput({ action: "list", me: ME, mine: true, narrowed: true, cards: [mine], round });
		if (input?.kind !== "sections") throw new Error("a rollup is sections");
		// The listing came first in the text, so it comes first here, and it is a listing rather
		// than a group of one: no label above it.
		expect(input.sections[0]?.label).toBeUndefined();
		expect(input.sections[0]?.rows.map((row) => row.id)).toEqual(["1"]);
		expect(input.sections[1]?.label).toBe(`${PEER.label} · 1`);
		// The accent means "this row is yours": the slice that asked for `mine` wears it, and the
		// rollup that answers for the whole board does not, even inside the same result.
		expect(input.sections[0]?.rowLine(mine, WIDTH, coloringTheme)).toContain(`${colour("accent")}#1`);
		expect(input.sections[1]?.rowLine(card({ id: "4" }), WIDTH, coloringTheme)).toContain(`${colour("label")}#4`);
	});

	test("draws the rollup alone when nothing was narrowed", () => {
		const input = resultInput({ action: "list", me: ME, cards: [card()], round });
		if (input?.kind !== "sections") throw new Error("a rollup is sections");
		// A bare `round` already draws every one of those cards in a group below, so a slice
		// above it would be the same rows twice.
		expect(input.sections.map((entry) => entry.label)).toEqual([`${PEER.label} · 1`]);
	});
});

describe("the rollup's sections", () => {
	test("names what needs a decision in ids, then draws every card once", () => {
		// The groups overlap by design — #3 is its owner's work and the lead's signature — so the
		// index says what to sign and the body says who holds what, without drawing one card twice.
		const held = (id: string, more: Partial<Card> = {}): Card =>
			card({ id, owner: { label: PEER.label, id: PEER.id }, ...more });
		const approval = held("3");
		const blocked = held("10", { lane: "blocked", waiting: { why: "a decision", by: "billing-core", at: 1 } });
		const pool = card({ id: "1", lane: "backlog", owner: undefined });
		const shelf = card({
			id: "9",
			lane: "backlog",
			owner: undefined,
			waiting: { why: "waiting on the release", by: "lead", at: 1 },
		});
		const finished = card({ id: "6", lane: "done", owner: { label: "billing-other", id: "s-other" } });
		const round = rollup({
			owners: [
				{ label: PEER.label, cards: [held("4"), approval, blocked], done: [] },
				{ label: "billing-other", cards: [], done: [finished] },
			],
			unassigned: [pool],
			shelved: [shelf],
			unapproved: [approval],
			blocked: [blocked],
			done: [finished],
			archivable: [finished],
		});
		const input = resultInput({ action: "list", me: ME, round, cards: [] });
		if (input?.kind !== "sections") throw new Error("a rollup is sections");
		expect(input.sections.map((entry) => entry.label)).toEqual([
			"awaiting approval · #3",
			"blocked · #10",
			`${PEER.label} · 3`,
			"Unassigned · 1",
			"Shelved · 1",
			"Done · 1",
		]);
		// An index line answers what to sign and nothing else: it carries no row, which is why the
		// card below it is drawn once rather than once per group it belongs to.
		expect(input.sections[0]?.rows).toEqual([]);
		// Every body row is a different card, and the heading counts what the section holds.
		const rows = input.sections.flatMap((entry) => entry.rows).map((row) => row.id);
		expect(rows).toEqual(["4", "3", "10", "1", "9", "6"]);
		expect(new Set(rows).size).toBe(rows.length);
	});

	test("stops a long section at its rows and names the rest by id", () => {
		const held = Array.from({ length: 20 }, (_, index) => card({ id: String(index + 1) }));
		const input = resultInput({
			action: "list",
			me: ME,
			round: rollup({ owners: [{ label: PEER.label, cards: held, done: [] }] }),
			cards: [],
		});
		if (input?.kind !== "sections") throw new Error("a rollup is sections");
		expect(input.sections[0]?.label).toBe(`${PEER.label} · 20`);
		expect(input.sections[0]?.rows).toHaveLength(8);
		// Twelve remain and a line names twelve, so this is the boundary: the case below is the one
		// that proves the cap holds past it.
		expect(input.sections[1]?.label).toBe("… 12 more: #9 #10 #11 #12 #13 #14 #15 #16 #17 #18 #19 #20");
		expect(input.sections[1]?.rows).toEqual([]);
	});

	test("counts the ids it cannot name, on a section the whole board feeds", () => {
		// `done` is every finished card the board has ever held — 361 here — so a remainder that named
		// all of them would be the unbounded block this shape exists to remove, moved onto one line.
		const pile = Array.from({ length: 40 }, (_, index) => card({ id: String(index + 1), lane: "done" }));
		const input = resultInput({ action: "list", me: ME, round: rollup({ done: pile, archivable: pile }), cards: [] });
		if (input?.kind !== "sections") throw new Error("a rollup is sections");
		expect(input.sections[0]?.label).toBe("Done · 40");
		expect(input.sections[1]?.label).toBe("… 32 more: #9 #10 #11 #12 #13 #14 #15 #16 #17 #18 #19 #20 +20");
	});

	test("leaves out an owner whose only card is finished, which `Done` already draws", () => {
		// `buildRound` keeps that owner's group on purpose: the round's text line counts what it
		// finished, so the group is the kit's answer and the empty heading is this caller's bug.
		const finished = card({ id: "8", lane: "done", owner: { label: "billing-other", id: "s-other" } });
		const round = rollup({
			owners: [
				{ label: PEER.label, cards: [card()], done: [] },
				{ label: "billing-other", cards: [], done: [finished] },
			],
			done: [finished],
			archivable: [finished],
		});
		const input = resultInput({ action: "list", me: ME, round, cards: [] });
		if (input?.kind !== "sections") throw new Error("a rollup is sections");
		expect(input.sections.map((entry) => entry.label)).toEqual([`${PEER.label} · 1`, "Done · 1"]);
		// The finished card is not lost with the heading: it is the `Done` section's row.
		expect(input.sections[1]?.rows.map((row) => row.id)).toEqual(["8"]);
	});
});
