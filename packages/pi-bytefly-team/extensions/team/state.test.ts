/**
 * `team state`: the seat's four sections with every id, unfitted — the read the round's tool hands it.
 *
 * Two questions. The render: the turn line is capped by design, so what it leaves out has to be
 * somewhere, and this is where. The action: a read that answers the same facts through the tool, and a
 * read that raised refusing with the error rather than answering emptiness or blaming a store every
 * other verb reads.
 *
 * The tool's half runs through the entry's own seam — `TeamDoors.state`, which the cards half hands the
 * mail half (#1607) — so this suite drives the way the wiring does, and a build with the cards off is
 * one case: the verb is published either way, and it owes the reader the reason it cannot read.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { recordEscalation } from "@gavin-hu/pi-bytefly/lib/record/board/escalation.ts";
import { boardHarness, stubDeferred } from "../../../../test/helpers/board.ts";
import { busToolSession } from "../../../../test/helpers/fixtures/session-bus-tool.ts";
import { scratchDir } from "../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { buildLeadContext, leadState, LEAD_CONTEXT_MARKER, MAX_OWED_IDS, type LeadFacts } from "./lead-context.ts";
import { readState, stateAnswer, stateStale } from "./state-read.ts";
import type { TeamDoors } from "./mail/tools.ts";
import type { BoardDetails } from "./card/answer.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 100_000;
const LEAD = "gavin";

/** The facts this build makes, as `leadFacts` answers them. */
const FACTS: LeadFacts = {
	authority: "lead",
	standing: { kind: "absent" },
	approve: [],
	review: [],
	land: [],
	untold: [],
	requested: [],
	pool: [],
	ready: [],
	blocked: [],
	mail: 0,
	peers: [],
	gates: { plan: 0, review: 0, land: 0 },
	escalations: [],
	dispatch: [],
};

/** A real board, the door the cards half builds over it, and the tool driven through that door. */
function harness() {
	const board = boardHarness({ now: NOW, track: temps.track, teammates: [LEAD] });
	const me = { id: "s-lead", label: LEAD };
	const doors: TeamDoors = {
		state: async (ctx) =>
			await readState({ runtime: board.runtime, ctx, me }, { load: stubDeferred().leadContext.get }),
		// This harness names nobody: the take is `name.test.ts`'s, and the tool's own join cases are
		// `mail/tools.test.ts`'s. A door that refused rather than half-answered keeps this suite about
		// the seat's read.
		name: async () => ({ kind: "refused", error: "this harness names no session" }),
		blockers: async () => undefined,
	};
	return { board, me, doors };
}

describe("the state a clipped line points at", () => {
	test("carries every id the line counted instead of naming", () => {
		const twelve = Array.from({ length: 12 }, (_, index) => `#${100 + index}`);
		const facts: LeadFacts = { ...FACTS, approve: twelve };
		const line = buildLeadContext(facts);
		const state = leadState(facts);
		// The line names the ids its cap allows and counts the ten behind them...
		expect(line).toContain(`approve ${twelve.slice(0, MAX_OWED_IDS).join(", ")} +${12 - MAX_OWED_IDS}`);
		// ...and the door names all twelve, so nothing on the line is obtainable only there.
		for (const id of twelve) expect(state).toContain(id);
		expect(state.split("\n")[0]).toStartWith(LEAD_CONTEXT_MARKER);
	});

	test("names the holder when the record says another session has the seat", () => {
		const state = leadState({ ...FACTS, standing: { kind: "held", holder: "tom", left: 14 * 60_000, mine: false } });
		expect(state).toContain("tom holds it, 14m left");
	});

	test("reports structural gates separately from agent escalations by reason and card", () => {
		const text = leadState({
			...FACTS,
			gates: { plan: 2, review: 1, land: 0 },
			escalations: [
				{ id: "10", trigger: "park", reason: "judgment", why: "a ruling", by: "core", at: 10, card: "4" },
				{ id: "11", trigger: "ask", reason: "risk", why: "risky", by: "tom", at: 11 },
			],
		});
		expect(text).toContain("structural gates: plan 2 · review 1 · land 0");
		expect(text).toContain("agent escalations: 2");
		expect(text).toContain("  judgment 1 — #4 1");
		expect(text).toContain("  risk 1 — ask 1");
	});
});

