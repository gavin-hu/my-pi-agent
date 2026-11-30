/**
 * The whole flow over the tool, two sessions: the five calls a card takes from the pool to `done`.
 *
 * Split from `tools.test.ts`, which is named at its height: what this holds is the route rather than
 * one action, so a reader who wants the shape of a card's life reads it here and the actions there.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defaultLabel } from "../../lib/session-address.ts";
import { signAsPerson } from "../../test/helpers/board.ts";
import { boardHarness } from "../../test/helpers/board.ts";
import { resultText } from "../../test/helpers/fixtures/board.ts";
import { tempDir } from "../../test/helpers/env.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import type { BoardDetails } from "./types.ts";
import { registerTools } from "./tools.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());
const NOW = 50_000;
const LEAD = defaultLabel(undefined, "s-lead");

/** One session's board on a shared repository, and the one call a case makes through the tool. */
function harness(cwd: string, agentDir: string, sessionId: string, lead: string) {
	const board = boardHarness({ cwd, agentDir, sessionId, lead, now: NOW });
	registerTools(board.fake.pi, board.runtime, { verify: async () => ({ exit: 0, output: "", killed: false }) });
	const tool = board.fake.pi.tools.get("board");
	if (!tool) throw new Error("the board tool was not registered");
	return {
		store: board,
		call: async (args: Record<string, unknown>) =>
			(await tool.execute("call-1", args, undefined, undefined, board.ctx)) as {
				content: Array<{ text: string }>;
				details: BoardDetails;
				isError?: boolean;
			},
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
		const board = harness(cwd, agentDir, "s-lead", LEAD);
		const peer = harness(cwd, agentDir, "s-peer", LEAD);
		await board.call({ action: "add", title: "One" });

		// The claim is the last call with no plan behind it, and it says so.
		const claimed = await peer.call({ action: "claim", card: "1" });
		expect(claimed.details.card?.lane).toBe("plan");
		expect(resultText(claimed)).toContain("next: design it in plan mode");

		// No contract yet: `execute` names the contract, not the plan.
		expect(resultText(await peer.call({ action: "move", card: "1", lane: "execute" }))).toContain(
			"its contract needs goal, acceptance, scopeOut, and verify",
		);

		const plan = await peer.plan("the-plan.md");
		const contracted = await peer.call({
			action: "contract",
			card: "1",
			path: plan,
			goal: "An order is stored once",
			acceptance: "A retry leaves one order",
			scopeOut: "No refunds",
			verify: "bun run check",
		});
		expect(contracted.details.card?.planPath).toBe("the-plan.md");
		expect(resultText(contracted)).toContain("approved: nobody yet");

		// The holder presents, the person signs: the tool is the ask, the store the signature.
		expect((await peer.call({ action: "approve", card: "1" })).details.card?.contract?.request?.by).toBe(
			defaultLabel(undefined, "s-peer"),
		);
		expect(resultText(await peer.call({ action: "move", card: "1", lane: "execute" }))).toContain(
			"is not approved yet",
		);
		await peer.sign("1");
		expect((await peer.call({ action: "list", card: "1" })).details.card?.contract?.approved?.by).toBe(LEAD);
		expect((await peer.call({ action: "move", card: "1", lane: "execute" })).details.card?.lane).toBe("execute");

		// Finished work needs somebody else's look, and the plan must have survived.
		expect(resultText(await peer.call({ action: "move", card: "1", lane: "done" }))).toContain(
			"has no spot-check recorded",
		);
		expect((await board.call({ action: "review", card: "1" })).details.card?.review).toBeUndefined();
		await peer.sign("1", "review");
		const done = await peer.call({ action: "move", card: "1", lane: "done" });
		expect(done.details.card?.lane).toBe("done");
	});
});
