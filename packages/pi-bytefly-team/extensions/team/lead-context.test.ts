/**
 * The seat's per-turn line: what it owes, what is parked on a person, who is listening, and the hatch.
 *
 * The cases are the budget and the clauses: the hatch is on every turn, a board with nothing to sign
 * says so instead of an empty list, the pool cannot spend the room the signatures need, a block is
 * named with the decision it waits on, and a busy round clips a clause rather than cutting the line.
 */

import { describe, expect, test } from "bun:test";
import type { BoardSession } from "./card/session.ts";
import type { BoardStore } from "./card/door.ts";
import { boardConfig } from "./card/config.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { fakeCtx } from "../../../../test/helpers/context.ts";
import { numberedCard } from "../../../../test/helpers/fixtures/board-cards.ts";
import { promiseEvidence } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import {
	buildLeadContext,
	countedList,
	leadFacts,
	LEAD_CONTEXT_MARKER,
	type LeadRead,
	MAX_LEAD_CHARS,
	MAX_LEAD_LINES,
	type LeadFacts,
} from "./lead-context.ts";

const EMPTY: LeadFacts = {
	// The lease is read on every turn, so an empty fact set still says what the record said.
	authority: "lead",
	standing: { kind: "absent" },
	approve: [],
	requested: [],
	review: [],
	land: [],
	untold: [],
	pool: [],
	ready: [],
	blocked: [],
	mail: 0,
	peers: [],
	gates: { plan: 0, review: 0, land: 0 },
	escalations: [],
	dispatch: [],
};

describe("countedList", () => {
	const more = (rest: number): string => ` +${rest} more`;
	const twelve = Array.from({ length: 12 }, (_, index) => `#${100 + index}`);

	test("shows the ids that fit and counts the rest", () => {
		// The room decides, and the tail is reserved before the ids are: three fit here, and the count
		// says how many did not rather than an ellipsis hiding them.
		expect(countedList(twelve, { room: 28, tail: more })).toBe("#100, #101, #102 +9 more");
	});

	test("a group of one prints its id and no count", () => {
		// A count of zero is noise, which is the rule the blocked tail already followed.
		expect(countedList(["#7"], { room: 20, tail: more })).toBe("#7");
	});

	test("the cap wins where the room would allow more", () => {
		// The pool's three ids are the seat's next move rather than as much as fits.
		expect(countedList(twelve, { room: 200, most: 3, tail: more })).toBe("#100, #101, #102 +9 more");
	});

	test("a room too small for one id still prints the count", () => {
		// A group that does not fit prints `+N`, never nothing: the count is the one fact the line could
		// not otherwise carry, and the caller's label is what this string follows.
		expect(countedList(twelve, { room: 2, tail: more })).toBe("+12 more");
	});
});

describe("the standing line", () => {
	/** One line of the seat's block, from the facts the turn read. */
	const first = (standing: LeadFacts["standing"], authority: "person" | "lead" = "lead"): string =>
		buildLeadContext({ ...EMPTY, authority, standing }).split("\n")[0] ?? "";
	const held = { kind: "held", holder: "gavin", left: 14 * 60_000, mine: true } as const;

	test("held seat: names the holder, term, pen hand and charter for both authorities", () => {
		const lead = first(held, "lead");
		expect(lead).toStartWith(LEAD_CONTEXT_MARKER);
		expect(lead).toContain("lead: gavin · 14m left");
		expect(lead).toContain("pen: the lead");
		expect(lead).toContain("code is a card");
		expect(first(held, "person")).toContain("pen: a person");
		expect(first({ ...held, holder: "tom", mine: false })).toContain("lead: tom holds it, 14m left");
		expect(first({ ...held, left: -2 * 60_000 })).toContain("lapsed 2m ago");
	});

	test("absent seat: the person board keeps the pen; the lead board names the vacant seat's", () => {
		const person = first({ kind: "absent" }, "person");
		expect(person).toContain("lead: none — nobody holds it");
		expect(person).toContain("pen: a person (`/board sign <id>`, `/board land <id>`)");
		expect(person).toContain("`/lead take` holds the seat");
		expect(person).not.toContain("Nobody can sign");
		const lead = first({ kind: "absent" }, "lead");
		expect(lead).toContain("lead: none — nobody holds it");
		expect(lead).toContain("pen: the seat's, vacant — nobody can sign, land or stop; `/lead take` takes it");
	});

	test("unreadable record: reports the read and branches the same pen words", () => {
		const person = first({ kind: "unreadable" }, "person");
		expect(person).toContain("lead: none — the record cannot be read, so nobody holds it");
		expect(person).toContain("pen: a person");
		const lead = first({ kind: "unreadable" }, "lead");
		expect(lead).toContain("lead: none — the record cannot be read, so nobody holds it");
		expect(lead).toContain("pen: the seat's, vacant");
	});
});

