/**
 * The rollup: the lead's answer to "who is holding what, and what needs me".
 *
 * It is computed from the cards alone, so these cases pin what a card can say —
 * and the two things it deliberately cannot: whether a session is still alive, and
 * whether two owners are one owner beyond their labels matching.
 */

import { describe, expect, test } from "bun:test";
import { boardCard as cardFixture } from "../../../../../test/helpers/fixtures/board-cards.ts";
import { type Card, laneSince } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { promiseEvidence } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { LANES } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import { buildRound, gateOf, UNTOUCHED_MS } from "./round.ts";

const NOW = 1_000_000;

/** A card in a given lane, held by `owner` unless it is a todo. */
function card(id: string, overrides: Partial<Card> = {}): Card {
	const base = cardFixture(id, { updatedAt: NOW, by: "lead", ...overrides });
	// A sign a fixture states is stamped with the evidence it was shown, as `readCard` stamps one: the
	// promise covers the four lines, the plan path and the plan digest. No case here states a stale sign
	// on purpose, so it is stamped whatever it carried — a helper that skipped a record already holding
	// one stamped a card the caller then gave a plan path, and read as outgrown.
	const promise = promiseEvidence(base);
	const approved = base.contract?.approved;
	const contract =
		base.contract === undefined || approved === undefined
			? base.contract
			: { ...base.contract, approved: { ...approved, evidence: promise } };
	const review = base.review === undefined ? undefined : { ...base.review, evidence: promise };
	return { ...base, ...(contract === undefined ? {} : { contract }), ...(review === undefined ? {} : { review }) };
}

/** An executing card, which is where most groups come from. */
function doing(id: string, overrides: Partial<Card> = {}): Card {
	return card(id, { lane: "execute", owner: { id: `s-${id}`, label: "billing-core" }, ...overrides });
}

/** A card in `plan` whose plan was never recorded: the contract may or may not be written. */
function planning(id: string, contract: Card["contract"] = undefined): Card {
	return card(id, {
		lane: "plan",
		owner: { id: `s-${id}`, label: "billing-core" },
		...(contract === undefined ? {} : { contract }),
	});
}

/** A card in `plan` with its plan recorded, which is what `execute` asks for. */
function planned(id: string, contract: Card["contract"] = undefined): Card {
	// Stamped through `card`, because the path added here is part of the promise a sign covers.
	return card(id, { ...planning(id, contract), planPath: `plans/${id}.md` });
}

const COMPLETE = { goal: "g", acceptance: "a", scopeOut: "s", verify: "bun run check" };

/** A complete contract a session has presented a run against: the fact `gateOf` reads (#1274). */
const PRESENTED = { ...COMPLETE, request: { by: "billing-core", at: NOW } };

