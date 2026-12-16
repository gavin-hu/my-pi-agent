/**
 * The write gate as the model meets it: the `tool_call` handler over a real board.
 *
 * `write-gate.test.ts` owns the lane table itself; this suite owns the handler around it — the
 * cache of held cards and membership, the plan-mode stand-down, and the member turned away with
 * no card. Both live beside the gate they cover, split at the bar `suite-sizes` enforces.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { ENV_DISABLED_EXTENSIONS } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { PLAN_MODE_ENTRY_TYPE } from "@gavin-hu/pi-bytefly/lib/host/mode-state.ts";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { promiseEvidence } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { cardFile, guardedBoard } from "../../../../test/helpers/board.ts";
import { removeBusRecord, writeJoinedRecord } from "../../../../test/helpers/bus.ts";
import { withEnv } from "../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { actorOf } from "./card/session.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** The board's factory enabled, as the host loads it. */
const ENABLED = { [ENV_DISABLED_EXTENSIONS]: "" };

/** The shared factory fixture, with this suite's temp tracker, so its directories are cleaned up. */
const boardAt = (options: { seat?: boolean; claim?: boolean; bus?: boolean; branch?: unknown[] } = {}) =>
	guardedBoard({ track: temps.track, ...options });

function relane(next: Awaited<ReturnType<typeof boardAt>>): void {
	const file = cardFile(next.harness.agentDir, next.card.id);
	const record = JSON.parse(readFileSync(file, "utf8")) as Card;
	const contract = record.contract ?? { goal: "", acceptance: "", scopeOut: "" };
	const evidence = promiseEvidence({ contract, planPath: record.planPath });
	record.contract = { ...contract, approved: { by: "the person", at: 1, person: true, evidence } };
	writeFileSync(file, JSON.stringify(record));
}

describe("the handler the model meets", () => {
	test("refuses a write for a card still in plan, and allows it once the card is in execute", async () => {
		await withEnv(ENABLED, async () => {
			const next = await boardAt();
			const refused = await next.call("write", { path: "extensions/team/write-gate.ts" });
			expect(refused?.block).toBe(true);
			expect(refused?.reason).toContain(`#${next.card.id} is in plan`);

			relane(next);
			// The board call is what tells the gate the set moved: one scan per turn, cleared by a
			// call that writes cards — including this read, which costs one scan rather than a stale lane.
			expect(await next.call("card", { action: "list" })).toBeUndefined();
			expect(await next.call("write", { path: "extensions/team/write-gate.ts" })).toBeUndefined();
			expect((await next.call("write", { path: "lib/policy.ts" }))?.block).toBe(true);
		});
	});

	test("reads the lanes once, so a move it has not been told about is the next turn's answer", async () => {
		await withEnv(ENABLED, async () => {
			const next = await boardAt();
			expect((await next.call("write", { path: "a.ts" }))?.block).toBe(true);
			relane(next);
			// The same turn, after a move nobody reported: the cached lane still refuses. Cheap, and a
			// stale allow is the failure this cache must never make.
			expect((await next.call("write", { path: "extensions/team/write-gate.ts" }))?.block).toBe(true);
		});
	});

	test("lets a released card go, because the session holds nothing", async () => {
		await withEnv(ENABLED, async () => {
			const next = await boardAt();
			const store = await next.harness.runtime.store(next.harness.cwd);
			const me = actorOf(await next.harness.runtime.who(next.harness.ctx, next.harness.cwd));
			await store.mutate(next.card.id, { kind: "release" }, me, next.harness.now);
			expect(await next.call("write", { path: "a.ts" })).toBeUndefined();
		});
	});

	test("stands down while plan mode will say it first, so one call gets one sentence", async () => {
		await withEnv(ENABLED, async () => {
			const planning = await boardAt({
				branch: [{ type: "custom", customType: PLAN_MODE_ENTRY_TYPE, data: { enabled: true } }],
			});
			expect(await planning.call("write", { path: "extensions/team/write-gate.ts" })).toBeUndefined();
		});
	});

	test("refuses a member holding nothing the two verbs, and the door off the round", async () => {
		await withEnv(ENABLED, async () => {
			// The state a hide used to speak for (#1173): on the team, and owed a card. The tool is still
			// offered; this is the sentence that replaces the removal.
			const next = await boardAt({ claim: false });
			writeJoinedRecord(await next.harness.runtime.busDir(next.harness.cwd), {
				id: next.harness.ctx.sessionManager.getSessionId(),
				label: "member",
				lastSeen: next.harness.now,
			});
			const refused = await next.call("write", { path: "extensions/team/write-gate.ts" });
			expect(refused?.block).toBe(true);
			expect(refused?.reason).toContain("no card of yours is open");
			expect(refused?.reason).toContain("card take <id>");
			expect(refused?.reason).toContain("/team leave");
		});
	});

	test("re-reads membership after a mid-turn join, leashing the next write", async () => {
		await withEnv(ENABLED, async () => {
			const next = await boardAt({ claim: false, bus: true });
			// Off the team, the write caches a non-member and passes.
			expect(await next.call("write", { path: "extensions/team/write-gate.ts" })).toBeUndefined();
			// The join lands through a moving call, whose guard clears the membership cache.
			expect(await next.call("team", { action: "join" })).toBeUndefined();
			writeJoinedRecord(await next.harness.runtime.busDir(next.harness.cwd), {
				id: next.harness.ctx.sessionManager.getSessionId(),
				label: "member",
				lastSeen: next.harness.now,
			});
			const refused = await next.call("write", { path: "extensions/team/write-gate.ts" });
			expect(refused?.block).toBe(true);
			expect(refused?.reason).toContain("no card of yours is open");
		});
	});

	test("re-reads membership after a mid-turn leave, releasing the next write", async () => {
		await withEnv(ENABLED, async () => {
			const next = await boardAt({ claim: false, bus: true });
			const file = writeJoinedRecord(await next.harness.runtime.busDir(next.harness.cwd), {
				id: next.harness.ctx.sessionManager.getSessionId(),
				label: "member",
				lastSeen: next.harness.now,
			});
			// On the team, the write caches a member and is refused.
			expect((await next.call("write", { path: "extensions/team/write-gate.ts" }))?.block).toBe(true);
			// The leave lands through a moving call, whose guard clears the membership cache.
			expect(await next.call("team", { action: "leave" })).toBeUndefined();
			removeBusRecord(file);
			expect(await next.call("write", { path: "extensions/team/write-gate.ts" })).toBeUndefined();
		});
	});

	test("refuses a seated session nothing: the seat is a licence and holds no card", async () => {
		await withEnv(ENABLED, async () => {
			// A seat holds no card (`seatTakes`), which is the state this asserts: everything a member
			// would be refused runs here, because the coordinator has to run the build it lands.
			const seated = await boardAt({ seat: true, claim: false });
			expect(await seated.call("write", { path: "extensions/team/write-gate.ts" })).toBeUndefined();
			expect(await seated.call("bash", { command: "bun run check" })).toBeUndefined();
		});
	});
});