describe("buildLeadContext", () => {
	const many = Array.from({ length: 40 }, (_, index) => `#${100 + index}`);
	/** A full board: every group past its cap, a long decision each, and peers with mail. */
	const full: LeadFacts = {
		authority: "lead",
		standing: { kind: "held", holder: "gavin", left: 14 * 60_000, mine: true },
		approve: many,
		requested: many,
		review: many,
		land: many,
		untold: many,
		pool: many,
		ready: many,
		blocked: many.map((ref) => ({ ref, why: "x".repeat(200) })),
		mail: 12,
		peers: many.map((_, index) => `peer-${index}${index % 2 === 0 ? " (quiet) 3 unread" : ""}`),
		gates: { plan: 2, review: 1, land: 0 },
		escalations: [],
		dispatch: [],
	};

	test("is four lines in one order, empty or full", () => {
		// The order is the contract: who you are, what you owe, what a person owes, where the rest is.
		for (const facts of [EMPTY, full]) {
			const lines = buildLeadContext(facts).split("\n");
			expect(lines).toHaveLength(4);
			expect(lines[0]).toStartWith(LEAD_CONTEXT_MARKER);
			expect(lines[1]).toStartWith("OWED:");
			expect(lines[2]).toStartWith("DECIDE:");
			expect(lines[3]).toStartWith("MORE:");
		}
	});

	test("says an empty board rather than printing empty lists", () => {
		const text = buildLeadContext(EMPTY);
		expect(text).toContain("OWED: nothing to sign.");
		expect(text).toContain("DECIDE: nothing is parked on the pen.");
		// The counts line still says how empty, and still names both doors.
		expect(text).toContain("MORE: peers none · pool 0");
		expect(text).toContain("`team state`");
		// An empty inbox says nothing at all.
		expect(text).not.toContain("unread");
	});

	test("counts the presentations a keystroke can answer, and names none it cannot", () => {
		// The clause the seat acts on (#1332): the round counts only a request whose lane can write the
		// signature, so a released card's leftover ask never reaches this line.
		expect(buildLeadContext({ ...EMPTY, requested: ["#853"] })).toContain("OWED: 1 presented.");
	});

	test("names the seat's own mail and the three groups only it can sign", () => {
		const text = buildLeadContext({ ...EMPTY, mail: 2, approve: ["#12"], review: ["#9"], untold: ["#3"] });
		// Cheapest first: the mail, then a keystroke, a read, a run and a re-sign.
		expect(text).toContain("OWED: 2 unread · approve #12 · review #9 · untold #3.");
	});

	test("leads with the debt the seat can end, in place of the count of what nobody read", () => {
		const text = buildLeadContext({ ...EMPTY, mail: 2, overdue: { count: 1, age: "2h" }, approve: ["#12"] });
		// One clause, never two: an unanswered ask outranks the volume it arrived in.
		expect(text).toContain("OWED: 1 overdue (2h) · approve #12.");
		expect(text).not.toContain("unread");
	});

	test("names an ask whose asker left beside the debt, never as the debt", () => {
		// One clause, two facts: what a live peer could still answer, and what nobody can. The second is
		// stated rather than dropped, so a pen is not left wondering which of its asks it imagined (#1395).
		expect(buildLeadContext({ ...EMPTY, overdue: { count: 1, age: "2h", gone: 3 } })).toContain(
			"OWED: 1 overdue (2h), 3 peer gone.",
		);
		// Nothing left to pay: the clause is the memo, and the line does not read `0 overdue`.
		expect(buildLeadContext({ ...EMPTY, overdue: { count: 0, age: "8h", gone: 19 } })).toContain("OWED: 19 peer gone.");
	});

	test("names the one landing a seat owes by its id, and a queue as a count", () => {
		// The clause whose shape follows its count (#1749): one signed card is a move the seat makes with
		// a word, so the id is the point; three are a number, because the ids the seat needs most are the
		// signatures beside them, and `team state` lists every landing whole.
		const one = buildLeadContext({ ...EMPTY, land: ["#1747"] });
		expect(one.split("\n")[1]).toBe("OWED: land #1747.");
		const many = buildLeadContext({ ...EMPTY, land: ["#1747", "#1748", "#1749"] });
		expect(many.split("\n")[1]).toBe("OWED: land 3.");
		// After the spot-check that created it, before the notice a re-sign would send.
		expect(buildLeadContext({ ...EMPTY, review: ["#9"], land: ["#7"], untold: ["#3"] }).split("\n")[1]).toBe(
			"OWED: review #9 · land #7 · untold #3.",
		);
	});

	test("keeps four lines when a stored reason carries a break", () => {
		// A block's reason is a paragraph somebody typed, and `fitLine` cuts by length and space only: a
		// newline in one would draw a fifth line where the block is a four-line contract, and tsc is green
		// either way (#1749).
		const text = buildLeadContext({ ...EMPTY, blocked: [{ ref: "#7", why: "gavin owes\na ruling" }] });
		expect(text.split("\n")).toHaveLength(MAX_LEAD_LINES);
		expect(text).toContain("gavin owes a ruling");
	});

	test("counts the approvals it could not name, on the line that carries the rest", () => {
		const twelve = Array.from({ length: 12 }, (_, index) => `#${100 + index}`);
		const text = buildLeadContext({ ...EMPTY, approve: twelve });
		const owed = text.split("\n")[1] ?? "";
		// Two ids fit the group's cap, and the count is what a reader acts on for the rest.
		expect(owed).toContain("approve #100, #101 +10");
		expect(owed).not.toContain("#102");
		expect(text.split("\n")[3]).toContain("approve +10");
	});

	test("names each parked card with its decision, then counts the rest on both lines", () => {
		const one = buildLeadContext({ ...EMPTY, blocked: [{ ref: "#853", why: "gavin owes a ruling" }] });
		expect(one).toContain("DECIDE: #853 — gavin owes a ruling.");
		// A count of zero is noise: it appears only when it counts.
		expect(one).not.toContain("+0 more");

		const three = buildLeadContext({
			...EMPTY,
			blocked: ["#1", "#2", "#3"].map((ref) => ({ ref, why: "a person decides" })),
		});
		const decide = three.split("\n")[2] ?? "";
		expect(decide).toContain("#1 — a person decides · #2 — a person decides +1 more.");
		expect(decide).not.toContain("#3");
		expect(three.split("\n")[3]).toContain("decide +1");
	});

	test("names the ready half of the pool, and leaves the pool's count alone when nothing is ready", () => {
		// The two are one fact read twice: how much is out there, and how much of it may be started.
		const some = buildLeadContext({ ...EMPTY, pool: ["#1", "#2", "#3", "#4"], ready: ["#3", "#4"] });
		expect(some.split("\n")[3]).toContain("pool 4 (2 ready)");
		// A board with nothing signed prints what it printed before the count existed.
		expect(buildLeadContext({ ...EMPTY, pool: ["#1", "#2"] }).split("\n")[3]).toContain("pool 2 ·");
	});

	test("keeps the fullest board inside the ceiling, with the doors on the last line", () => {
		const text = buildLeadContext(full);
		expect(text.length).toBeLessThanOrEqual(MAX_LEAD_CHARS);
		expect(text.split("\n")).toHaveLength(MAX_LEAD_LINES);
		// A long decision is clipped inside the cap, and nothing on the line is silently lost: the
		// counts line repeats every group the three above left out.
		expect(text).toContain("…");
		for (const counted of ["approve +38", "review +38", "untold +38", "decide +38", "peers 40", "pool 40"]) {
			expect(text).toContain(counted);
		}
		// A landing debt rides `OWED:` whatever its size — an id for one, a count for a queue — so
		// nothing about it is left for the counts line to carry (#1749).
		expect(text.split("\n")[1]).toContain("land 40");
		expect(text).not.toContain("land +");
		// The ready half rides inside the pool's count, which is what the ceiling was measured with.
		expect(text).toContain("pool 40 (40 ready)");
		const last = text.split("\n")[3] ?? "";
		expect(last).toContain("`team state`");
		expect(last).toContain("/lead");
	});
});

