/**
 * The word a session's row prints: a mark when the next call acts on one, `working` inside a turn,
 * and nothing at all for a session that is simply there.
 *
 * The pair with `peerMark` is the subject — the order between the two is the rule — so the cases here
 * are that order and the two silences.
 */

import { describe, expect, test } from "bun:test";
import { presenceWord } from "./activity.ts";

describe("the word a row prints", () => {
	test("says working for a live record inside a turn", () => {
		expect(presenceWord({ state: "live", turnAt: 900 })).toBe("working");
		expect(presenceWord({ state: "live", listening: true, turnAt: 900 })).toBe("working");
	});

	test("reads the stamp only beside a fresh heartbeat, and only when no mark outranks it", () => {
		// A crashed session leaves its stamp behind: a quiet record is not at work, and a dead one is
		// `gone` first. A live peer whose mail waits says that before it says what it is doing.
		expect(presenceWord({ state: "quiet", turnAt: 900 })).toBeUndefined();
		expect(presenceWord({ state: "gone", turnAt: 900 })).toBe("gone");
		expect(presenceWord({ state: "live", listening: false, turnAt: 900 })).toBe("not listening");
	});

	test("says nothing for a record that is simply there, or one that does not say", () => {
		expect(presenceWord({ state: "live" })).toBeUndefined();
		expect(presenceWord({ state: "quiet" })).toBeUndefined();
	});
});
