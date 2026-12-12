/**
 * The retirement document: one record narrowed from whatever a file held, and the path it lies at.
 *
 * The verbs that write it — under the board's lock, read back — are
 * [`../../workflow/team-retired.test.ts`](../workflow/team-retired.test.ts)'s: everything here is pure,
 * so a case hands the record in as a value rather than making one.
 */

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { asTeamNames, TEAM_FILE, teamFile } from "./retirement.ts";

describe("the retirement document", () => {
	test("lies beside the board's cards, at one name", () => {
		expect(teamFile("/board")).toBe(join("/board", TEAM_FILE));
		expect(TEAM_FILE).toBe("team.json");
	});

	test("narrows a whole record, and refuses one entry without its three facts", () => {
		expect(asTeamNames({ v: 1, retired: { tom: { why: "w", ask: "a", at: 1 } } })).toEqual({
			v: 1,
			retired: { tom: { why: "w", ask: "a", at: 1 } },
		});
		expect(asTeamNames({ v: 1, retired: {} })).toEqual({ v: 1, retired: {} });
		expect(asTeamNames({ v: 1, retired: [] })).toBeUndefined();
		expect(asTeamNames({ v: 1, retired: { tom: { why: "w", ask: "a" } } })).toBeUndefined();
	});
});
