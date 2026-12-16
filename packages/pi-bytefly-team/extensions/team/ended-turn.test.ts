/**
 * The sweep is a turn start's, not a first turn's: a long-lived seat and a member's later turns sweep
 * a peer that died after the line was paid.
 *
 * `ended.test.ts` proves the sweep's own eligibility rules; these two cases drive the extension's
 * `before_agent_start` over a real bus record and pin the ordering bug it had: the seated branch
 * returned before the sweep even ran, and the member's once-per-session line gate returned before it
 * on every turn after the first.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { ENV_DISABLED_EXTENSIONS } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { shortId } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import { boardHarness, seatedHarness } from "../../../../test/helpers/board.ts";
import { pageWithNoRecording } from "../../../../test/helpers/board-command.ts";
import { writeBusRecord, writeJoinedRecord } from "../../../../test/helpers/bus.ts";
import { tempDir, withEnv } from "../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { registerRound as boardExtension } from "./round.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 100_000;
const ENABLED = { [ENV_DISABLED_EXTENSIONS]: "" };
/** A pid past every platform's limit, so the record names a process that is not running. */
const DEAD_PID = 999_999_999;

const LEAD_ID = "s-lead";
const PEER_ID = "s-peer";
const PEER = shortId(PEER_ID);

/**
 * A joined member whose turn starts are driven through the factory's own handler, on one extension so
 * `read` carries from the first turn to the next.
 */
async function memberBoard() {
	const cwd = temps.track(tempDir("pi-repo-"));
	const agentDir = temps.track(tempDir("pi-agent-"));
	const harness = boardHarness({ cwd, agentDir, now: NOW, sessionId: LEAD_ID });
	// The tool a loaded bus is: `busLoaded` reads registered names, and membership is a bus fact.
	harness.fake.pi.registerTool({ name: "team" });
	writeJoinedRecord(await harness.runtime.busDir(cwd), {
		id: harness.ctx.sessionManager.getSessionId(),
		label: "team-lead",
		lastSeen: NOW,
	});
	boardExtension(harness.fake.pi, { session: harness.runtime, page: pageWithNoRecording() });
	return harness;
}

/** The extension's turn-start handler, returning the one line it composed or `undefined`. */
function turnStarter(harness: ReturnType<typeof boardHarness>) {
	const [starter] = harness.fake.handlers.get("before_agent_start") ?? [];
	if (starter === undefined) throw new Error("the board registered no turn-start handler");
	return async (): Promise<string | undefined> => {
		const result = (await starter({}, harness.ctx)) as { message?: { content?: string } } | undefined;
		return result?.message?.content;
	};
}

/** One card in `plan`, held by the peer whose bus record the case controls. */
async function peerCard(harness: ReturnType<typeof boardHarness>): Promise<void> {
	const store = await harness.runtime.store(harness.cwd);
	const peer = { id: PEER_ID, label: PEER };
	await store.create({ title: "One", paths: [] }, peer, NOW);
	await store.mutate("1", { kind: "claim" }, peer, NOW);
}

describe("the turn start's always-run sweep", () => {
	test("sweeps a peer that dies after the first turn while the member line stays gated", async () => {
		await withEnv(ENABLED, async () => {
			const harness = await memberBoard();
			await peerCard(harness);
			const store = await harness.runtime.store(harness.cwd);
			const busDir = await harness.runtime.busDir(harness.cwd);
			// Alive on the first turn: fresh heartbeat, no dead process named.
			writeBusRecord(busDir, { id: PEER_ID, label: PEER, lastSeen: NOW });
			const turn = turnStarter(harness);
			// The first turn reads the board and pays no line: nothing held, nothing swept.
			expect(await turn()).toBeUndefined();
			expect((await store.read("1"))?.owner).toEqual({ id: PEER_ID, label: PEER });
			// The peer dies after the first turn. The next turn must sweep the card even though the
			// member line is gated by `read` and the turn returns no new message.
			writeBusRecord(busDir, { id: PEER_ID, label: PEER, pid: DEAD_PID, lastSeen: NOW });
			expect(await turn()).toBeUndefined();
			const card = await store.read("1");
			expect(card?.lane).toBe("backlog");
			expect(card?.owner).toBeUndefined();
		});
	});

	test("sweeps a dead peer's card on a seated session's turn", async () => {
		await withEnv(ENABLED, async () => {
			const harness = await memberBoard();
			// The seat's branch used to return before the sweep, so a long-lived seat never ran it.
			await seatedHarness(harness);
			await peerCard(harness);
			const store = await harness.runtime.store(harness.cwd);
			writeBusRecord(await harness.runtime.busDir(harness.cwd), {
				id: PEER_ID,
				label: PEER,
				pid: DEAD_PID,
				lastSeen: NOW,
			});
			const content = await turnStarter(harness)();
			expect(content).toContain("[LEAD MODE]");
			const card = await store.read("1");
			expect(card?.lane).toBe("backlog");
			expect(card?.owner).toBeUndefined();
		});
	});
});