describe("buildRound", () => {
	test("keeps an owner whose every card is done, and counts each kind once", () => {
		const round = buildRound(
			[
				doing("1"),
				card("2", { lane: "done", owner: { id: "s-ben", label: "ben" } }),
				card("3", { lane: "done", owner: { id: "s-ben", label: "ben" } }),
			],
			NOW,
		);
		// A teammate who finished has not left: the group stays, holding no live card.
		const ben = round.owners.find((group) => group.label === "ben");
		expect(ben?.cards).toEqual([]);
		expect(ben?.done.map((entry) => entry.id)).toEqual(["2", "3"]);
		// The live tally still reads what the lanes read: a done card is counted in `done`.
		expect(round.owners.flatMap((group) => group.cards).map((entry) => entry.id)).toEqual(["1"]);
		expect(round.done.map((entry) => entry.id)).toEqual(["2", "3"]);
	});

	test("groups unfinished cards by owner, ordered by label", () => {
		const round = buildRound(
			[
				doing("1", { owner: { label: "web" } }),
				doing("2", { owner: { label: "api" } }),
				doing("3", { owner: { label: "web" } }),
			],
			NOW,
		);
		expect(round.owners.map((group) => group.label)).toEqual(["api", "web"]);
		expect(round.owners[1]?.cards.map((entry) => entry.id)).toEqual(["1", "3"]);
	});

	test("one owner spelled two ways is one owner, keeping the first spelling", () => {
		const round = buildRound(
			[doing("1", { owner: { label: "Billing-Core" } }), doing("2", { owner: { label: "billing-core" } })],
			NOW,
		);
		expect(round.owners).toHaveLength(1);
		expect(round.owners[0]?.label).toBe("Billing-Core");
		expect(round.owners[0]?.cards).toHaveLength(2);
	});

	test("a finished card is history, not an owner's live work", () => {
		const round = buildRound([doing("1"), card("2", { lane: "done", owner: { label: "billing-core" } })], NOW);
		expect(round.owners[0]?.cards.map((entry) => entry.id)).toEqual(["1"]);
		expect(round.done.map((entry) => entry.id)).toEqual(["2"]);
	});

	test("unassigned is every backlog card nobody set aside", () => {
		const round = buildRound([card("1"), doing("2"), card("3")], NOW);
		expect(round.unassigned.map((entry) => entry.id)).toEqual(["1", "3"]);
	});

	test("a shelved card leaves unassigned for its own group, and moves no lane", () => {
		const shelved = card("2", { waiting: { why: "waiting on the release", by: "billing-lead", at: NOW } });
		const round = buildRound([card("1"), shelved], NOW);
		expect(round.unassigned.map((entry) => entry.id)).toEqual(["1"]);
		expect(round.shelved.map((entry) => entry.id)).toEqual(["2"]);
	});

	test("a complete, approved contract with no plan is unplanned, not awaiting approval", () => {
		// The migration case: `execute` refuses a card with no artifact, so the queue that
		// leads somewhere has to keep it rather than filing it as done with its decision.
		const approvedNoPlan = planning("1", {
			goal: "g",
			acceptance: "a",
			scopeOut: "s",
			approved: { by: "lead", at: NOW },
		});
		const round = buildRound([approvedNoPlan], NOW);
		expect(round.unplanned.map((entry) => entry.id)).toEqual(["1"]);
		expect(round.unapproved).toEqual([]);
	});

	test("unplanned is a plan card whose contract is still missing a line", () => {
		const round = buildRound([planning("1"), planned("2", COMPLETE)], NOW);
		expect(round.unplanned.map((entry) => entry.id)).toEqual(["1"]);
	});

	test("a plan file with half a contract is unplanned, which the row used to call planned", () => {
		// The drift `gateOf` removed: the round read `planPath` plus a complete contract, the
		// transcript's row read `planPath` alone, so this card was `unplanned` here and `planned`
		// there. One rule in `round.ts` answers both now.
		const half = { goal: "g", acceptance: "a" } as Card["contract"];
		const round = buildRound([planned("1", half)], NOW);
		expect(round.unplanned.map((entry) => entry.id)).toEqual(["1"]);
		expect(round.unapproved).toEqual([]);
	});

	test("unapproved is a complete contract nobody has signed, which is the lead's queue", () => {
		const round = buildRound(
			[planned("1", COMPLETE), planned("2", { ...COMPLETE, approved: { by: "billing-lead", at: NOW } })],
			NOW,
		);
		expect(round.unapproved.map((entry) => entry.id)).toEqual(["1"]);
	});

	test("unreviewed is every presented run nobody has spot-checked, whatever its clock says", () => {
		// The spot-check is owed from the presentation, so the group needs no untouched window to notice
		// it: a run presented a millisecond ago is already here, which is what a peer that finishes in ten
		// minutes depends on.
		const round = buildRound(
			[
				doing("1", { updatedAt: NOW, contract: PRESENTED }),
				doing("2", { contract: PRESENTED, review: { by: "lead", at: NOW } }),
				planned("3", { ...COMPLETE, approved: { by: "lead", at: NOW } }),
			],
			NOW,
		);
		expect(round.unreviewed.map((entry) => entry.id)).toEqual(["1"]);
	});

	test("a request speaks only in a lane that can write its signature", () => {
		// #1332: a released card kept the present its holder had made, so the round listed it as unassigned
		// and requested at once, and the seat's OWED line named a keystroke the lane refuses. The ask is
		// the lane's, so the pool, a park and the history answer nothing.
		const loose = card("1", { lane: "backlog", contract: PRESENTED });
		const parked = card("2", {
			lane: "blocked",
			owner: { id: "s-2", label: "billing-core" },
			waiting: { why: "legal signs", by: "gavin", at: NOW },
			contract: PRESENTED,
		});
		const finished = card("3", {
			lane: "done",
			owner: { id: "s-3", label: "billing-core" },
			landed: { sha: "1d3a8ce", at: NOW },
			contract: PRESENTED,
		});
		const round = buildRound([loose, parked, finished], NOW);
		expect(round.requested).toEqual([]);
		expect(round.unassigned.map((entry) => entry.id)).toEqual(["1"]);
		// The two lanes that can give the signature still count: plan's approval and execute's run.
		const asked = [planned("4", PRESENTED), doing("5", { contract: PRESENTED })];
		expect(buildRound(asked, NOW).requested.map((entry) => entry.id)).toEqual(["4", "5"]);
	});

	test("an executing card with nothing presented owes no spot-check", () => {
		// #1274: the lane alone is not the fact. A card that has only just entered `execute` has no run
		// to review, and the sign OWED would invite is refused on a tree that carries no work — so the
		// gate is the presentation, and `untouched` is what names work that has gone quiet.
		const fresh = doing("1");
		expect(buildRound([fresh], NOW).unreviewed).toEqual([]);
		expect(gateOf(fresh)).toBeUndefined();
		expect(gateOf({ ...fresh, contract: PRESENTED })).toBe("review");
	});

	test("a spot-check a reclaim carried keeps speaking while its promise does", () => {
		// Staleness is arithmetic: a sign is judged against the promise it recorded, not against the lane
		// entry, so a review a reclaim carried still speaks for the same promise until the promise changes.
		// The request rides the fixture because a card carrying both is the only shape this half can be
		// asked of: a sign consumes the request it answers, and `speaks` is the fact left when one is there.
		const again = doing("1", {
			contract: PRESENTED,
			review: { by: "lead", at: NOW - 1_000 },
			log: [
				{ lane: "backlog", at: NOW - 500, by: "billing-core" },
				{ lane: "execute", at: NOW, by: "billing-core" },
			],
		});
		expect(buildRound([again], NOW).unreviewed).toEqual([]);
	});

	test("unreviewed and untouched are the same card when its owner has gone quiet", () => {
		// Two facts, one card: the lead still owes the spot-check on a presented run, and nobody has
		// written it since.
		const round = buildRound([doing("1", { updatedAt: NOW - UNTOUCHED_MS, contract: PRESENTED })], NOW);
		expect(round.unreviewed.map((entry) => entry.id)).toEqual(["1"]);
		expect(round.untouched.map((entry) => entry.id)).toEqual(["1"]);
	});

	test("blocked and done are their own lists", () => {
		const round = buildRound(
			[
				card("1", { lane: "blocked", owner: { label: "billing-core" } }),
				card("2", { lane: "done", owner: { label: "x" } }),
			],
			NOW,
		);
		expect(round.blocked.map((entry) => entry.id)).toEqual(["1"]);
		expect(round.done.map((entry) => entry.id)).toEqual(["2"]);
	});

	test("untouched is an executing card nobody has written for the window", () => {
		const round = buildRound(
			[doing("1", { updatedAt: NOW - UNTOUCHED_MS }), doing("2", { updatedAt: NOW - UNTOUCHED_MS + 1 })],
			NOW,
		);
		expect(round.untouched.map((entry) => entry.id)).toEqual(["1"]);
	});

	test("untouched reads the card's own clock, not a session's liveness", () => {
		// A freshly noted card is not untouched however long its owner has been gone: the
		// board cannot see a process, and says so by measuring the card.
		const round = buildRound([doing("1", { updatedAt: NOW, createdAt: 0 })], NOW);
		expect(round.untouched).toEqual([]);
	});

	test("a card can be both unplanned and untouched, because both are worth knowing", () => {
		// A card re-planned after it started: still in the board's plan lane, and its owner
		// has not written it since. Both groups say something a lead acts on.
		const round = buildRound([planning("1")], NOW);
		expect(round.unplanned.map((entry) => entry.id)).toEqual(["1"]);
		const executing = buildRound([doing("1", { updatedAt: NOW - UNTOUCHED_MS })], NOW);
		expect(executing.untouched.map((entry) => entry.id)).toEqual(["1"]);
	});

	test("a sign nobody heard is untold, in the lane whose gate it signs", () => {
		// The gate is open and its owner has not heard: a `plan` card reads the approval, an
		// `execute` card the spot-check, and a finished one owes nobody a message.
		const untoldApproval = planning("1", { ...COMPLETE, approved: { by: "lead", at: NOW - 10 } });
		const untoldReview = doing("2", { review: { by: "lead", at: NOW } });
		const toldReview = doing("3", { review: { by: "lead", at: NOW, told: { at: NOW } } });
		const round = buildRound([untoldApproval, untoldReview, toldReview], NOW);
		expect(round.untold.map((entry) => entry.id)).toEqual(["1", "2"]);
	});

	test("a handoff nobody heard is untold too, in any lane", () => {
		// The table has three told halves; this is the one state-first can lose silently.
		const waiting = card("5", {
			lane: "plan",
			owner: { id: "s-5", label: "billing-core", handoff: { at: NOW } },
		});
		const heard = card("6", {
			lane: "execute",
			owner: { id: "s-6", label: "billing-core", handoff: { at: NOW, told: { at: NOW } } },
		});
		const round = buildRound([waiting, heard], NOW);
		expect(round.untold.map((entry) => entry.id)).toEqual(["5"]);
	});

	test("an empty board has empty groups", () => {
		expect(buildRound([], NOW)).toEqual({
			owners: [],
			ready: [],
			unassigned: [],
			shelved: [],
			unplanned: [],
			unapproved: [],
			unreviewed: [],
			blocked: [],
			landable: [],
			untold: [],
			requested: [],
			untouched: [],
			done: [],
			archivable: [],
		});
	});

	test("the lane lists partition the board; owner groups overlap them on purpose", () => {
		const cards = [
			card("1"),
			doing("2"),
			card("3", { lane: "blocked", owner: { label: "billing-core" } }),
			card("4", { lane: "done", owner: { label: "billing-core" } }),
		];
		const round = buildRound(cards, NOW);
		const doingOf = round.owners.flatMap((group) => group.cards).filter((entry) => entry.lane === "execute");
		const planned = [...round.unplanned, ...round.unapproved];
		const lanes = [...round.unassigned, ...planned, ...doingOf, ...round.blocked, ...round.done];
		expect(lanes.map((entry) => entry.id).sort()).toEqual(cards.map((entry) => entry.id).sort());
		// An owner's panel shows the blocked card too, and the Blocked group is the
		// same card from the lead's angle: two panels, one card.
		expect(round.owners.flatMap((group) => group.cards).map((entry) => entry.id)).toEqual(["2", "3"]);
		expect(LANES).toHaveLength(5);
	});
});

