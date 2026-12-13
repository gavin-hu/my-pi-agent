/**
 * `shelve` and `unshelve` through the tool: what a caller sees, and what the round says next.
 *
 * The operation's gates and its clearing are `lib/record/workflow/shelved.test.ts`; what is here is the
 * wiring — the two verbs are published, the bound a person writes reaches the record as a moment,
 * and the board's own read is where the shelf becomes a count a lead acts on. The action lives in
 * its own suite because `tools.test.ts` is named at its height in `test/gates/rules/suite-sizes.ts`.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { tempTracker, toolsFactory } from "../../../../test/helpers/board-tools.ts";
import { boardResultText } from "../../../../test/helpers/fixtures/board-cards.ts";

const temps = tempTracker();
afterAll(() => temps.flush());

/** Both tools over one board: `call` is the collection, `callCard` one card by id. */
const harness = toolsFactory(temps.track);

const NOW = 100_000;
const DAY = 86_400_000;

/** A board of its own, and one card in the pool. */
async function pooled() {
	const tools = harness();
	const added = await tools.call({ action: "add", title: "Pin the wasm build", paths: ["src/wasm"] });
	return { ...tools, id: added.details.card?.id ?? "" };
}

describe("shelve", () => {
	test("sets a pool card aside, and the row says why", async () => {
		const { call, callCard, id } = await pooled();
		const result = await callCard({ action: "park", id, why: "waiting on pi 1.7 to publish" });
		expect(result.details.error).toBeUndefined();
		expect(result.details.card?.lane).toBe("backlog");
		expect(result.details.card?.waiting).toMatchObject({
			at: NOW,
			by: result.details.me.label,
			why: "waiting on pi 1.7 to publish",
		});
		// The card is still on the board, and the reason is on the line a reader gets.
		expect(boardResultText(result)).toContain(`shelved: waiting on pi 1.7 to publish`);
		expect(boardResultText(await call({ action: "list" }))).toContain(`shelved: waiting on pi 1.7 to publish`);
	});

	test("records the bound a person wrote as a moment, not as a spelling", async () => {
		const { callCard, id } = await pooled();
		const result = await callCard({ action: "park", id, why: "until the release", until: "30d" });
		expect(result.details.card?.waiting?.until).toBe(NOW + 30 * DAY);
		expect(boardResultText(await callCard({ action: "show", id }))).toContain("due in 30d");
	});

	test("refuses a bound it cannot read, and says nothing was shelved", async () => {
		const { callCard, id } = await pooled();
		const result = await callCard({ action: "park", id, why: "later", until: "30" });
		expect(result.details.error).toBe('"30" is not an age — write one like 30d, 12h, or 90m. Nothing was shelved.');
		// Refused before the write: the card reads exactly as it did.
		expect((await callCard({ action: "show", id })).details.card?.waiting).toBeUndefined();
	});

	test("refuses a one-line reason a row cannot hold", async () => {
		const { callCard, id } = await pooled();
		const result = await callCard({ action: "park", id, why: "x".repeat(201) });
		expect(result.details.error).toContain("the limit is 200");
	});

	test("parks a card its holder owns, in blocked", async () => {
		const { callCard, id } = await pooled();
		await callCard({ action: "take", id });
		const result = await callCard({ action: "park", id, why: "later" });
		expect(result.details.card?.lane).toBe("blocked");
		expect(result.details.card?.waiting?.why).toBe("later");
	});
});

describe("the shelf in the round", () => {
	test("counts it apart from unassigned, and prints it beside the pool", async () => {
		const { call, callCard, id } = await pooled();
		await call({ action: "add", title: "Retry the gateway" });
		await callCard({ action: "park", id, why: "waiting on the release" });
		const listed = await call({ action: "list", round: true });
		expect(listed.details.round?.shelved.map((card) => card.id)).toEqual([id]);
		expect(listed.details.round?.unassigned.map((card) => card.id)).toEqual(["2"]);
		const text = boardResultText(listed);
		expect(text).toContain("0 ready · 1 unassigned · 1 shelved");
		expect(text).toContain(`shelved (1): #${id}`);
	});

	test("unshelve puts it back, and a claim clears it too", async () => {
		const { callCard, id } = await pooled();
		await callCard({ action: "park", id, why: "not now" });
		const back = await callCard({ action: "advance", id });
		expect(back.details.card?.waiting).toBeUndefined();
		expect(back.details.card?.lane).toBe("backlog");
		// Taken is the same answer: a claimed card belongs to somebody, and the shelf said nobody's.
		await callCard({ action: "park", id, why: "not now" });
		expect((await callCard({ action: "take", id })).details.card?.waiting).toBeUndefined();
	});
});
