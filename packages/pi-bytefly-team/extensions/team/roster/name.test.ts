/**
 * The take: which name a session answers to, and every way it is refused.
 *
 * Pure, so every case is a pool and an answer — no directory, no clock, no bus. The two-claim cases are
 * the interesting half: they are what replaced a slot's refusal, and they have to settle the same way for
 * both sessions asking, or neither of them keeps the name.
 */

import { describe, expect, test } from "bun:test";
import { freeNames, type NamePool, takeName, takenNotice, type Wearer, wearerOf } from "./name.ts";

const ME = "01a22f1b-a2d2-76de-b517-4679275430dc";
const OTHER = "01a22f00-1111-7222-8333-944455556666";

function pool(overrides: Partial<NamePool> = {}): NamePool {
	return { id: ME, worn: [], names: ["tom", "sam"], retired: new Map(), ...overrides };
}

function wearer(id: string, name: string, startedAt: number): Wearer {
	return { id, name, startedAt };
}

describe("a name a session already wears", () => {
	test("is kept when nobody else claims it", () => {
		expect(takeName(pool({ mine: "sam", worn: [wearer(ME, "sam", 10)] }))).toEqual({ kind: "kept", name: "sam" });
	});

	test("is kept when this session's claim is the older one", () => {
		const worn = [wearer(ME, "sam", 10), wearer(OTHER, "sam", 20)];
		expect(takeName(pool({ mine: "sam", worn }))).toEqual({ kind: "kept", name: "sam" });
	});

	test("is re-taken when an older live claim wears it, so the same name picks the same winner", () => {
		const worn = [wearer(ME, "sam", 20), wearer(OTHER, "sam", 10)];
		// The winner, asked the same question, keeps it.
		expect(wearerOf("sam", worn)?.id).toBe(OTHER);
		expect(takeName(pool({ mine: "sam", worn }))).toEqual({ kind: "take", name: "tom" });
	});

	test("is kept by a session the host cannot identify, because no tie can be settled without an id", () => {
		expect(takeName(pool({ id: undefined, mine: "sam", worn: [wearer(OTHER, "sam", 10)] }))).toEqual({
			kind: "kept",
			name: "sam",
		});
	});
});

describe("a name a person typed", () => {
	test("is taken when nobody wears it", () => {
		expect(takeName(pool({ wanted: "core-claims" }))).toEqual({ kind: "take", name: "core-claims" });
	});

	test("is refused while a live session wears it, naming that session by id", () => {
		const worn = [wearer(OTHER, "tom", 5)];
		expect(takeName(pool({ wanted: "tom", worn }))).toEqual({
			kind: "refused",
			error: 'the label "tom" is worn by 556666; `--take` takes it, and that session is told.',
		});
	});

	test("is taken from a live wearer with `--take`, and that session is owed a notice", () => {
		const worn = [wearer(OTHER, "tom", 5)];
		expect(takeName(pool({ wanted: "tom", worn, take: true }))).toEqual({
			kind: "take",
			name: "tom",
			displaced: wearer(OTHER, "tom", 5),
		});
	});

	test("is taken back from a wearer that has stopped, without `--take`", () => {
		// A stopped session is not in the live set at all: its name died with its row.
		expect(takeName(pool({ wanted: "tom" }))).toEqual({ kind: "take", name: "tom" });
	});

	test("is refused when a person retired it, in their words", () => {
		const retired = new Map([["sam", { why: "left the project", ask: "gavin", at: 1 }]]);
		expect(takeName(pool({ wanted: "sam", retired }))).toEqual({
			kind: "refused",
			error: 'the label "sam" is retired (left the project) — only gavin can free it.',
		});
	});
});

describe("a name the model's door may take", () => {
	test("is refused when the team does not state it, in the list's own words", () => {
		// The one difference from a person's door: a typed label is an authority, a model's is not.
		expect(takeName(pool({ wanted: "core-claims", stated: true }))).toEqual({
			kind: "refused",
			error: "the team's names are `tom`, `sam` — `/team join` draws one, and a person types any other.",
		});
	});

	test("is taken when the team states it, exactly as a person's door decides it", () => {
		expect(takeName(pool({ wanted: "sam", stated: true }))).toEqual({ kind: "take", name: "sam" });
	});

	test("draws the first free name when the door names none", () => {
		expect(takeName(pool({ stated: true, worn: [wearer(OTHER, "tom", 5)] }))).toEqual({ kind: "take", name: "sam" });
	});

	test("keeps a stated name it already wears, so a re-join is not a rename", () => {
		expect(takeName(pool({ mine: "sam", stated: true, worn: [wearer(ME, "sam", 10)] }))).toEqual({
			kind: "kept",
			name: "sam",
		});
	});

	test("does not keep an unstated label it wears — it draws a free stated name instead", () => {
		// An id's tail or a person-typed word outside the list is not a name the model's door may wear.
		expect(takeName(pool({ mine: "old", stated: true, worn: [wearer(ME, "old", 10)] }))).toEqual({
			kind: "take",
			name: "tom",
		});
	});

	test("answers unnamed when it may keep none it wears and no stated name is free", () => {
		expect(takeName(pool({ mine: "old", stated: true, names: [], worn: [wearer(ME, "old", 10)] }))).toEqual({
			kind: "unnamed",
		});
	});

	test("says the team states none when the list is empty, and names its door", () => {
		expect(takeName(pool({ wanted: "ada", stated: true, names: [] }))).toEqual({
			kind: "refused",
			error: "the team states no names — `/team join <label>`, typed by a person, is the door.",
		});
	});
});

describe("a bare join's draw", () => {
	test("takes the first name the list leaves free", () => {
		expect(takeName(pool({ worn: [wearer(OTHER, "tom", 5)] }))).toEqual({ kind: "take", name: "sam" });
	});

	test("skips a name a person retired", () => {
		const retired = new Map([["tom", { why: "barred", ask: "gavin", at: 1 }]]);
		expect(freeNames(pool({ names: ["tom", "gavin", "sam"], retired }))).toEqual(["gavin", "sam"]);
	});

	test("answers no name at all when the list is exhausted, rather than inventing one", () => {
		expect(takeName(pool({ names: ["tom"], worn: [wearer(OTHER, "tom", 5)] }))).toEqual({ kind: "unnamed" });
	});

	test("prints the same pool the draw reads, so a line cannot offer a name a take refuses", () => {
		const retired = new Map([["sam", { why: "barred", ask: "gavin", at: 1 }]]);
		const worn = [wearer(OTHER, "tom", 5)];
		expect(freeNames({ ...pool({ retired, worn }), names: ["tom", "sam", "ada"] })).toEqual(["ada"]);
	});
});

describe("the notice a displaced session is owed", () => {
	test("names the taker, the label, and the door that takes it back", () => {
		expect(takenNotice("tom", "ada")).toBe('ada took the label "tom" — `/team join tom` takes it back.');
	});
});
