/**
 * The card's kind through the tool: `add` and `edit` write the two facts, leave either
 * alone when they do not name it, and clear the marker with `false`.
 *
 * A suite of its own because `tools.test.ts` is at its size bar and this is one capability
 * rather than another action; the harness is the tool's own, driven the way Pi drives it.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { boardHarness } from "../../../../test/helpers/board.ts";
import { boardResultText } from "../../../../test/helpers/fixtures/board-cards.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { registerTools } from "./tools.ts";
import type { BoardDetails } from "./card/answer.ts";
import { stubDeferred } from "../../../../test/helpers/board.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 100_000;

/** The two tools, over one temporary board. */
function harness() {
	const board = boardHarness({ now: NOW, track: temps.track });
	registerTools(board.fake.pi, board.runtime, { defer: stubDeferred() });
	const tool = board.fake.pi.tools.get("card");
	const cardTool = board.fake.pi.tools.get("card");
	if (!tool) throw new Error("the card tool was not registered");
	if (!cardTool) throw new Error("the card tool was not registered");
	const callAs = (definition: NonNullable<typeof tool>) => async (args: Record<string, unknown>) =>
		(await definition.execute("call-1", args, undefined, undefined, board.ctx)) as {
			content: Array<{ text: string }>;
			details: BoardDetails;
			isError?: boolean;
		};
	return { call: callAs(tool), callCard: callAs(cardTool) };
}

describe("the card's kind through the tool", () => {
	test("add writes a kind and a breaking marker, and neither when it names neither", async () => {
		const { call } = harness();
		const added = await call({ action: "add", title: "Billing webhook", type: "feature", breaking: true });
		expect(added.details.card).toMatchObject({ type: "feature", breaking: true });
		const plain = await call({ action: "add", title: "Plain" });
		expect(plain.details.card).not.toHaveProperty("type");
		expect(plain.details.card).not.toHaveProperty("breaking");
	});

	test("refuses a kind it does not know and a marker that is not a boolean", async () => {
		const { call } = harness();
		expect(boardResultText(await call({ action: "add", title: "T", type: "perf" }))).toContain(
			"type must be one of feature, bug, refactor, docs, test, chore.",
		);
		expect(boardResultText(await call({ action: "add", title: "T", breaking: "yes" }))).toContain(
			"breaking must be true or false.",
		);
		const refused = await call({ action: "add", title: "T", type: "perf" });
		expect(refused.isError).toBe(true);
		expect(refused.details.error).toContain("type must be one of");
	});

	test("edit records a kind, leaves it alone when another field is named, and clears the marker", async () => {
		const { call, callCard } = harness();
		await call({ action: "add", title: "Billing webhook" });
		const typed = await callCard({ action: "edit", id: "1", type: "bug", breaking: true });
		expect(typed.details.card).toMatchObject({ type: "bug", breaking: true });
		const retitled = await callCard({ action: "edit", id: "1", title: "Billing webhook stores orders" });
		expect(retitled.details.card).toMatchObject({ type: "bug", breaking: true });
		const cleared = await callCard({ action: "edit", id: "1", breaking: false });
		expect(cleared.details.card).not.toHaveProperty("breaking");
		expect(cleared.details.card?.type).toBe("bug");
	});

	test("edit withdraws a kind with an empty string and is a no-op without one", async () => {
		const { call, callCard } = harness();
		await call({ action: "add", title: "Billing webhook", type: "bug" });
		const cleared = await callCard({ action: "edit", id: "1", type: "" });
		expect(cleared.details.card).not.toHaveProperty("type");
		expect(cleared.details.card?.type).toBeUndefined();
		const again = await callCard({ action: "edit", id: "1", type: "" });
		expect(again.details.card?.rev).toBe(cleared.details.card?.rev);
	});

	test("edit refuses a kind it does not know and keeps the card it did not change", async () => {
		const { call, callCard } = harness();
		await call({ action: "add", title: "Billing webhook", type: "bug" });
		const refused = await callCard({ action: "edit", id: "1", type: "perf" });
		expect(refused.isError).toBe(true);
		expect(boardResultText(refused)).toContain("type must be one of feature, bug, refactor, docs, test, chore.");
		expect(refused.details.card?.type).toBe("bug");
	});
});
