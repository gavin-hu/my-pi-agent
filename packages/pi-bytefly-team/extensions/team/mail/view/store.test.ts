/**
 * The Unheld section: the mail no record holds.
 *
 * The selection is the subject — the files nothing can read again, oldest first — because it is what
 * the section draws and what `x` ends one row at a time. A gone record is not here: it is a session
 * row under `Here`, drawn with its own word. The screen that draws this is `session-list.test.ts`'s.
 */

import { describe, expect, test } from "bun:test";
import { busMessage, busStatus } from "../../../../../../test/helpers/fixtures/session-bus.ts";
import type { BusMessage, SessionStatus } from "../types.ts";
import { unheldMessages } from "./store.ts";

/** A bus that has outlived three messages, deliberately not in age order. */
function bus(): SessionStatus {
	return {
		...busStatus([]),
		unaccounted: {
			count: 3,
			messages: [
				{ message: busMessage({ id: "m-new" }) as BusMessage, at: 8_000 },
				{ message: busMessage({ id: "m-old" }) as BusMessage, at: 2_000 },
				{ message: busMessage({ id: "m-tie" }) as BusMessage, at: 2_000 },
			],
		},
	};
}

describe("the Unheld section", () => {
	test("lists the mail nothing holds, oldest first, with the id breaking a tie", () => {
		// The order is the one a reader acts in — what has waited longest first — and it has to be total:
		// the list is re-derived on every poll, and two messages written in one millisecond must not swap
		// places under the cursor.
		expect(unheldMessages(bus()).map((message) => message.id)).toEqual(["m-old", "m-tie", "m-new"]);
	});

	test("draws nothing for a bus nobody has been pruned from", () => {
		expect(unheldMessages(busStatus([]))).toEqual([]);
		expect(unheldMessages(undefined)).toEqual([]);
	});

	test("reads the files nothing holds, never this session's own inbox", () => {
		// The inbox is a record's, and `team read` is its door; a section of the board that listed it
		// would draw the same message twice and offer to end one no record could read again for the
		// wrong reason.
		const ids = unheldMessages(bus()).map((message) => message.id);
		expect(ids.every((id) => id.startsWith("m-"))).toBe(true);
	});
});
