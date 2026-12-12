/**
 * The transcript side of the board: the row grammar and the collapsed line.
 *
 * The page and the terminal read one tone table, so what is pinned here is that the terminal
 * asks it: a lane wears its own colour rather than one accent for all five, a card that owes
 * a plan wears the same warn the page gives the same fact, and a listing narrowed to this
 * session's own cards marks them.
 *
 * What a rollup draws is `result-rollup.test.ts`'s half of the same answer.
 */

import { describe, expect, test } from "bun:test";
import { coloringTheme } from "../../../../test/helpers/fakes.ts";
import {
	PEER,
	RESULT_WIDTH as WIDTH,
	SELF as ME,
	paintedRole as colour,
	resultCard as card,
} from "../../../../test/helpers/fixtures/board-cards.ts";
import { promiseEvidence } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { GATES, GATE_WORD, LANE_WORDS, REASON_TONE } from "./card/tone.ts";
import { collapsedLine, resultInput } from "./render.ts";
import { boardRowLineFor } from "./rows.ts";
import { TONE_ROLE } from "./tone.ts";

/** A complete contract a session has presented a run against: what makes a spot-check owed (#1274). */
const PRESENTED = {
	goal: "g",
	acceptance: "a",
	scopeOut: "s",
	verify: "bun run check",
	request: { by: "billing-core", at: 2_000 },
};

describe("the transcript row", () => {
	test("paints a lane in its own role, not in one accent for all five", () => {
		const planning = boardRowLineFor()(card({ lane: "plan" }), WIDTH, coloringTheme);
		const blocked = boardRowLineFor()(card({ lane: "blocked" }), WIDTH, coloringTheme);
		expect(planning).toContain(`${colour(TONE_ROLE[LANE_WORDS.plan.role])}plan`);
		expect(blocked).toContain(`${colour(TONE_ROLE[LANE_WORDS.blocked.role])}blocked`);
		// The two lanes are two colours: the defect this replaces painted both `accent`.
		expect(LANE_WORDS.plan.role).not.toBe(LANE_WORDS.blocked.role);
	});

	test("gives a card that still owes its contract the warn the page gives the same fact", () => {
		// A `plan` card with a plan file and no contract owes the contract, and the row says the word
		// the Team queue's pill uses for it rather than calling the card planned.
		const line = boardRowLineFor()(card({ lane: "plan", planPath: "plans/4.md" }), WIDTH, coloringTheme);
		expect(GATE_WORD.contract).toBe("no contract");
		expect(REASON_TONE.contract).toBe("warn");
		expect(line).toContain(`${colour(TONE_ROLE.warn)}no contract`);
	});

	test("names the spot-check a presented run has not had, and says nothing when it owes none", () => {
		const owed = boardRowLineFor()(
			card({
				lane: "execute",
				planPath: "plans/4.md",
				// The spot-check is owed from the presentation, not from the lane (#1274): a card with no run
				// presented has nothing to sign, and the row says nothing rather than inviting one.
				contract: PRESENTED,
				log: [{ lane: "execute", at: 2_000, by: "billing-core" }],
			}),
			WIDTH,
			coloringTheme,
		);
		expect(owed).toContain(`${colour(TONE_ROLE.warn)}needs review`);
		// A signed spot-check of this execution is a card that owes nothing, and a row with nothing
		// to owe says nothing: `planned` used to be printed whatever a card still had to wait for.
		const clear = boardRowLineFor()(
			card({
				lane: "execute",
				planPath: "plans/4.md",
				review: { by: "billing-lead", at: 3_000, evidence: promiseEvidence({ planPath: "plans/4.md" }) },
				log: [{ lane: "execute", at: 2_000, by: "billing-core" }],
			}),
			WIDTH,
			coloringTheme,
		);
		// The absence is the half a reader notices, so it is asserted for every word a gate can
		// wear and for the one this replaced: a clear card's row is its owner, its lane and its age.
		for (const gate of GATES) expect(clear).not.toContain(GATE_WORD[gate]);
		expect(clear).not.toContain("planned");
	});

	test("says nothing for a signed plan card either, which is the case `planned` was printed for", () => {
		// The sign covers the four lines and the path, so the evidence is the promise this card is.
		const lines = { goal: "g", acceptance: "a", scopeOut: "s", verify: "bun run check" };
		const signed = boardRowLineFor()(
			card({
				lane: "plan",
				planPath: "plans/4.md",
				contract: {
					...lines,
					approved: {
						by: "billing-lead",
						at: 2_000,
						evidence: promiseEvidence({ contract: lines, planPath: "plans/4.md" }),
					},
				},
			}),
			WIDTH,
			coloringTheme,
		);
		for (const gate of GATES) expect(signed).not.toContain(GATE_WORD[gate]);
		expect(signed).not.toContain("planned");
	});

	test("keeps the separator between two painted words painted too", () => {
		// A bare separator falls back to the terminal's default foreground between two
		// coloured words, which reads as a gap in the row.
		const line = boardRowLineFor()(card(), WIDTH, coloringTheme);
		expect(line).toContain(`${colour(TONE_ROLE.muted)} · `);
	});

	test("marks the holder's own rows only when the read was narrowed to them", () => {
		const mine = card({ owner: { label: ME.label, id: ME.id } });
		expect(boardRowLineFor(ME)(mine, WIDTH, coloringTheme)).toContain(`${colour("accent")}#4`);
		// Everyone else's row is a row: the accent means "this is yours", not "this is a card".
		expect(boardRowLineFor(PEER)(mine, WIDTH, coloringTheme)).toContain(`${colour("label")}#4`);
	});
});

