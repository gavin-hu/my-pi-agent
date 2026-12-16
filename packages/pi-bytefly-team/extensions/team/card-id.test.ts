/**
 * A card id as a caller writes it: `4`, `#4`, and the file name's own `0004`.
 *
 * The id a record carries is unpadded — the *file name* is what pads to four digits — so a
 * padded spelling that reached a comparison unchanged missed the board's own listing while
 * the store's read, which pads the name back up, found the card: two reads by id, two
 * contradictory answers, and nothing written that could self-correct.
 *
 * `tools.test.ts` is named at its height in `test/gates/rules/suite-sizes.ts`, so the spelling is
 * proved here. What a card reads as is `result.test.ts`; the rule itself is `card.test.ts`.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { boardTool, seatedHarness } from "../../../../test/helpers/board.ts";
import { signBus, signSession } from "../../../../test/helpers/board-signs.ts";
import { writePlan } from "../../../../test/helpers/board-tools.ts";
import { writeJoinedRecord } from "../../../../test/helpers/bus.ts";
import { actorOf } from "./card/session.ts";
import { advance } from "../../../../test/helpers/board-flow.ts";
import { tempDir } from "../../../../test/helpers/env.ts";
import { fakeTheme } from "../../../../test/helpers/fakes.ts";
import { boardResultText } from "../../../../test/helpers/fixtures/board-cards.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 60_000;

/** The lane a seeded card reaches, through the gate, on this board. */
async function seedLane(board: ReturnType<typeof boardTool>["board"], id: string, lane: "done"): Promise<void> {
	const store = await board.runtime.store(board.ctx.cwd);
	const me = actorOf(await board.runtime.who(board.ctx, board.ctx.cwd));
	await advance(store, id, lane, { owner: me }, NOW);
}

describe("a zero-padded card id", () => {
	test("reads the card its digits name, from the board and from the archive", async () => {
		const { board, call, callCard } = boardTool({ now: NOW, track: temps.track });
		await call({ action: "add", title: "Open one" });
		await call({ action: "add", title: "Finished one" });
		await seedLane(board, "2", "done");
		const open = await callCard({ action: "show", id: "0001" });
		expect(open.details.card?.id).toBe("1");
		expect(boardResultText(open)).toContain("#1 backlog · Open one");
		await callCard({ action: "sweep", id: "2" });
		const aside = await callCard({ action: "show", id: "0002" });
		expect(aside.details.card?.id).toBe("2");
		expect(boardResultText(aside)).toContain("#2 done · Finished one");
		// A read of the archive says the card is there rather than denying it: the record is read-only.
		expect(boardResultText(aside)).toContain("archived: the record is read-only");
	});

	test("writes the card its digits name", async () => {
		const { call, callCard } = boardTool({ now: NOW, track: temps.track });
		await call({ action: "add", title: "One" });
		const noted = await callCard({ action: "note", id: "#0001", note: "padded" });
		expect(noted.details.card?.id).toBe("1");
		expect(noted.details.card?.notes.at(-1)?.text).toBe("padded");
	});

	test("draws the call line with the id every result prints", () => {
		// The subject formatted the argument's own spelling, so a supported `#0001` and `0004` read
		// `##0001` and `#0004` in the transcript where the result beside them said `#1` and `#4`.
		const { board } = boardTool({ now: NOW, track: temps.track });
		const tool = board.fake.pi.tools.get("card");
		if (!tool) throw new Error("the card tool was not registered");
		const line = (args: Record<string, unknown>): string =>
			tool.renderCall(args, fakeTheme, { lastComponent: undefined }).render(80).join("\n");
		expect(line({ action: "show", id: "#0001" })).toContain("show #1");
		expect(line({ action: "resume", id: "0004" })).toContain("resume #4");
		// A name that is no card draws no ref at all, rather than a ref for nothing.
		expect(line({ action: "show", id: "four" })).not.toContain("#four");
	});
});

describe("a #-prefixed card id", () => {
	test("drives park, resume, present, sign and close on the card it names", async () => {
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const teammates = ["s-lead", "s-peer"];
		const lead = boardTool({ now: NOW, track: temps.track, cwd, agentDir, sessionId: "s-lead", teammates });
		const peer = boardTool({ now: NOW, track: temps.track, cwd, agentDir, sessionId: "s-peer", teammates });
		await seatedHarness(lead.board);
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "#1" });
		expect((await peer.callCard({ action: "park", id: "#1", why: "waiting" })).details.card?.lane).toBe("blocked");
		expect((await peer.callCard({ action: "resume", id: "#1" })).details.card?.lane).toBe("plan");
		const contracted = await peer.callCard({
			action: "contract",
			id: "#1",
			path: await writePlan(peer.board),
			goal: "g",
			acceptance: "a",
			scopeOut: "s",
			verify: "bun run check",
		});
		expect(contracted.details.card?.contract?.goal).toBe("g");
		expect((await peer.callCard({ action: "present", id: "#1" })).details.card?.contract?.request?.by).toBeDefined();
		const approved = await lead.callCard({ action: "sign", id: "#1" });
		expect(approved.details.card?.contract?.approved).toBeDefined();
		expect(approved.details.card?.lane).toBe("execute");
		expect((await peer.callCard({ action: "present", id: "#1" })).details.error).toBeUndefined();
		expect((await lead.callCard({ action: "sign", id: "#1" })).details.card?.review).toBeDefined();
		expect((await peer.callCard({ action: "close", id: "#1" })).details.card?.lane).toBe("done");
	});

	test("releases the card from the holder it names", async () => {
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const teammates = ["s-lead", "s-peer"];
		const lead = boardTool({ now: NOW, track: temps.track, cwd, agentDir, sessionId: "s-lead", teammates });
		const peer = boardTool({ now: NOW, track: temps.track, cwd, agentDir, sessionId: "s-peer", teammates });
		await seatedHarness(lead.board);
		await lead.call({ action: "add", title: "One" });
		const holder = (await peer.callCard({ action: "take", id: "#1" })).details.card?.owner?.label;
		if (holder === undefined) throw new Error("the take recorded no holder");
		const released = await lead.callCard({ action: "release", id: "#1", from: holder });
		expect(released.details.card?.owner).toBeUndefined();
		expect(released.details.card?.lane).toBe("backlog");
	});

	test("offers the card to the team", async () => {
		const who = signSession({
			cwd: temps.track(tempDir("pi-repo-")),
			agentDir: temps.track(tempDir("pi-agent-")),
			sessionId: "s-lead",
			deps: { notify: signBus() },
		});
		await writeJoinedRecord(await who.board.runtime.busDir(who.board.ctx.cwd), {
			id: who.board.ctx.sessionManager.getSessionId(),
			label: "s-lead",
			lastSeen: who.board.now,
			details: { team: { name: "s-lead" } },
		});
		await who.call({ action: "add", title: "One" });
		const offered = await who.callCard({ action: "hand", id: "#1", to: "*" });
		expect(offered.isError).toBeFalsy();
		expect(offered.details.card?.offeredAt).toBe(who.board.now);
		expect(offered.details.card?.offeredTo).toBeUndefined();
	});
});
