/**
 * `X`: the Store tab cleared whole, behind one question.
 *
 * The tab is what the clock is still holding — a dead record and the mail its loss left unheld — so
 * the cases hold the three things a person relies on: the key is offered on that tab and nowhere
 * else, the question names both counts before anything goes, and the answer reports what it ended
 * along with any copy a live session kept. The screen case is the one a table cannot prove: that the
 * key reaches the footer, asks there, and shows the line it answered.
 *
 * A suite of its own because `view/verbs.test.ts` is 400 lines and `LONG_SUITES` heights may only
 * fall, and because this key is a batch where every other case in that table is one row.
 */

import { describe, expect, test } from "bun:test";
import { fakeTheme } from "../../../test/helpers/fakes.ts";
import { busBoard, busMessage, busSession, verbContext, verbOf } from "../../../test/helpers/fixtures/session-bus.ts";
import type { BoardSnapshot, BusMessage, SessionStatus } from "../types.ts";
import { SessionListComponent } from "./session-list.ts";
import { storeItems } from "./store.ts";

/** A board holding one dead record and two messages nobody's record holds. */
function board(): SessionStatus {
	const dead = busSession({ id: "fedcba654321", label: "tina", state: "gone", unread: 0 });
	return {
		...busBoard(),
		sessions: [dead],
		claims: [],
		unaccounted: {
			count: 2,
			messages: [
				{ message: busMessage({ id: "1-a", fromLabel: "gavin" }), at: 9_000 },
				{ message: busMessage({ id: "2-b", fromLabel: "tom" }), at: 9_500 },
			],
		},
	};
}

/** The verb with the tab it is pressed on, and both counts it is offered over. */
const clearAll = verbOf("X");

describe("the key on the table", () => {
	test("is offered on the Store tab alone, and only while the tab holds something", () => {
		const page = storeItems(board());
		expect(clearAll.hint(undefined, verbContext({ scope: "store", unowned: () => page }))).toBe("clear all");
		// The Inbox is a person's own mail, read one row at a time: a batch there would take in the plural.
		expect(clearAll.hint(undefined, verbContext({ scope: "inbox", unowned: () => page }))).toBeUndefined();
		expect(
			clearAll.hint(undefined, verbContext({ scope: "store", unowned: () => storeItems(undefined) })),
		).toBeUndefined();
	});

	test("says where it works when pressed on another tab, and touches nothing", async () => {
		const pressed = clearAll.press(undefined, verbContext({ scope: "inbox" }));
		expect(pressed).toEqual({ kind: "say", text: "The Store tab is the one `X` clears." });
	});

	test("says the tab is empty rather than asking about nothing", () => {
		const pressed = clearAll.press(undefined, verbContext({ scope: "store", unowned: () => storeItems(undefined) }));
		expect(pressed).toEqual({ kind: "say", text: "Nothing here is nobody's: the tab is empty." });
	});

	test("asks with both counts, then ends the mail and the records and reports them", async () => {
		const page = storeItems(board());
		const discarded: string[][] = [];
		const removed: string[] = [];
		const pressed = clearAll.press(
			undefined,
			verbContext({
				scope: "store",
				unowned: () => page,
				discard: async (ids) => {
					discarded.push([...ids]);
					return { discarded: [...ids], kept: [] };
				},
				removeRecord: async (id) => {
					removed.push(id);
					return `Removed ${id}'s record.`;
				},
			}),
		);
		expect(pressed).toMatchObject({ kind: "ask" });
		if (pressed.kind !== "ask") throw new Error("the key asks first");
		// One question for the tab, not two: the counts are the whole of what a person is agreeing to.
		expect(pressed.prompt).toBe("Clear the Store tab: 2 unheld messages and 1 dead record? y/N");
		expect(await pressed.run()).toBe("Cleared the Store tab: 2 unheld messages and 1 dead record.");
		// The mail in one call, then each record: the store's discard is a batch and a record is not.
		expect(discarded).toEqual([["1-a", "2-b"]]);
		expect(removed).toEqual(["fedcba654321"]);
	});

	test("names a copy a live session kept, so the answer cannot read as an empty tab", async () => {
		const page = storeItems(board());
		const pressed = clearAll.press(
			undefined,
			verbContext({
				scope: "store",
				unowned: () => page,
				discard: async () => ({ discarded: ["1-a"], kept: [{ id: "2-b", reason: "held", holder: "backend" }] }),
			}),
		);
		if (pressed.kind !== "ask") throw new Error("the key asks first");
		expect(await pressed.run()).toBe(
			"Cleared the Store tab: 2 unheld messages and 1 dead record. 1 copy stayed: backend still has it.",
		);
	});
});

describe("a press on the screen", () => {
	test("asks in the footer on the Store tab, then clears it and shows the line", async () => {
		const discarded: string[][] = [];
		const removed: string[] = [];
		const events: BoardSnapshot = { status: board(), messages: [] as BusMessage[] };
		const view = new SessionListComponent({
			board: events,
			theme: fakeTheme,
			callbacks: {
				toggleWatch: async () => "Listening.",
				releaseClaim: async () => true,
				discard: async (ids) => {
					discarded.push([...ids]);
					return { discarded: [...ids], kept: [] };
				},
				reply: async () => "Replied.",
				removeRecord: async (id) => {
					removed.push(id);
					return `Removed ${id}'s record.`;
				},
			},
			onClose: () => {},
			requestRender: () => {},
			now: () => 11_000,
			scope: "store",
		});
		view.handleInput("X");
		const asked = view.render(100).join("\n");
		expect(asked).toContain("Clear the Store tab: 2 unheld messages and 1 dead record? y/N");
		// The rows are drawn under the question, so a person reads what is about to go, not a number.
		expect(asked).toContain("tina");
		view.handleInput("y");
		// One tick per await in the run: the discard, then the record — and one for the line it answers.
		for (let tick = 0; tick < 6; tick += 1) await Promise.resolve();
		expect(discarded).toEqual([["1-a", "2-b"]]);
		expect(removed).toEqual(["fedcba654321"]);
		expect(view.render(100).join("\n")).toContain("Cleared the Store tab: 2 unheld messages and 1 dead record.");
	});
});