describe("the state action", () => {
	test("answers the four sections as a read, naming itself in the details", async () => {
		const { board, doors } = harness();
		const result = (await doors.state(board.ctx)) as { content: Array<{ text: string }>; details: BoardDetails };
		expect(result.details.action).toBe("state");
		expect(result.content[0]?.text).toStartWith(LEAD_CONTEXT_MARKER);
		expect(result.content[0]?.text).toContain("OWED:");
		// It reads: nothing moved, so no card rides the answer.
		expect(result.details.card).toBeUndefined();
	});

	test("refuses a read that raised with the error it got, never with an empty state", async () => {
		const { board, me } = harness();
		const broken = {
			...board.runtime,
			store: async (cwd: string) => ({
				...(await board.runtime.store(cwd)),
				scan: async () => {
					throw new Error("the round is not there");
				},
			}),
		};
		const result = await readState({ runtime: broken, ctx: board.ctx, me }, { load: stubDeferred().leadContext.get });
		expect(result.details.error).toBeDefined();
		expect(result.content[0]?.text).toContain("the round is not there");
	});
});

describe("the shape the seat's read answers", () => {
	test("takes the facts a build makes as the facts", () => {
		expect(stateAnswer({ facts: FACTS })).toEqual({ facts: FACTS });
	});

	test("keeps a read that raised as the error it got", () => {
		const raised = "reading the cards in /tmp/round: the round is not there";
		expect(stateAnswer({ error: raised })).toEqual({ error: raised });
	});

	test("calls every other answer stale rather than reading a field of nothing", () => {
		const shapes: unknown[] = [
			undefined,
			null,
			[],
			{},
			{ facts: undefined },
			{ facts: { ...FACTS, mail: undefined } },
			{ facts: { ...FACTS, standing: undefined } },
			{ facts: { ...FACTS, peers: undefined } },
			{ facts: { ...FACTS, gates: undefined } },
			{ facts: { ...FACTS, escalations: undefined } },
			{ facts: { ...FACTS, dispatch: undefined } },
			{ error: 7 },
		];
		for (const shape of shapes) expect(stateAnswer(shape)).toEqual({ stale: true });
	});

	test("refuses a stale answer with the restart, and never with the raised read's sentence", async () => {
		const { board, me } = harness();
		const result = await readState(
			{ runtime: board.runtime, ctx: board.ctx, me },
			{ load: stubDeferred().leadContext.get, answer: async () => ({ facts: undefined }) },
		);
		expect(result.details.error).toBe(stateStale());
		const text = result.content[0]?.text ?? "";
		expect(text).toContain(stateStale());
		expect(text).toContain("Restart the session");
		// The read answered; nothing raised, so the other door's word would send a reader to the store.
		expect(text).not.toContain("raised");
	});

	test("appends the ledger's escalations to the state door", async () => {
		const { board, doors } = harness();
		const store = await board.runtime.store(board.ctx.cwd);
		await recordEscalation(store.dir, {
			id: "33-test",
			trigger: "decision",
			reason: "authority",
			why: "the lead refused",
			by: LEAD,
			at: NOW,
			card: "9",
		});
		const result = (await doors.state(board.ctx)) as { content: Array<{ text: string }> };
		const text = result.content[0]?.text ?? "";
		expect(text).toContain("structural gates: plan 0 · review 0 · land 0");
		expect(text).toContain("agent escalations: 1");
		expect(text).toContain("  authority 1 — #9 1");
	});

	test("prints the four sections from an answer the seam hands it", async () => {
		const { board, me } = harness();
		const result = await readState(
			{ runtime: board.runtime, ctx: board.ctx, me },
			{ load: stubDeferred().leadContext.get, answer: async () => ({ facts: FACTS }) },
		);
		expect(result.details.error).toBeUndefined();
		expect(result.content[0]?.text).toStartWith(LEAD_CONTEXT_MARKER);
	});

	test("the tool says which switch to turn on when the cards are the half that is off", async () => {
		// The verb is published whenever the round's tool is, and a build with the cards closed still
		// offers it: an unanswered call would read as a broken tool rather than as a switch.
		const session = busToolSession(scratchDir(temps, "pi-round-state-"), "/repo/team", "s1", "frontend");
		const result = await session.tool.execute("call", { action: "state" }, undefined, undefined, session.ctx);
		expect(result.isError).toBe(true);
		expect(result.content[0]?.text).toContain("the cards are off in this build");
	});
});
