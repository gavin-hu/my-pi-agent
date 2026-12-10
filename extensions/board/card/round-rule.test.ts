/**
 * The round's rule, as the two places it is stated (#1621).
 *
 * The tools are registered in every session, so what a session may not use is refused at the call.
 * This suite holds what makes that safe: every verb of both surfaces answers the same sentence, the
 * sentence is the description's own, and the exceptions are the two facts it is keyed on — a build
 * with no bus (a solo board is not on any round) and a registration that carries no activation rule.
 * The hint a refusal carries is the point of registering a tool a session cannot use: an absent tool
 * never explains itself, and this one names the cause and the door.
 *
 * A roster that will not read allows the call (`call.ts` catches the read), which is the write gate's
 * own direction — an unreadable store is not evidence about a session. It is a branch rather than a
 * case because the harness's roster is the fixture's, and a fixture that throws proves the catch
 * rather than the rule.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { JOIN_LABEL, ROUND_CLOSED } from "../../../lib/base/round.ts";
import { JOIN_DOORS, notOnTeam } from "../../../lib/record/team/join.ts";
import {
	BOARD_VERB_NAMES,
	CARD_VERB_NAMES,
	joinBus,
	LEAD,
	LEAD_ID,
	tempTracker,
	toolsFactory,
} from "../../../test/helpers/board-tools.ts";
import { boardResultText } from "../../../test/helpers/fixtures/board-cards.ts";
import { doorContext } from "../board-context.ts";
import { BOARD_DESCRIPTION, CARD_DESCRIPTION } from "../tools.ts";

const temps = tempTracker();
afterAll(() => temps.flush());

/** A board with both tools registered; `call` drives `board`, `callCard` drives `card`. */
const harness = toolsFactory(temps.track);

describe("the round's rule", () => {
	test("the description, the turn line and the refusal are one sentence, so they cannot drift", () => {
		// One constant, three readers: the text a model plans against, the line a closed session reads
		// every turn, and the refusal below.
		expect(BOARD_DESCRIPTION.startsWith(ROUND_CLOSED)).toBe(true);
		expect(CARD_DESCRIPTION.startsWith(ROUND_CLOSED)).toBe(true);
		expect(ROUND_CLOSED.startsWith("Needs a joined round")).toBe(true);
		expect(ROUND_CLOSED).toContain(JOIN_LABEL);
		expect(doorContext()).toContain(ROUND_CLOSED);
	});

	test("refuses every verb of both tools on no team, and names the door", async () => {
		const { call, callCard } = harness({ bus: true });
		const opening = await call({ action: "read" });
		// `notOnTeam` verbatim — the cause first, then the two doors, from the constant — inside the failure's
		// own frame, which is the transcript's.
		expect(boardResultText(opening)).toContain(notOnTeam({ kind: "absent" }));
		expect(boardResultText(opening)).toContain(JOIN_DOORS);
		// Every verb, not the writes alone: `card` names an id and `board` never does, and both answer
		// before the id is looked for, so a closed surface is closed to a read too.
		const refused = [
			...BOARD_VERB_NAMES.map((action) => call({ action })),
			...CARD_VERB_NAMES.map((action) => callCard({ action, id: "1" })),
		];
		for (const result of await Promise.all(refused)) {
			expect(boardResultText(result)).toContain(notOnTeam({ kind: "absent" }));
		}
	});

	test("opens for a member, and leaves a solo board open too", async () => {
		const joined = harness({ bus: true });
		await joinBus({ runtime: joined.runtime, ctx: joined.ctx }, LEAD_ID, LEAD);
		expect((await joined.call({ action: "add", title: "One" })).isError).toBeFalsy();
		// And with no bus at all: there is no round to be off, so the surface is the solo work list it
		// has always been — the acceptance clause a boundary in the team's layer would have broken.
		const solo = harness();
		expect((await solo.call({ action: "add", title: "One" })).isError).toBeFalsy();
	});

	test("registers both tools with no activation rule to override", () => {
		const { fake } = harness();
		// The build ships them: a person who removed one from their own list keeps it removed, which is
		// the trap a `defaultActive` override sets.
		expect(fake.tools.get("board")?.defaultActive).toBeUndefined();
		expect(fake.tools.get("card")?.defaultActive).toBeUndefined();
	});
});
