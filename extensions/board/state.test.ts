/**
 * `board state`: the seat's four sections with every id, unfitted — the door its turn line names.
 *
 * Two questions. The render: the line is capped by design, so what it leaves out has to be
 * somewhere, and this is where. The action: a read that answers the same facts through the tool,
 * and a read that raised refusing with the step and the error rather than answering emptiness or
 * blaming a store every other verb reads.
 *
 * A suite of its own because the line's own suite (`lead-context.test.ts`) is about the four
 * clauses and their caps, and `tools.test.ts` is named at its height: a new action's cases belong
 * with the action.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { boardHarness } from "../../test/helpers/board.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import { buildLeadContext, leadState, LEAD_CONTEXT_MARKER, MAX_OWED_IDS } from "./lead-context.ts";
import { readState, stateAnswer, stateStale } from "./state-read.ts";
import { registerTools } from "./tools.ts";
import type { BoardDetails } from "./domain/answer.ts";
import { stubDeferred } from "../../test/helpers/board.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 100_000;
const LEAD = "gavin";

/** The read a harness may break: one at a time, so a case asserts the step its refusal names. */
type Broken = "scan" | "roster";

/** A registered board tool over a real board, with its context. */
function harness(options: { breaks?: Broken } = {}) {
	const board = boardHarness({ now: NOW, track: temps.track, teammates: [LEAD] });
	const breaks = options.breaks;
	const runtime =
		breaks === undefined
			? board.runtime
			: {
					...board.runtime,
					// The store opens (the dispatch needs the board's config) and one read after it fails, which is
					// the failure a refusal has to name rather than describe as a board nobody could read.
					...(breaks === "scan"
						? {
								store: async (cwd: string) => ({
									...(await board.runtime.store(cwd)),
									scan: async () => {
										throw new Error("the board is not there");
									},
								}),
							}
						: {
								roster: async () => {
									throw new Error("the bus refused");
								},
							}),
				};
	registerTools(board.fake.pi, runtime, { defer: stubDeferred() });
	const tool = board.fake.pi.tools.get("board");
	if (!tool) throw new Error("the board tool was not registered");
	return {
		board,
		runtime,
		async call(args: Record<string, unknown>) {
			return (await tool.execute("call-1", args, undefined, undefined, board.ctx)) as {
				content: Array<{ text: string }>;
				details: BoardDetails;
				isError?: boolean;
			};
		},
	};
}

describe("the state a clipped line points at", () => {
	test("carries every id the line counted instead of naming", () => {
		const twelve = Array.from({ length: 12 }, (_, index) => `#${100 + index}`);
		const facts = {
			authority: "lead" as const,
			standing: { kind: "absent" as const },
			approve: twelve,
			requested: [],
			review: [],
			untold: [],
			pool: [],
			ready: [],
			blocked: [],
			mail: 0,
			peers: [],
		};
		const line = buildLeadContext(facts);
		const state = leadState(facts);
		// The line names the ids its cap allows and counts the ten behind them...
		expect(line).toContain(`approve ${twelve.slice(0, MAX_OWED_IDS).join(", ")} +${12 - MAX_OWED_IDS}`);
		// ...and the door names all twelve, so nothing on the line is obtainable only there.
		for (const id of twelve) expect(state).toContain(id);
		expect(state.split("\n")[0]).toStartWith(LEAD_CONTEXT_MARKER);
	});

	test("names the holder when the record says another session has the seat", () => {
		// The door answers a session that does not hold the seat rather than pretending it does.
		const state = leadState({
			authority: "lead",
			standing: { kind: "held", holder: "tom", left: 14 * 60_000, mine: false },
			approve: [],
			requested: [],
			review: [],
			untold: [],
			pool: [],
			ready: [],
			blocked: [],
			mail: 0,
			peers: [],
		});
		expect(state).toContain("tom holds it, 14m left");
	});

	test("gives each parked card its whole decision, and every peer its mail", () => {
		const state = leadState({
			authority: "lead",
			standing: { kind: "absent" },
			approve: [],
			requested: [],
			review: [],
			untold: [],
			pool: ["#7", "#8"],
			ready: ["#8"],
			blocked: [{ ref: "#853", why: "gavin owes the seat's refusal a ruling" }],
			mail: 2,
			peers: ["tom 3 unread", "sam"],
		});
		// The line clips a decision to 60 characters; this one is whole.
		expect(state).toContain("  #853 — gavin owes the seat's refusal a ruling");
		// The ready half of the pool is named by id here, where the line only counts it.
		expect(state).toContain("pool #7, #8");
		expect(state).toContain("ready #8");
		expect(state).toContain("peers tom 3 unread · sam");
		expect(state).toContain("pool #7, #8");
		expect(state).toContain("nobody holds it");
	});
});

