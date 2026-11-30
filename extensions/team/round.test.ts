/**
 * The round as text: what `/team` prints, and what `/team who` lists — `./round.ts`.
 *
 * Pure cases, because the module is: a card fixture, a clock and a roster, with no store, no mount
 * and no notification. The cap is asserted against the lines a reader would count, so a change to
 * `MAX_ROUND_LINES` has to be paid for in the case rather than absorbed by it.
 */

import { describe, expect, test } from "bun:test";
import { minuteOldCards } from "../../test/helpers/fixtures/board.ts";
import type { RosterSession } from "../../lib/session-roster.ts";
import { STANDING_VERSION, type Standing } from "../../lib/workflow/standing.ts";
import type { TeammateRow } from "../../lib/workflow/teammates.ts";
import { MAX_ROUND_LINES, type PresenceRow, roundText, whoIsHere, whoText } from "./round.ts";

const NOW = 1_760_000_000_000;

// A card a minute old, as the store would have written it.
const card = minuteOldCards(NOW);

/** A bus record. */
function mate(label: string, lastSeen: number): RosterSession {
	return { id: `s-${label}`, label, mode: "tui", lastSeen, mail: 0 };
}

/** A record whose process is gone: no host runs a pid that high. */
function dead(label: string): RosterSession {
	return { ...mate(label, NOW - 60_000), pid: 999_999_999 };
}

/** A slot a session holds, as the team store writes one. */
function slot(label: string, holderId: string, holderLabel = holderId): Standing {
	return {
		v: STANDING_VERSION,
		label,
		kind: "teammate",
		grants: [],
		holder: { id: holderId, label: holderLabel },
		since: NOW,
		lastSeen: NOW,
	};
}

/** The `- ` rows under one section head, and nothing when the section is not there. */
function rowsOf(listing: string, label: string): string[] {
	const lines = listing.split("\n");
	const at = lines.findIndex((line) => line.startsWith(`${label} (`));
	if (at < 0) return [];
	const rows: string[] = [];
	for (const line of lines.slice(at + 1)) {
		if (!line.startsWith("- ")) break;
		rows.push(line);
	}
	return rows;
}

/** The rows a group prints, as the listing spells them. */
function rowLines(group: readonly PresenceRow[]): string[] {
	return group.map((row) => `- ${row.line}${row.silent ? " · not listening" : ""}`);
}

