/**
 * The team's key on a session, and the row a reader names from it.
 *
 * The tests are the shape's edges rather than the rule: a payload of the wrong shape answers nothing
 * instead of a word nobody chose, a patch names only the team's key, and a row with no name is handed
 * back exactly as the bus wrote it so no caller inherits an id under a name's key.
 */

import { describe, expect, test } from "bun:test";
import { withDetails } from "../session/details.ts";
import type { RosterSession } from "../session/roster.ts";
import { displayName, namedRows, TEAM_KEY, teammateOf, teamPatch, wordFor } from "./teammate.ts";

const ID = "01a22f1b-a2d2-76de-b517-4679275430dc";

function row(overrides: Partial<RosterSession> = {}): RosterSession {
	return { id: ID, label: "5430dc", mode: "normal", lastSeen: 0, mail: 0, ...overrides };
}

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

	test("a patch names its own key, and clearing it is the delete the envelope states", () => {
		expect(teamPatch("tom")).toEqual({ [TEAM_KEY]: { name: "tom" } });
		expect(teamPatch(undefined)).toEqual({ [TEAM_KEY]: null });
	});

	test("naming a session leaves every other owner's key exactly as it was", () => {
		const board = { cursor: { card: 42 } };
		expect(withDetails({ board }, teamPatch("tom"))).toEqual({
			ok: true,
			details: { board, [TEAM_KEY]: { name: "tom" } },
		});
		expect(withDetails({ board, [TEAM_KEY]: { name: "tom" } }, teamPatch(undefined))).toEqual({
			ok: true,
			details: { board },
		});
	});
});

describe("the row a reader names", () => {
	test("carries the team's word when the record has one", () => {
		const rows = namedRows([row({ details: { [TEAM_KEY]: { name: "tom" } } }), row({ id: `${ID}-other` })]);
		expect(rows[0]?.name).toBe("tom");
		// Not an id under a name's key: a row with no name carries no `name` at all.
		expect(rows[1]).toEqual(row({ id: `${ID}-other` }));
	});

	test("draws the name, else the id's tail — and never the bus's label", () => {
		expect(displayName({ id: ID, name: "tom" })).toBe("tom");
		expect(displayName({ id: ID })).toBe("5430dc");
		// The label is the bus's derived word, which this build no longer derives: it is not a fallback.
		expect(displayName(row({ label: "frontend" }))).toBe("5430dc");
	});
});

describe("the word for one id", () => {
	const UNNAMED = "01a22f1b-a2d2-76de-b517-4679275499ff";
	const ABSENT = "01a22f1b-a2d2-76de-b517-4679275400aa";
	const rows = namedRows([
		row({ id: ID, details: { [TEAM_KEY]: { name: "tom" } } }),
		row({ id: UNNAMED, label: "frontend" }),
	]);

	test("is the name its row carries", () => {
		expect(wordFor(ID, rows)).toBe("tom");
	});

	test("is the id's tail for a row with no name — never the bus's label", () => {
		expect(wordFor(UNNAMED, rows)).toBe("5499ff");
	});

	test("is the id's tail for an id the roster does not hold", () => {
		// A session that stopped writes no record; the sentence that names its holder still reads.
		expect(wordFor(ABSENT, rows)).toBe("5400aa");
	});
});
