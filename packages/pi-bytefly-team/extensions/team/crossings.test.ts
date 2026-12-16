/**
 * The bus path claims each lane-changing door owes.
 *
 * The write path derives a crossing from the locked write's `previous` and `card`/`dropped`, so no
 * verb opts in with a `cross` report and no command door skips it. These cases are the five doors
 * that used to forget: a direct take into `execute`, a sign's approval, a resume out of `blocked`, a
 * re-plan out of `execute`, and the person's `/board hold`.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { claimsBus } from "../../../../test/helpers/claims.ts";
import { LINES, writePlan } from "../../../../test/helpers/board-tools.ts";
import { boardTool, seatedHarness, signAsPerson } from "../../../../test/helpers/board.ts";
import { bench, claimedWithContract, flushFixture } from "../../../../test/helpers/board-signs.ts";
import { executableWith, signingBoard } from "../../../../test/helpers/board-command.ts";
import { tempDir } from "../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { boardResultText } from "../../../../test/helpers/fixtures/board-cards.ts";

const temps = makeTempTracker();
afterAll(() => {
	temps.flush();
	flushFixture();
});

const NOW = 100_000;

/** One board tool call for this suite, on a shared directory with an optional claims seam. */
function session(claims: ReturnType<typeof claimsBus>, cwd?: string, agentDir?: string, sessionId = "s-holder") {
	return boardTool({ cwd, agentDir, now: NOW, sessionId, claims });
}

/** Take card 1, contract and present it, and have the person approve it into `execute`. */
async function enterExecute(who: ReturnType<typeof boardTool>): Promise<string> {
	await who.call({ action: "add", title: "One", paths: ["src/api"] });
	await who.callCard({ action: "take", id: "1" });
	const plan = await writePlan(who.board, "one.md");
	await who.callCard({ action: "contract", id: "1", path: plan, ...LINES });
	await who.callCard({ action: "present", id: "1" });
	const signed = await signAsPerson(await who.board.runtime.store(who.board.ctx.cwd), "1", "approve", NOW);
	if (!signed.ok) throw new Error(signed.error);
	return plan;
}

describe("the tool's write path crosses every lane change", () => {
	test("a take straight into execute claims the card's paths", async () => {
		const claims = claimsBus();
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const holder = session(claims, cwd, agentDir, "s-holder");
		const taker = session(claims, cwd, agentDir, "s-taker");
		await enterExecute(holder);
		const released = await holder.callCard({ action: "release", id: "1" });
		expect(released.details.card?.lane).toBe("backlog");
		claims.sent.length = 0;
		const taken = await taker.callCard({ action: "take", id: "1" });
		expect(taken.details.error).toBeUndefined();
		expect(taken.details.card?.lane).toBe("execute");
		expect(boardResultText(taken)).toContain("next: `card present`");
		expect(taken.details.held).toBe("claimed 1 path");
		expect(claims.sent).toEqual([{ call: "claim", paths: ["src/api"] }]);
	});

	test("a seat's approval into execute claims the card's paths", async () => {
		const claims = claimsBus();
		const who = bench({}, { claims });
		await claimedWithContract(who);
		await who.peer.callCard({ action: "edit", id: "1", paths: ["src/api"] });
		await seatedHarness(who.lead.board);
		await who.peer.callCard({ action: "present", id: "1" });
		claims.sent.length = 0;
		const signed = await who.lead.callCard({ action: "sign", id: "1" });
		expect(signed.details.error).toBeUndefined();
		expect(signed.details.card?.lane).toBe("execute");
		expect(signed.details.held).toBe("claimed 1 path");
		expect(claims.sent).toEqual([{ call: "claim", paths: ["src/api"] }]);
	});

	test("a resume out of blocked re-enters execute and claims the paths", async () => {
		const claims = claimsBus();
		const who = session(claims);
		await enterExecute(who);
		const parked = await who.callCard({ action: "park", id: "1", why: "waiting" });
		expect(parked.details.card?.lane).toBe("blocked");
		claims.sent.length = 0;
		const resumed = await who.callCard({ action: "resume", id: "1" });
		expect(resumed.details.error).toBeUndefined();
		expect(resumed.details.card?.lane).toBe("execute");
		expect(resumed.details.held).toBe("claimed 1 path");
		expect(claims.sent).toEqual([{ call: "claim", paths: ["src/api"] }]);
	});

	test("a contract re-plan out of execute releases the paths", async () => {
		const claims = claimsBus();
		const who = session(claims);
		const plan = await enterExecute(who);
		claims.sent.length = 0;
		const replanned = await who.callCard({ action: "contract", id: "1", path: plan, goal: "a new promise" });
		expect(replanned.details.error).toBeUndefined();
		expect(replanned.details.card?.lane).toBe("plan");
		expect(replanned.details.held).toBeUndefined();
		expect(claims.sent).toEqual([{ call: "release", paths: ["src/api"] }]);
	});
});

describe("the command doors cross too", () => {
	test("/board hold releases the paths of an executing card, and lift re-claims them", async () => {
		const claims = claimsBus();
		const board = await signingBoard({ claims, paths: ["src/api"] });
		await executableWith(board);
		claims.sent.length = 0;
		expect(await board.say("hold 1 --why waiting on legal")).toBe(
			"board: #1 is held — a person parked it, and only a person lifts that.",
		);
		expect(claims.sent).toEqual([{ call: "release", paths: ["src/api"] }]);
		claims.sent.length = 0;
		expect(await board.say("lift 1")).toBe("board: #1 is lifted — back in execute.");
		expect(claims.sent).toEqual([{ call: "claim", paths: ["src/api"] }]);
		board.temps.flush();
	});
});