describe("the gate a card owes", () => {
	/** An executing card that entered its lane at `since`, with a run presented and a sign made at `at`.
	 *
	 * The request rides the fixture so the `undefined` answers below are `speaks`'s: a card nobody
	 * presented owes nothing whatever its signs say (#1274).
	 */
	const reviewed = (since: number, at: number): Card =>
		doing("1", {
			planPath: "plans/1.md",
			contract: PRESENTED,
			review: { by: "billing-lead", at },
			// Written at the moment of the sign, so the case is about the lane and nothing else.
			updatedAt: at,
			log: [
				{ lane: "backlog", at: since - 2_000, by: "billing-lead" },
				{ lane: "execute", at: since, by: "billing-core" },
			],
		});

	test("answers for the two lanes a card is worked in, and for nothing else", () => {
		// The pool owes a plan nobody has started and a blocked card owes a decision: both are
		// their own groups in the rollup, and a route gate here would name them twice.
		expect(gateOf(card("1", { lane: "backlog" }))).toBeUndefined();
		expect(gateOf(card("1", { lane: "blocked" }))).toBeUndefined();
		expect(gateOf(card("1", { lane: "done" }))).toBeUndefined();
	});

	test("names the contract a plan card has not finished writing", () => {
		expect(gateOf(planned("1"))).toBe("contract");
		// One line short is the same gate: the contract is what the card owes, not a signature.
		const half = { goal: "g", acceptance: "a" } as Card["contract"];
		expect(gateOf(planned("1", half))).toBe("contract");
	});

	test("names the contract when a complete one has no plan to execute against", () => {
		// The artifact rule: a contract names the file the work is run against, and a card planned
		// before it existed has none — `execute` would refuse it, so it owes a contract.
		expect(gateOf(planning("1", { ...COMPLETE, approved: { by: "lead", at: NOW } }))).toBe("contract");
	});

	test("names the approval of a complete contract nobody has read", () => {
		expect(gateOf(planned("1", COMPLETE))).toBe("approval");
	});

	test("answers nothing for a plan card that is signed and ready", () => {
		expect(gateOf(planned("1", { ...COMPLETE, approved: { by: "lead", at: NOW } }))).toBeUndefined();
	});

	test("names the spot-check an execute card's presented run has not had", () => {
		expect(gateOf(doing("1", { planPath: "plans/1.md", contract: PRESENTED }))).toBe("review");
	});

	test("answers with a spot-check whatever its lane entry says", () => {
		// The lane entry is not the question any more: a sign is over a promise, so an older entry does
		// not stop it speaking.
		const stale = reviewed(NOW - 60_000, NOW - 61_000);
		expect(laneSince(stale)).toBe(NOW - 60_000);
		expect(gateOf(stale)).toBeUndefined();
	});

	test("answers nothing for an execute card whose spot-check is this execution's", () => {
		expect(gateOf(reviewed(NOW - 60_000, NOW - 59_000))).toBeUndefined();
	});

	test("keeps answering with a spot-check the card was written after, while the promise holds", () => {
		// A note or a card-shaped edit cannot change what the run covered, so nothing about a later write
		// stops the sign speaking.
		const written = { ...reviewed(NOW - 60_000, NOW - 59_000), updatedAt: NOW - 58_000 };
		expect(gateOf(written)).toBeUndefined();
	});
});
