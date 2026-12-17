/**
 * The whole flow over the tool, two sessions: the five calls a card takes from the pool to `done`.
 *
 * Split from `tools.test.ts`, which is named at its height: what this holds is the route rather than
 * one action, so a reader who wants the shape of a card's life reads it here and the actions there.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { shortId } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import { boardHarness, seatedHarness, signAsPerson } from "../../../../test/helpers/board.ts";
import { tempDir } from "../../../../test/helpers/env.ts";
import { boardResultText } from "../../../../test/helpers/fixtures/board-cards.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { registerTools } from "./tools.ts";
import type { BoardDetails } from "./card/answer.ts";
import { stubDeferred } from "../../../../test/helpers/board.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());
const NOW = 50_000;
const SIGNED = "the person";

/**
 * One session's board on a shared repository, and the one call a case makes through the tool.
 *
 * `seated` takes the lease and joins the team, because the office is a record and a role over a
 * member (#1133): a session that says it is the lead with neither is stood down at its first door.
 */
async function harness(cwd: string, agentDir: string, sessionId: string, seated = false) {
	const board = boardHarness({ cwd, agentDir, sessionId, now: NOW });
	if (seated) await seatedHarness(board);
	registerTools(board.fake.pi, board.runtime, {
		defer: stubDeferred(),
		verify: async () => ({ exit: 0, output: "", killed: false }),
	});
	const tool = board.fake.pi.tools.get("card");
	const cardTool = board.fake.pi.tools.get("card");
	if (!tool) throw new Error("the card tool was not registered");
	if (!cardTool) throw new Error("the card tool was not registered");
	/** One call, against whichever tool's verbs the case names. */
	const caller = (definition: NonNullable<typeof tool>) => async (args: Record<string, unknown>) =>
		(await definition.execute("call-1", args, undefined, undefined, board.ctx)) as {
			content: Array<{ text: string }>;
			details: BoardDetails;
			isError?: boolean;
		};
	return {
		store: board,
		/** `board`'s five verbs, and `card`'s fifteen. */
		call: caller(tool),
		callCard: caller(cardTool),
		sign: async (id: string, kind: "approve" | "review" = "approve") => {
			const store = await board.runtime.store(board.ctx.cwd);
			return signAsPerson(store, id, kind, NOW);
		},
		/** A plan file in this repository's store, which `contract` now requires. */
		plan: async (name: string): Promise<string> => {
			const dir = await board.runtime.planDir(board.ctx.cwd);
			mkdirSync(dir, { recursive: true });
			const path = join(dir, name);
			writeFileSync(path, "# One\n");
			return path;
		},
	};
}

describe("the whole flow, two sessions", () => {
	test("walks claim, contract, approval, execute, review, done, and refuses the gate it skips", async () => {
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const board = await harness(cwd, agentDir, "s-lead", true);
		const peer = await harness(cwd, agentDir, "s-peer");
		await board.call({ action: "add", title: "One" });

		// The claim is the last call with no plan behind it, and it says so.
		const claimed = await peer.callCard({ action: "take", id: "1" });
		expect(claimed.details.card?.lane).toBe("plan");
		expect(boardResultText(claimed)).toContain("next: design it in plan mode");

		// No contract yet: `execute` names the contract, not the plan.
		expect(boardResultText(await peer.callCard({ action: "resume", id: "1" }))).toContain(
			"its contract needs goal, acceptance, scopeOut, and verify",
		);

		const plan = await peer.plan("the-plan.md");
		const contracted = await peer.callCard({
			action: "contract",
			id: "1",
			path: plan,
			goal: "An order is stored once",
			acceptance: "A retry leaves one order",
			scopeOut: "No refunds",
			verify: "bun run check",
		});
		expect(contracted.details.card?.planPath).toBe("the-plan.md");
		expect(boardResultText(contracted)).toContain("approved: nobody yet");

		// The holder presents, the person signs: the tool is the ask, the store the signature.
		expect((await peer.callCard({ action: "present", id: "1" })).details.card?.contract?.request?.by).toBe(
			shortId("s-peer"),
		);
		expect(boardResultText(await peer.callCard({ action: "resume", id: "1" }))).toContain("is not approved yet");
		await peer.sign("1");
		expect((await peer.callCard({ action: "show", id: "1" })).details.card?.contract?.approved?.by).toBe(SIGNED);
		expect((await peer.callCard({ action: "close", id: "1" })).details.card?.lane).toBe("execute");

		// Finished work needs somebody else's look, and the plan must have survived.
		expect(boardResultText(await peer.callCard({ action: "close", id: "1" }))).toContain("has no spot-check recorded");
		expect((await board.callCard({ action: "present", id: "1" })).details.card?.review).toBeUndefined();
		await peer.sign("1", "review");
		const done = await peer.callCard({ action: "close", id: "1" });
		expect(done.details.card?.lane).toBe("done");
	});

	test("refuses `close` in `plan`, naming `resume`", async () => {
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const board = await harness(cwd, agentDir, "s-peer");
		await board.call({ action: "add", title: "One" });
		await board.callCard({ action: "take", id: "1" });
		expect(boardResultText(await board.callCard({ action: "close", id: "1" }))).toContain(
			"#1 is in plan; record it with `contract` and `present`; an approval opens `execute`.",
		);
	});

	test("refuses `resume` in `execute`, naming `close`", async () => {
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const board = await harness(cwd, agentDir, "s-peer");
		await board.call({ action: "add", title: "One" });
		await board.callCard({ action: "take", id: "1" });
		const plan = await board.plan("the-plan.md");
		await board.callCard({
			action: "contract",
			id: "1",
			path: plan,
			goal: "An order is stored once",
			acceptance: "A retry leaves one order",
			scopeOut: "No refunds",
			verify: "bun run check",
		});
		await board.callCard({ action: "present", id: "1" });
		await board.sign("1");
		expect(boardResultText(await board.callCard({ action: "resume", id: "1" }))).toContain(
			"#1 is in execute; `close` ends it.",
		);
	});
});