describe("the state action", () => {
	test("answers the four sections as a read, naming itself in the details", async () => {
		const { call } = harness();
		const result = await call({ action: "state" });
		expect(result.isError).toBeUndefined();
		expect(result.details.action).toBe("state");
		expect(result.content[0]?.text).toStartWith(LEAD_CONTEXT_MARKER);
		expect(result.content[0]?.text).toContain("OWED:");
		// It reads: a card is offered and nothing moved.
		expect(result.details.card).toBeUndefined();
	});

	test("names the step that raised and the error it got", async () => {
		// An empty state would read as a board with nothing on it, which is a different fact; and a
		// refusal that said only "the board could not be read" sent the reader to blame the data.
		const { call } = harness({ breaks: "scan" });
		const result = await call({ action: "state" });
		expect(result.isError).toBe(true);
		const text = result.content[0]?.text ?? "";
		expect(text).toContain("reading the cards in");
		expect(text).toContain("the board is not there");
		expect(text).not.toContain("ask again when the store answers");
	});

	test("leaves the listing printing when the read that raised is the bus", async () => {
		// The state door's failure is one read: the listing beside it is the door that says whether the
		// cards are the trouble, so it has to keep answering on the same session.
		const { call } = harness({ breaks: "roster" });
		await call({ action: "add", title: "One" });
		const state = await call({ action: "state" });
		expect(state.isError).toBe(true);
		expect(state.content[0]?.text).toContain("reading the bus roster: the bus refused");
		const list = await call({ action: "read" });
		expect(list.isError).toBeUndefined();
		expect(list.content[0]?.text).toContain("One");
	});

	test("takes no fields, and is offered the card it does not read", async () => {
		const { call } = harness();
		// `state` claims no field in `ACTION_FIELDS`, so a call carrying one is refused by name.
		const stray = await call({ action: "state", title: "nope" });
		expect(stray.isError).toBe(true);
		expect(stray.content[0]?.text).toContain("title");
	});
});

describe("the shape the seat's read answers", () => {
	/** The facts this build makes, as `leadFacts` answers them. */
	const facts = {
		authority: "lead" as const,
		standing: { kind: "absent" as const },
		approve: [],
		review: [],
		untold: [],
		requested: [],
		pool: [],
		ready: [],
		blocked: [],
		mail: 0,
		peers: [],
	};

	test("takes the facts a build makes as the facts", () => {
		expect(stateAnswer({ facts })).toEqual({ facts });
	});

	test("keeps a read that raised as the error it got", () => {
		const raised = "reading the cards in /tmp/board: the board is not there";
		expect(stateAnswer({ error: raised })).toEqual({ error: raised });
	});

	test("calls every other answer stale rather than reading a field of nothing", () => {
		const shapes: unknown[] = [
			undefined,
			null,
			[],
			{},
			{ facts: undefined },
			{ facts: { ...facts, mail: undefined } },
			{ facts: { ...facts, standing: undefined } },
			{ facts: { ...facts, peers: undefined } },
			{ error: 7 },
		];
		for (const shape of shapes) expect(stateAnswer(shape)).toEqual({ stale: true });
	});

	// The door, not only the narrowing: this is the case that throws a `TypeError` naming no file
	// before the seam exists, which is the report a seat process made twice at `713b4543`.
	test("refuses a stale answer with the restart, and never with the raised read's sentence", async () => {
		const { board } = harness();
		const result = await readState(
			{ runtime: board.runtime, ctx: board.ctx, me: { id: "s-lead", label: LEAD } },
			{ load: () => stubDeferred().leadContext.get(), answer: async () => ({ facts: undefined }) },
		);
		expect(result.details.error).toBe(stateStale());
		const text = result.content[0]?.text ?? "";
		expect(text).toContain(stateStale());
		expect(text).toContain("Restart the session");
		// The read answered; nothing raised, so the other door's word would send a reader to the board.
		expect(text).not.toContain("raised");
	});

	test("prints the four sections from an answer the seam hands it", async () => {
		const { board } = harness();
		const result = await readState(
			{ runtime: board.runtime, ctx: board.ctx, me: { id: "s-lead", label: LEAD } },
			{ load: () => stubDeferred().leadContext.get(), answer: async () => ({ facts }) },
		);
		expect(result.details.error).toBeUndefined();
		expect(result.content[0]?.text).toStartWith(LEAD_CONTEXT_MARKER);
	});
});