describe("roundText", () => {
	test("an empty board is one sentence, not a headline of zeroes", () => {
		expect(roundText([], NOW)).toBe("team: nothing to report — the board is empty");
	});

	test("names a dead owner's cards, and says who is gone rather than quiet", () => {
		const cards = [
			card("1", { lane: "execute", owner: { label: "billing-core" }, updatedAt: NOW - 2 * 60_000 }),
			card("2", { lane: "blocked", owner: { label: "billing-core" } }),
			card("3", { lane: "done", owner: { label: "billing-core" } }),
			card("4", { lane: "execute", owner: { label: "ops-helper" }, updatedAt: NOW - 2 * 60_000 }),
		];
		const roster = [mate("billing-lead", NOW), dead("billing-core"), mate("ops-helper", NOW - 20 * 60_000)];
		const lines = roundText(cards, NOW, roster).split("\n");
		// The instruction comes before the tail: who died is the quieter fact.
		expect(lines).toContain("board reclaim #1, #2 — billing-core is not running");
		// The tail counts what it can point at, rather than naming every session a second time.
		expect(lines.at(-1)).toBe("1 of 3 sessions live — /team who lists them");
		// A card finished by a dead owner is history, not work to reclaim.
		const reclaim = lines.find((line) => line.startsWith("board reclaim "));
		expect(reclaim).not.toContain("#3");
	});

	test("prints the rollup, then the count of who is live", () => {
		const cards = [
			card("1"),
			card("2", { lane: "execute", owner: { label: "billing-core" } }),
			card("3", {
				lane: "blocked",
				owner: { label: "billing-core" },
				notes: [{ by: "x", at: NOW, text: "gateway" }],
			}),
		];
		const roster = [mate("billing-lead", NOW), mate("ops-helper", NOW - 20 * 60_000)];
		expect(roundText(cards, NOW, roster).split("\n")).toEqual([
			"1 owner · 3 features · 0 ready · 1 unassigned · 0 shelved · 0 unplanned · 0 awaiting approval · 1 awaiting review · 0 untold · 0 requested · 1 blocked · 0 unwritten · 0 done",
			"billing-core (2 cards): #2 execute, #3 blocked",
			"unassigned (1): #1 backlog",
			"unreviewed (1): #2 execute",
			"blocked (1): #3 blocked — gateway",
			"1 of 2 sessions live — /team who lists them",
		]);
	});

	test("counts an owner's cards on its own line, and live sessions on the last", () => {
		// The defect this holds apart: an owner holding nothing printed `0 live` two lines above a tail
		// that counts sessions live, and a seat read the owner's line as a dead session and reclaimed a
		// live peer's card. Both lines are asserted on **one message**, because a case per line cannot
		// notice an edit that puts the collision back the other way round.
		const cards = [
			card("1", { lane: "execute", owner: { label: "billing-core" } }),
			card("2", { lane: "done", owner: { label: "billing-other" } }),
		];
		const roster = [mate("billing-core", NOW), mate("billing-other", NOW)];
		const lines = roundText(cards, NOW, roster).split("\n");
		expect(lines).toContain("billing-other (0 cards, 1 done)");
		// No line of the message counts cards as `live`: the word belongs to the tail alone.
		expect(lines.some((line) => /\(\d+ live/.test(line))).toBe(false);
		expect(lines.at(-1)).toBe("2 of 2 sessions live — /team who lists them");
	});

	test("names an owner by the record the bus holds, so a rename reads once", () => {
		// The card records the name its claim wrote; `/team join billing-core` moved the bus record and
		// no card, so the round has to ask the roster before it groups or compares a label.
		const cards = [card("1", { lane: "execute", owner: { id: "s-core", label: "team-agent-score" } })];
		const lines = roundText(cards, NOW, [{ ...mate("billing-core", NOW), id: "s-core" }]).split("\n");
		expect(lines).toContain("billing-core (1 card): #1 execute");
		// One owner, and no second one for the name the card kept — not even in the tail's count.
		expect(lines.some((line) => line.includes("team-agent-score"))).toBe(false);
		expect(lines.at(-1)).toBe("1 of 1 session live — /team who lists them");
	});

	test("names an owner by the team's word when the roster carries one", () => {
		// #1083: since #1077 the record's label is the session's title or its id verbatim, so a round
		// handed the records alone prints a machine's word. The slot the caller read is what a reader is
		// owed, and a record no slot holds still prints its own word.
		const cards = [card("1", { lane: "execute", owner: { id: "s-core", label: "my-pi-agent-51d173" } })];
		const roster: TeammateRow[] = [{ ...mate("my-pi-agent-51d173", NOW), id: "s-core", name: "kate" }];
		const lines = roundText(cards, NOW, roster).split("\n");
		expect(lines).toContain("kate (1 card): #1 execute");
		expect(lines.some((line) => line.includes("my-pi-agent-51d173"))).toBe(false);
	});

	test("names a quiet owner's cards, and leaves an owner with no record to the fact line", () => {
		const cards = [
			card("1", { lane: "execute", owner: { label: "ops-helper" } }),
			card("2", { lane: "plan", owner: { label: "nobody-home" } }),
		];
		const lines = roundText(cards, NOW, [mate("ops-helper", NOW - 20 * 60_000)]).split("\n");
		// Quiet is one of the two states the board lets a peer take a card from. A label the bus has no
		// record of is not: a live session that never joined looks exactly the same.
		expect(lines).toContain("board reclaim #1 — ops-helper has gone quiet");
		expect(lines.some((line) => line.startsWith("board reclaim ") && line.includes("nobody-home"))).toBe(false);
		// No live session, and the owner with no record is not one: the count says so before the rows do.
		expect(lines.at(-1)).toBe("0 of 1 session live — /team who lists them");
	});

	test("says nothing about who is here when the bus has recorded nobody", () => {
		expect(roundText([card("1")], NOW)).not.toContain("/team who");
		expect(roundText([card("1")], NOW, [])).not.toContain("/team who");
	});

	test("folds the owners a bus has no record of, so the queue keeps its lines", () => {
		// The round's cap is a notify's limit, and one line per finished owner used to spend it:
		// the owners nobody answers for are one line now, and the cards that need a decision are
		// the lines a lead reads.
		const cards = [
			card("1", { lane: "done", owner: { label: "billing-old" } }),
			card("2", { lane: "done", owner: { label: "billing-older" } }),
			card("3", { lane: "done", owner: { label: "billing-older" } }),
			card("4"),
		];
		const lines = roundText(cards, NOW, [mate("billing-lead", NOW)]).split("\n");
		expect(lines).toContain("2 owners with no record · 3 done");
		expect(lines).toContain("unassigned (1): #4 backlog");
		expect(lines.some((line) => line.startsWith("billing-older"))).toBe(false);
	});

	test("prints its tail on top of the cap, which counts the rollup's own lines", () => {
		const cards = Array.from({ length: 20 }, (_, index) =>
			card(String(index + 1), { lane: "execute", owner: { label: `owner-${index}` } }),
		);
		cards.push(card("21", { lane: "execute", owner: { label: "ops-helper" } }));
		const lines = roundText(cards, NOW, [dead("ops-helper")]).split("\n");
		// The cap holds the rollup, and the two lines that say what to do about dead work ride on top:
		// the count in "… N more" is the rollup's overflow alone, so a reader can act on it.
		expect(lines).toHaveLength(MAX_ROUND_LINES + 3);
		// The overflow names the surface that draws the rest: a count with no door was a dead end.
		expect(lines[MAX_ROUND_LINES]).toMatch(/^… \d+ lines more — \/board draws the whole round$/);
		expect(lines[MAX_ROUND_LINES + 1]).toBe("board reclaim #21 — ops-helper is not running");
		expect(lines.at(-1)).toBe("0 of 1 session live — /team who lists them");
	});

	test("folds the reclaim lines at five, and names the surface that shows the rest", () => {
		// The round is one notify, so both of its growing parts are bounded: the rollup at ten lines
		// and the verbs at five, the number the page's own queue folds at. The five is stated here
		// rather than read from the module, because a case that read the constant would stay green
		// while the fold moved.
		const cards = Array.from({ length: 6 }, (_, index) =>
			card(String(index + 1), { lane: "execute", owner: { label: `stopped-${index}` } }),
		);
		const roster = cards.map((_, index) => dead(`stopped-${index}`));
		const lines = roundText(cards, NOW, roster).split("\n");

		expect(lines.filter((line) => line.startsWith("board reclaim "))).toHaveLength(5);
		// The elision counts owners, because the line is per owner, and it names the surface that can
		// show the last one — a count with no door is a dead end.
		expect(lines).toContain("… 1 owner more — /board shows them");
		// The folded owner has no verb of its own, which is what the count stands in for. The rollup may
		// still name it — who holds what is the rollup's business — so the assertion is about the
		// reclaim line, not about the label.
		expect(lines.some((line) => line.startsWith("board reclaim ") && line.includes("stopped-5"))).toBe(false);
	});

	test("caps a long round and says how many lines it left out", () => {
		const cards = Array.from({ length: 20 }, (_, index) =>
			card(String(index + 1), { lane: "execute", owner: { label: `owner-${index}` } }),
		);
		const lines = roundText(cards, NOW).split("\n");
		expect(lines).toHaveLength(MAX_ROUND_LINES + 1);
		expect(lines.at(-1)).toMatch(/^… \d+ lines more — \/board draws the whole round$/);
	});
});

describe("whoText", () => {
	test("is one sentence when the repository has no bus at all", () => {
		expect(whoText([card("1")], NOW)).toBe("team: no session bus on this repository — nobody has joined");
	});

	test("prints a row per session, grouped, with a zero group drawn rather than left out", () => {
		const cards = [
			card("1", { lane: "execute", owner: { label: "billing-core" }, updatedAt: NOW - 2 * 60_000 }),
			card("2", { lane: "blocked", owner: { label: "billing-core" } }),
			card("3", { lane: "execute", owner: { label: "ops-core" }, updatedAt: NOW - 2 * 60_000 }),
			card("4", { lane: "plan", owner: { label: "nobody-home" } }),
			card("5"),
		];
		const roster = [mate("billing-lead", NOW), dead("billing-core"), mate("ops-core", NOW - 20 * 60_000)];
		expect(whoText(cards, NOW, roster).split("\n")).toEqual([
			"team: 3 sessions on the bus",
			"live (1)",
			"- billing-lead — idle",
			"quiet (1)",
			"- ops-core — #3 execute",
			"not on the bus (1)",
			"- nobody-home — #4 plan",
			"gone (1)",
			"- billing-core — #1 execute +1",
		]);
	});

	test("draws an empty group, so a missing state is not read as a clean team", () => {
		expect(whoText([], NOW, [mate("billing-lead", NOW)]).split("\n")).toEqual([
			"team: 1 session on the bus",
			"live (1)",
			"- billing-lead — idle",
			"quiet (0)",
			"- none",
			"not on the bus (0)",
			"- none",
			"gone (0)",
			"- none",
		]);
	});

	test("flags a peer that is not listening on its own row, and prints it once", () => {
		const roster = [
			mate("billing-lead", NOW),
			{
				id: "s-core",
				label: "billing-core",
				mode: "tui",
				lastSeen: NOW,
				mail: 0,
				watching: { armed: false, wake: false },
			},
			{
				id: "s-old",
				label: "ops-helper",
				mode: "tui",
				lastSeen: NOW - 20 * 60_000,
				mail: 0,
				watching: { armed: false, wake: false },
			},
		];
		const cards = [card("1", { lane: "execute", owner: { label: "billing-core" } })];
		const listing = whoText(cards, NOW, roster);
		expect(rowsOf(listing, "live")).toEqual(["- billing-lead — idle", "- billing-core — #1 execute · not listening"]);
		// A quiet record that is disarmed is not flagged: the flag marks a live peer whose mail waits for
		// its next turn, and a session that has gone quiet is already the louder fact about it.
		expect(rowsOf(listing, "quiet")).toEqual(["- ops-helper — idle"]);
		// A paragraph named a silent peer twice by design — under `live:` and under `not listening:` — but
		// one row per session cannot: the flag rides the row that already names it.
		expect(listing.split("\n").filter((line) => line.includes("billing-core"))).toHaveLength(1);
	});

	test("names an owner the bus has no record of, which the roster cannot answer", () => {
		// The group that regresses the first time somebody simplifies the read to the roster alone:
		// these owners come from `round.owners`, a session holding cards the bus has never heard of.
		const cards = [card("2", { lane: "plan", owner: { label: "nobody-home" } })];
		const listing = whoText(cards, NOW, [mate("billing-lead", NOW)]);
		expect(rowsOf(listing, "not on the bus")).toEqual(["- nobody-home — #2 plan"]);
	});

	test("elides nothing, however long the team", () => {
		const roster = Array.from({ length: 30 }, (_, index) => mate(`session-${index}`, NOW));
		const listing = whoText([], NOW, roster);
		expect(rowsOf(listing, "live")).toHaveLength(30);
		// The word exists because `/team`'s notify cannot say this: no cap, and no "… N more".
		expect(listing.split("\n").some((line) => line.endsWith("more"))).toBe(false);
	});

	test("reads the grouping the round's tail counts, so the two cannot disagree", () => {
		// The assertion is against the grouping itself — `whoIsHere` — not a restatement of its group
		// names: a change to one surface that stops reading it fails the other's rows here.
		const cards = [
			card("1", { lane: "execute", owner: { label: "billing-core" }, updatedAt: NOW - 2 * 60_000 }),
			card("2", { lane: "blocked", owner: { label: "billing-core" } }),
			card("3", { lane: "execute", owner: { label: "ops-core" }, updatedAt: NOW - 2 * 60_000 }),
			card("4", { lane: "plan", owner: { label: "nobody-home" } }),
			card("5", { lane: "execute", owner: { label: "ops-helper" }, updatedAt: NOW - 2 * 60_000 }),
		];
		const roster = [
			mate("billing-lead", NOW),
			{
				id: "s-helper",
				label: "ops-helper",
				mode: "tui",
				lastSeen: NOW,
				mail: 0,
				watching: { armed: false, wake: false },
			},
			mate("ops-core", NOW - 20 * 60_000),
			dead("billing-core"),
		];
		const here = whoIsHere(cards, NOW, roster);
		const listing = whoText(cards, NOW, roster);
		expect(rowsOf(listing, "live")).toEqual(rowLines(here.live));
		expect(rowsOf(listing, "quiet")).toEqual(rowLines(here.quiet));
		expect(rowsOf(listing, "not on the bus")).toEqual(rowLines(here.absent));
		expect(rowsOf(listing, "gone")).toEqual(rowLines(here.gone));
		// The round no longer names a session at all: it counts the live ones and points at these rows.
		expect(roundText(cards, NOW, roster).split("\n").at(-1)).toBe("2 of 4 sessions live — /team who lists them");
	});

	test("answers about one session when a label is named, an owner with no record included", () => {
		const cards = [card("4", { lane: "execute", owner: { label: "nobody-home" } })];
		const roster = [mate("billing-lead", NOW), dead("billing-core")];
		expect(whoText(cards, NOW, roster, "billing-lead")).toBe("team: billing-lead — idle · live");
		expect(whoText(cards, NOW, roster, "billing-core")).toBe("team: billing-core — idle · gone");
		// The owner the board names and the bus has no record of is still a session a lead asks about.
		expect(whoText(cards, NOW, roster, "nobody-home")).toBe("team: nobody-home — #4 execute · not on the bus");
		// The label is compared the way the board compares it, so a typed case still finds the record.
		expect(whoText(cards, NOW, roster, "Billing-Lead")).toBe("team: billing-lead — idle · live");
	});

	test("carries the not-listening flag into a single answer", () => {
		const roster = [
			{
				id: "s-core",
				label: "billing-core",
				mode: "tui",
				lastSeen: NOW,
				mail: 0,
				watching: { armed: false, wake: false },
			},
		];
		expect(whoText([], NOW, roster, "billing-core")).toBe("team: billing-core — idle · live · not listening");
	});

	test("names a session from the slot that holds it, and answers to either word", () => {
		const roster = [mate("profile-7", NOW)];
		const slots = [slot("billing-core", "s-profile-7")];
		// The name the team gave the session is what the row prints, and the bus's address stays the key
		// the lookup and the ordering use — one surface, two words, and neither is a copy of the other.
		expect(rowsOf(whoText([], NOW, roster, "", slots), "live")).toEqual(["- billing-core — idle"]);
		expect(whoText([], NOW, roster, "profile-7", slots)).toBe("team: billing-core — idle · live");
		expect(whoText([], NOW, roster, "billing-core", slots)).toBe("team: billing-core — idle · live");
		// No slot, no name: the row is the address it always was.
		expect(rowsOf(whoText([], NOW, roster), "live")).toEqual(["- profile-7 — idle"]);
		// A retired slot is a tombstone, not a holder, so it names nobody.
		const retired = [{ ...slots[0], kind: "retired" as const, holder: undefined }];
		expect(rowsOf(whoText([], NOW, roster, "", retired), "live")).toEqual(["- profile-7 — idle"]);
	});

	test("says so when the label names nobody, and points at the listing", () => {
		expect(whoText([], NOW, [mate("billing-lead", NOW)], "ghost")).toBe(
			'team: no session or owner named "ghost" — /team who lists who is here',
		);
	});
});
