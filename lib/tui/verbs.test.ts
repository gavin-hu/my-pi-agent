/**
 * The footer's line for a table: one hint per verb that offers the row, in the table's order.
 *
 * The press half of the table is exercised through the screens that press it (`session-bus`'s
 * suite is the first adopter's, `job`'s the second). This is the pure map every screen would
 * otherwise spell again.
 */

import { describe, expect, test } from "bun:test";
import { verbHints, type Verb } from "./verbs.ts";

/** A row this suite's table is written over: the key is all it reads. */
interface Row {
	id: string;
	own: boolean;
}

/** One verb whose hint depends on whether the row is this session's. */
function verb(key: string, words: string, offersOn: (row: Row | undefined) => boolean): Verb<Row, string> {
	return {
		key,
		hint: (row) => (offersOn(row) ? words : undefined),
		press: () => ({ kind: "none" }),
	};
}

const TABLE: readonly Verb<Row, string>[] = [
	verb("x", "drop", (row) => row?.own === true),
	verb("m", "reply", (row) => row !== undefined),
	verb("z", "nowhere", () => false),
];

describe("verbHints", () => {
	test("prints one hint per verb that offers the row, in the table's order", () => {
		expect(verbHints(TABLE, { id: "j1", own: true }, "")).toEqual([
			{ text: "x drop", color: "warn" },
			{ text: "m reply", color: "warn" },
		]);
	});

	test("says nothing for a verb that would refuse the row, and for one that always refuses", () => {
		expect(
			verbHints(TABLE, { id: "j1", own: false }, "").map((hint) => (typeof hint === "string" ? hint : hint.text)),
		).toEqual(["m reply"]);
	});

	test("takes the colour the caller gives it, and the footer's warning role by default", () => {
		const accent = verbHints(TABLE, { id: "j1", own: true }, "", "accent");
		expect(accent[0]).toEqual({ text: "x drop", color: "accent" });
		const warned = verbHints(TABLE, { id: "j1", own: true }, "");
		expect(warned[1]).toEqual({ text: "m reply", color: "warn" });
	});

	test("answers for no row at all, and prints an empty line for a table that offers nothing", () => {
		// A table whose verbs all read a row offers nothing when there is none…
		expect(verbHints(TABLE, undefined, "")).toEqual([]);
		// …while an act that belongs to the screen rather than to a row still gets its words.
		const screenWide: readonly Verb<Row, string>[] = [verb("Tab", "scope", () => true)];
		expect(verbHints(screenWide, undefined, "")).toEqual([{ text: "Tab scope", color: "warn" }]);
		expect(verbHints([], undefined, "")).toEqual([]);
	});
});
