/**
 * The board's one question about plan mode, and the handler that asks it.
 *
 * The case this closes is a session whose work is still in the pool: `heldCards` never returns a
 * pool card — `card.ts` keeps it ownerless — so the refusal cannot come from the lane table. This
 * is the step before it, and its sentence is the deliverable a lead spot-checks. The two
 * stand-downs live here too: plan mode's own block is the stricter answer while planning, and a
 * board that does not speak for a session must not gate it at all.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { PLAN_MODE_ENTRY_TYPE } from "@gavin-hu/pi-bytefly/lib/host/mode-state.ts";
import { guardedBoard } from "../../../../test/helpers/board.ts";
import { actorOf } from "./card/session.ts";
import { tempDir } from "../../../../test/helpers/env.ts";
import { boardCard } from "../../../../test/helpers/fixtures/board-cards.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { planEntryRefusal } from "./enter-gate.ts";
import { MOVING_TOOLS } from "./round.ts";
import { gateRefusal } from "./write-gate.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

describe("the refusal", () => {
	test("names the take when nothing is held, and the team's own way out", () => {
		const refused = planEntryRefusal([], "team");
		expect(refused).toContain("plan mode needs a card you hold");
		expect(refused).toContain("`card take <id>`");
		expect(refused).toContain("`board read` shows the pool");
		expect(refused).toContain("`/team leave`");
	});

	test("a held card is the whole allowance, whatever lane it is in", () => {
		for (const lane of ["plan", "execute", "blocked"] as const) {
			expect(planEntryRefusal([boardCard("953", { lane })], "team")).toBeUndefined();
		}
	});

	test("a solo board names no door it does not have", () => {
		const refused = planEntryRefusal([], "solo");
		expect(refused).toContain("`board add`");
		expect(refused).not.toContain("/team leave");
	});
});

describe("the handler", () => {
	test("refuses the model's plan entry while its card is still in the pool", async () => {
		const next = await guardedBoard({ track: temps.track, claim: false });
		const refused = await next.call("plan", { action: "enter" });
		expect(refused?.block).toBe(true);
		expect(refused?.reason).toContain("plan mode needs a card you hold");
		expect(refused?.reason).toContain("`card take <id>`");
	});

	test("allows it for the card this session holds", async () => {
		const next = await guardedBoard({ track: temps.track });
		expect(await next.call("plan", { action: "enter" })).toBeUndefined();
	});

	test("is not the answer while plan mode is already on, so one call gets one sentence", async () => {
		const planning = await guardedBoard({
			track: temps.track,
			claim: false,
			branch: [{ type: "custom", customType: PLAN_MODE_ENTRY_TYPE, data: { enabled: true } }],
		});
		expect(await planning.call("plan", { action: "enter" })).toBeUndefined();
	});

	test("refuses `write` before the mode with the same sentence, because it enters too", async () => {
		// Two doors, one question: `write` outside the mode answers the consent question and the
		// skeleton, so a gate attached to the verb `enter` would let the second door past a held card.
		const next = await guardedBoard({ track: temps.track, claim: false });
		const refused = await next.call("plan", { action: "write", title: "T", body: "body" });
		expect(refused?.block).toBe(true);
		expect(refused?.reason).toContain("plan mode needs a card you hold");
	});

	test("allows `write` before the mode for the card this session holds", async () => {
		const next = await guardedBoard({ track: temps.track });
		expect(await next.call("plan", { action: "write", title: "T", body: "body" })).toBeUndefined();
	});

	test("says nothing on a bus that holds no record of this session", async () => {
		// The board's tool is withheld from an off-team session, so the board is not its gate: the
		// no-brick rule `write-gate.ts` states, applied to the step before it.
		const off = await guardedBoard({ track: temps.track, claim: false, bus: true });
		expect(await off.call("plan", { action: "enter" })).toBeUndefined();
	});

	test("allows plan entry after a claim made in the same turn", async () => {
		// One turn, one cache window: `guardedBoard` never fires `before_agent_start`, so the read the
		// guard makes for the claim and the entry after it share one memo — which is the bug's shape.
		const next = await guardedBoard({ track: temps.track, claim: false });
		const store = await next.harness.runtime.store(next.harness.cwd);
		const me = actorOf(await next.harness.runtime.who(next.harness.ctx, next.harness.cwd));
		// The guard runs before the tool does, so the case is the tool: the claim lands between them.
		expect(await next.call("card", { action: "take", id: next.card.id })).toBeUndefined();
		await store.mutate(next.card.id, { kind: "claim" }, me, next.harness.now);
		expect(await next.call("plan", { action: "enter" })).toBeUndefined();
	});

	test("skips the read only for tools the lane table does not judge", () => {
		// The early return's whole risk: a name in both lists would be skipped rather than gated, and
		// nothing would be read at all — so the disjointness is a case, not a comment.
		const held = [boardCard("962", { lane: "plan" })];
		const root = temps.track(tempDir("pi-enter-gate-"));
		for (const tool of MOVING_TOOLS) {
			for (const input of [{}, { action: "claim" }, { command: "git status" }]) {
				expect(
					gateRefusal(held, { tool, input }, { root, pinSubagent: () => undefined, leashed: false }),
				).toBeUndefined();
			}
		}
	});
});