describe("leadFacts", () => {
	const NOW = 1_000_000;

	/** The facts a read answered, or the sentence it failed on — the one branch every case here takes. */
	function factsOf(read: LeadRead): LeadFacts {
		if ("error" in read) throw new Error(`the read raised: ${read.error}`);
		return read.facts;
	}

	/** A session whose board is `cards` and whose bus is `roster`: the reads this one makes. */
	function sessionOf(
		cards: ReturnType<typeof numberedCard>[],
		roster: RosterSession[] | undefined,
		dir = "/nonexistent-seat",
		who: () => Promise<{ id: string; name?: string }> = async () => ({ id: "s-seat" }),
	) {
		return {
			// `scan` is the only store method `leadFacts` calls, and `dir` is the one path it reads for the
			// lease: a directory with no `seat.json` is the ordinary "nobody holds it".
			store: async () =>
				({
					dir,
					scan: async () => ({ cards, skipped: [], bytes: 0 }),
					archivedCount: async () => 0,
					// The round names the hand a parked card waits for, so the read asks who answers the pen.
					config: () => boardConfig({ authority: "lead" }),
				}) as unknown as BoardStore,
			roster: async () => roster,
			who,
			now: () => NOW,
		} satisfies Pick<BoardSession, "store" | "roster" | "who" | "now">;
	}

	const block = { why: "gavin owes it a ruling", by: "gavin", at: 1 };

	test("reads the round's blocked and untold groups, and the seat's own inbox", async () => {
		const { ctx } = fakeCtx({ sessionId: "s-seat", cwd: "/repo" });
		const facts = factsOf(
			await leadFacts(
				sessionOf(
					[
						numberedCard("853", { lane: "blocked", waiting: block }),
						// A signed card nobody was told about: `told` absent is the bus never taking the message.
						numberedCard("852", {
							lane: "execute",
							planPath: "plan.md",
							review: { by: "gavin", at: NOW, evidence: promiseEvidence({ planPath: "plan.md" }) },
						}),
						// And the same signature with the run a landing asks for: the seat's own move (#1749).
						numberedCard("851", {
							lane: "execute",
							planPath: "plan.md",
							review: {
								by: "gavin",
								at: NOW,
								// Told, so this card is the landing debt alone and `untold` stays one card's.
								told: { at: NOW },
								verified: {
									cmd: "true",
									exit: 0,
									at: NOW,
									root: "/tree",
									branch: "worktree-one",
									sha: "1".repeat(40),
									subject: "merge(team): the debt on the line (#851)",
								},
								evidence: promiseEvidence({ planPath: "plan.md" }),
							},
						}),
					],
					[
						{ id: "s-seat", label: "gavin", mode: "tui", lastSeen: NOW, mail: 2 },
						{ id: "s-peer", label: "tom", mode: "tui", lastSeen: NOW, mail: 0 },
					],
				),
				ctx,
			),
		);
		// The fact carries the sentence the card face prints, holder and kind included: that is what tells
		// the seat whether the pen can lift the park at all.
		expect(facts.blocked).toEqual([{ ref: "#853", why: `held by gavin (a session): ${block.why}` }]);
		expect(facts.untold).toEqual(["#852"]);
		// The landing debt the round groups, read off the same predicate the card's row asks.
		expect(facts.land).toEqual(["#851"]);
		expect(facts.mail).toBe(2);
		// The seat's own row is not a peer: it is the seat.
		expect(facts.peers).toEqual(["tom"]);
	});

	test("words a row's overdue asks as a fact, so the line never has to read a clock", async () => {
		const { ctx } = fakeCtx({ sessionId: "s-seat", cwd: "/repo" });
		const facts = factsOf(
			await leadFacts(
				sessionOf(
					[],
					[
						{
							id: "s-seat",
							label: "gavin",
							mode: "tui",
							lastSeen: NOW,
							mail: 3,
							overdue: { count: 1, age: "2h" },
						},
					],
				),
				ctx,
			),
		);
		// The age is worded where the roster is read: the clause prints what it was handed.
		expect(facts.overdue).toEqual({ count: 1, age: "2h" });
		expect(buildLeadContext(facts)).toContain("OWED: 1 overdue (2h)");
	});

	test("a board and a bus it cannot read are no line rather than a failed turn", async () => {
		const { ctx } = fakeCtx({ sessionId: "s-seat", cwd: "/repo" });
		const blind = {
			store: async () => {
				throw new Error("no store");
			},
			roster: async () => [],
			who: async () => ({ id: "s-seat" }),
			now: () => NOW,
		} satisfies Pick<BoardSession, "store" | "roster" | "who" | "now">;
		// The line is dropped (the caller does that), and the reason travels: the step names the store the
		// read was opening, so a refusal can print what raised instead of blaming the cards (#1079).
		expect(await leadFacts(blind, ctx)).toEqual({ error: "opening the store at /repo: no store" });
	});

	test("no bus is no mail, not a silent zero about an inbox nobody could read", async () => {
		const { ctx } = fakeCtx({ sessionId: "s-seat", cwd: "/repo" });
		const facts = factsOf(await leadFacts(sessionOf([], undefined), ctx));
		expect(facts.mail).toBe(0);
		expect(facts.peers).toEqual([]);
	});
});
