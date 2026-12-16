/**
 * The seat after `/new`: the transcript id differs from the stable pane row id the bus kept, so both
 * the seat's turn line and the page's reader identity resolve through the served row rather than the
 * raw id Pi reports. A seated session that missed this saw itself as a peer, read mail 0 and got the
 * page's "Waiting" title instead of "Needs you".
 */

import { afterAll, describe, expect, test } from "bun:test";
import type { BoardStore } from "./card/door.ts";
import { boardConfig } from "./card/config.ts";
import { boardHarness } from "../../../../test/helpers/board.ts";
import { servedPage } from "../../../../test/helpers/board-page.ts";
import { busMessage, landMessage, writeBusRecord } from "../../../../test/helpers/bus.ts";
import { fakeCtx } from "../../../../test/helpers/context.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { testMountSource } from "../../../../test/helpers/serve.ts";
import { named } from "../../../../test/helpers/team-names.ts";
import { takeSeat } from "./card/seat-text.ts";
import { leadFacts } from "./lead-context.ts";
import { createBoardPage } from "./page.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_000_000;

/** The facts a read answered, or the sentence it failed on. */
async function readFacts(read: ReturnType<typeof leadFacts>) {
	const answer = await read;
	if ("error" in answer) throw new Error(`the read raised: ${answer.error}`);
	return answer.facts;
}

describe("the seat after /new", () => {
	test("leadFacts resolves the served row for the seat, its mail and its peers", async () => {
		const { ctx } = fakeCtx({ sessionId: "after-a-new", cwd: "/repo" });
		const read = leadFacts(
			{
				store: async () =>
					({
						dir: "/nonexistent-seat",
						scan: async () => ({ cards: [], skipped: [], bytes: 0 }),
						archivedCount: async () => 0,
						config: () => boardConfig({ authority: "lead" }),
					}) as unknown as BoardStore,
				roster: async () => [
					{ id: "before-a-new", label: "gavin", mode: "tui", lastSeen: NOW, mail: 2 },
					{ id: "s-peer", label: "tom", mode: "tui", lastSeen: NOW, mail: 0 },
				],
				who: async () => ({ id: "before-a-new", name: "gavin" }),
				now: () => NOW,
			},
			ctx,
		);
		const facts = await readFacts(read);
		// The row is filed under the old transcript's id; the new transcript still reads its own inbox
		// and stays out of its peer list.
		expect(facts.mail).toBe(2);
		expect(facts.peers).toEqual(["tom"]);
	});

	test("leadFacts and the page resolve a seated session through the served row id", async () => {
		const clock = { now: NOW };
		const pid = 4_242;
		const before = boardHarness({ track: temps.track, clock: () => clock.now, sessionId: "s-old", pid });
		const after = boardHarness({
			track: temps.track,
			cwd: before.cwd,
			agentDir: before.agentDir,
			clock: () => clock.now,
			sessionId: "s-new",
			pid,
		});
		const busDir = await before.runtime.busDir(before.cwd);
		writeBusRecord(busDir, {
			id: "s-old",
			label: "lead",
			lastSeen: NOW,
			watching: { armed: true, wake: true },
			pid,
			details: named("lead"),
		});
		writeBusRecord(busDir, { id: "s-peer", label: "tom", lastSeen: NOW, details: named("tom") });
		await landMessage(busDir, busMessage("m1", "s-old", NOW), NOW);
		const store = await before.runtime.store(before.cwd);
		await takeSeat({ dir: store.dir, lockDir: store.lockDir(), now: NOW, holder: { id: "s-old" } });

		const facts = await readFacts(leadFacts(after.runtime, after.ctx));
		expect(facts.standing).toMatchObject({ kind: "held", holder: "lead", mine: true });
		expect(facts.mail).toBe(1);
		expect(facts.peers).toEqual(["tom"]);

		const page = createBoardPage(after.runtime, {
			defer: after.defer,
			mount: testMountSource(),
			session: () => after.ctx.sessionManager.getSessionId(),
			open: () => {},
		});
		const status = servedPage(await page.start(after.ctx));
		try {
			const snapshot = (await (await fetch(status.url.replace("/?token=", "/api/board?token="))).json()) as {
				seat?: { holder?: string; self?: string };
			};
			// The page compares its reader against the lease's holder: both are the stable row id.
			expect(snapshot.seat).toMatchObject({ holder: "s-old", self: "s-old" });
		} finally {
			await page.stop();
		}
	});
});
