/**
 * `board state`: the seat's four sections with every id, unfitted — the door its turn line names.
 *
 * Two questions. The render: the line is capped by design, so what it leaves out has to be
 * somewhere, and this is where. The action: a read that answers the same facts through the tool,
 * and refuses rather than answering emptiness when the board it would print could not be read.
 *
 * A suite of its own because the line's own suite (`lead-context.test.ts`) is about the four
 * clauses and their caps, and `tools.test.ts` is named at its height: a new action's cases belong
 * with the action.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { boardHarness } from "../../test/helpers/board.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import { buildLeadContext, leadState, LEAD_CONTEXT_MARKER, MAX_OWED_IDS } from "./context.ts";
import { registerTools } from "./tools.ts";
import type { BoardDetails } from "./types.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 100_000;
const LEAD = "gavin";

/** A registered board tool over a real board, with its context. */
function harness(options: { lead?: string; unreadable?: boolean } = {}) {
	const board = boardHarness({ lead: options.lead ?? LEAD, now: NOW, track: temps.track });
	const runtime = options.unreadable
		? {
				...board.runtime,
				// The store opens (the dispatch needs the board's config) and the scan is what fails: that is
				// the "board could not be read" the line is dropped for.
				store: async (cwd: string) => ({
					...(await board.runtime.store(cwd)),
					scan: async () => {
						throw new Error("the board is not there");
					},
				}),
			}
		: board.runtime;
	registerTools(board.fake.pi, runtime, {});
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

	test("refuses when the board it would print cannot be read", async () => {
		// An empty state would read as a board with nothing on it, which is a different fact.
		const { call } = harness({ unreadable: true });
		const result = await call({ action: "state" });
		expect(result.isError).toBe(true);
		expect(result.content[0]?.text).toContain("could not be read");
	});

	test("takes no fields, and is offered the card it does not read", async () => {
		const { call } = harness();
		// `state` claims no field in `ACTION_FIELDS`, so a call carrying one is refused by name.
		const stray = await call({ action: "state", title: "nope" });
		expect(stray.isError).toBe(true);
		expect(stray.content[0]?.text).toContain("title");
	});
});
