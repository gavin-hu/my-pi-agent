/**
 * A command's span on its way to a terminal: the mark goes, the spelling stays.
 *
 * Its own suite because `text.test.ts`, which holds the formatting kit, was already at the 400-line
 * bar: a capability that lands after it is a split rather than a row in the ledger.
 */

import { describe, expect, test } from "bun:test";
import { plainDoor } from "./text.ts";

describe("plainDoor", () => {
	// A terminal prints a backtick as itself, so a command's span goes on the way out; the source keeps
	// it, because that is the mark the door gate reads to find the door in the first place.
	test("unmarks a command, and keeps its spelling", () => {
		expect(plainDoor("that door is `/lead take`")).toBe("that door is /lead take");
		expect(plainDoor("see `/board sign <id>` and `/team join`")).toBe("see /board sign <id> and /team join");
	});

	test("leaves a span that is not a command alone", () => {
		expect(plainDoor('pass `--why <sentence>`, `all:true`, `src/**/*.ts` and `to: "*"`')).toBe(
			'pass `--why <sentence>`, `all:true`, `src/**/*.ts` and `to: "*"`',
		);
	});

	test("leaves a line with no span, or a lone backtick, as it was", () => {
		expect(plainDoor("nothing to see here")).toBe("nothing to see here");
		expect(plainDoor("a lone ` backtick")).toBe("a lone ` backtick");
	});
});