describe("the collapsed line", () => {
	test("names the lane in its own colour, which is what the page draws", () => {
		const line = collapsedLine(coloringTheme, { action: "list", me: ME, card: card({ lane: "blocked" }) });
		expect(line).toContain(`${colour(TONE_ROLE.danger)}blocked`);
	});

	test("names the archive outcome, so a no-op is not a listing count", () => {
		// The defect: `archive card:"1"` twice drew `0 cards` over a sentence that said the card
		// was already aside, because the details carried nothing the line could read.
		const moved = collapsedLine(coloringTheme, {
			action: "sweep",
			me: ME,
			archive: { moved: ["4"], kept: [], held: [], failed: [] },
		});
		expect(moved).toContain(`${colour("label")}#4 archived`);
		expect(moved).toContain(ME.label);
		const already = collapsedLine(coloringTheme, {
			action: "sweep",
			me: ME,
			archive: { moved: [], kept: [], held: [], failed: [], already: "4" },
		});
		expect(already).toContain(`${colour("meta")}#4 already archived`);
		for (const line of [moved, already]) expect(line).not.toContain("0 cards");
	});

	test("names what a sweep kept and what it failed on", () => {
		const line = collapsedLine(coloringTheme, {
			action: "sweep",
			me: ME,
			archive: {
				moved: ["4"],
				kept: ["5"],
				held: [],
				failed: [{ card: "6", error: "#6 kept changing while it was written." }],
			},
		});
		// Three outcomes at once, each in its own tone: a move, the hold a live link is, and a refusal.
		expect(line).toContain("#4 archived");
		expect(line).toContain(`${colour("meta")}1 card kept: still waited on`);
		expect(line).toContain(`${colour("bad")}#6 not archived`);
		// The reason stays in the result's text: this line names what to read, not why.
		expect(line).not.toContain("kept changing");
	});

	test("draws an empty sweep as an answer rather than as a count", () => {
		const line = collapsedLine(coloringTheme, {
			action: "sweep",
			me: ME,
			archive: { moved: [], kept: [], held: [], failed: [] },
		});
		expect(line).toContain("no finished cards to archive");
	});

	test("draws who a sign told, after the card and the actor", () => {
		const line = collapsedLine(coloringTheme, {
			action: "present",
			sign: "approve",
			me: ME,
			card: card(),
			told: "told api-core",
		});
		expect(line).toContain(`${colour("meta")}told api-core`);
		// The person's command prints the clause after its card; the block keeps that order, so a
		// sign reads the same way whichever door made it.
		expect(line.indexOf("told api-core")).toBeGreaterThan(line.indexOf(ME.label));
	});

	test("draws a drop's clause too, which only the text used to carry", () => {
		// The defect: the `dropped` arm returned before the clause, so a release the bus refused was
		// in the result's text and nowhere in the block a reader sees without expanding.
		const held = "paths not released (the bus refused the write)";
		const line = collapsedLine(coloringTheme, { action: "drop", me: ME, dropped: "4", held });
		expect(line).toContain(held);
		expect(line.indexOf(held)).toBeGreaterThan(line.indexOf(ME.label));
		// The ordinary drop says nothing more than it did: a release that worked has no clause.
		expect(collapsedLine(coloringTheme, { action: "drop", me: ME, dropped: "4" })).not.toContain("not released");
	});

	test("draws a sign that reached nobody, which only the text used to carry", () => {
		const told = "api-core was not told (the session bus is not loaded)";
		const line = collapsedLine(coloringTheme, { action: "present", sign: "review", me: ME, card: card(), told });
		expect(line).toContain(told);
	});
});

describe("the rows a mine listing draws", () => {
	test("marks them only for the read that asked for them", () => {
		const mine = card({ owner: { label: ME.label, id: ME.id } });
		const marked = resultInput({ action: "list", me: ME, mine: true, cards: [mine] });
		const plain = resultInput({ action: "list", me: ME, cards: [mine] });
		const rowOf = (input: typeof marked): string => {
			if (input?.kind !== "list") throw new Error("a list of one card is a list");
			const drawn = input.rowLine(mine, WIDTH, coloringTheme);
			return typeof drawn === "string" ? drawn : drawn.join("\n");
		};
		expect(rowOf(marked)).toContain(`${colour("accent")}#4`);
		expect(rowOf(plain)).toContain(`${colour("label")}#4`);
	});
});
