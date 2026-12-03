/**
 * The Store tab: what the clock is still holding, and nothing else.
 *
 * The selection is the subject — a dead record before the mail its loss left unheld, oldest first in
 * each kind — plus the two counts the tab's summary prints. The screen that draws it is
 * `session-list.test.ts`'s.
 */

import { describe, expect, test } from "bun:test";
import { busMessage, busSession, busStatus } from "../../../test/helpers/fixtures/session-bus.ts";
import type { BusMessage, SessionStatus } from "../types.ts";
import { storeCounts, storeRows } from "./store.ts";

/** A bus with two dead records and two unheld messages, deliberately not in age order. */
function bus(): SessionStatus {
	return {
		...busStatus([
			busSession({ label: "younger", id: "dead-new", state: "gone", lastSeen: 9_000 }),
			busSession({ label: "older", id: "dead-old", state: "gone", lastSeen: 1_000 }),
			busSession({ label: "live", id: "abcdef123456", state: "live" }),
		]),
		unaccounted: {
			count: 2,
			messages: [
				{ message: busMessage({ id: "m-new" }) as BusMessage, at: 8_000 },
				{ message: busMessage({ id: "m-old" }) as BusMessage, at: 2_000 },
			],
		},
	};
}

describe("the Store tab", () => {
	test("draws the dead records first, oldest first, then the mail their loss left unheld", () => {
		const ids = storeRows(bus()).flatMap((row) =>
			row.kind === "session" ? [row.row.session.id] : row.kind === "message" ? [row.message.id] : [],
		);
		expect(ids).toEqual([
			"dead-old",
			"dead-new",
			"m-old",
			"m-new",
		]);
	});

	test("leaves a running session out: nobody owns only what has no owner", () => {
		const rows = storeRows(bus());
		expect(rows.some((row) => row.kind === "session" && row.row.session.id === "abcdef123456")).toBe(false);
	});

	test("counts the two kinds its summary prints, apart", () => {
		expect(storeCounts(bus())).toEqual({ records: 2, messages: 2 });
		expect(storeCounts(undefined)).toEqual({ records: 0, messages: 0 });
	});

	test("draws nothing for a bus nobody has said goodbye on", () => {
		expect(storeRows(busStatus([]))).toEqual([]);
		expect(storeRows(undefined)).toEqual([]);
	});
});
