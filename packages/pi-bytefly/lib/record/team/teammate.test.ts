/**
 * The team's key on a session: the block a record carries and the name read back from it.
 *
 * The tests are the shape's edges rather than the rule: a payload of the wrong shape answers nothing
 * instead of a word nobody chose, and a block without the team's key answers nothing either.
 */

import { describe, expect, test } from "bun:test";
import { TEAM_KEY, teammateOf } from "./teammate.ts";

describe("the team's key", () => {
	test("reads a name the team wrote", () => {
		expect(teammateOf({ [TEAM_KEY]: { name: "tom" } })).toEqual({ name: "tom" });
	});

	test("answers nothing for a record with no block, no key, or a shape this build cannot read", () => {
		expect(teammateOf(undefined)).toBeUndefined();
		expect(teammateOf({})).toBeUndefined();
		expect(teammateOf({ board: { cursor: 3 } })).toBeUndefined();
		expect(teammateOf({ [TEAM_KEY]: "tom" })).toBeUndefined();
		expect(teammateOf({ [TEAM_KEY]: { name: "" } })).toBeUndefined();
		expect(teammateOf({ [TEAM_KEY]: { name: 7 } })).toBeUndefined();
	});
});
