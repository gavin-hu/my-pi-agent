/**
 * The take: which name a session answers to, and every way it is refused.
 *
 * Pure, so every case is a pool and an answer — no directory, no clock, no bus. The two-claim cases are
 * the interesting half: they are what replaced a slot's refusal, and they have to settle the same way for
 * both sessions asking, or neither of them keeps the name.
 */

import { describe, expect, test } from "bun:test";
import { freeNames, type NamePool, takeName, takenNotice, type Wearer, wearerOf } from "./team-name.ts";

const ME = "01a22f1b-a2d2-76de-b517-4679275430dc";
const OTHER = "01a22f00-1111-7222-8333-944455556666";

function pool(overrides: Partial<NamePool> = {}): NamePool {
	return { id: ME, worn: [], teammates: ["tom", "sam"], lead: "gavin", retired: new Map(), ...overrides };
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

describe("the seat's word", () => {
	test("is the lead's name, taken over a live wearer and told", () => {
		const worn = [wearer(OTHER, "gavin", 5)];
		expect(takeName(pool({ seat: true, worn }))).toEqual({
			kind: "take",
			name: "gavin",
			displaced: wearer(OTHER, "gavin", 5),
		});
	});

	test("outranks the name this session already wears, because the seat's word is the role's", () => {
		expect(takeName(pool({ seat: true, mine: "sam", worn: [wearer(ME, "sam", 10)] }))).toEqual({
			kind: "take",
			name: "gavin",
		});
	});

	test("is refused when a person retired the lead's name", () => {
		const retired = new Map([["gavin", { why: "we use one lead at a time", ask: "gavin", at: 1 }]]);
		expect(takeName(pool({ seat: true, retired }))).toEqual({
			kind: "refused",
			error: 'the label "gavin" is retired (we use one lead at a time) — ask gavin to lift it.',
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
			error: 'the label "sam" is retired (left the project) — ask gavin to lift it.',
		});
	});
});

describe("a bare join's draw", () => {
	test("takes the first name the list leaves free", () => {
		expect(takeName(pool({ worn: [wearer(OTHER, "tom", 5)] }))).toEqual({ kind: "take", name: "sam" });
	});

	test("skips a name a person retired and the lead's own", () => {
		const retired = new Map([["tom", { why: "barred", ask: "gavin", at: 1 }]]);
		expect(freeNames(pool({ teammates: ["tom", "gavin", "sam"], retired }))).toEqual(["sam"]);
	});

	test("answers no name at all when the list is exhausted, rather than inventing one", () => {
		expect(takeName(pool({ teammates: ["tom"], worn: [wearer(OTHER, "tom", 5)] }))).toEqual({ kind: "unnamed" });
	});

	test("prints the same pool the draw reads, so a line cannot offer a name a take refuses", () => {
		const retired = new Map([["sam", { why: "barred", ask: "gavin", at: 1 }]]);
		const worn = [wearer(OTHER, "tom", 5)];
		expect(freeNames({ ...pool({ retired, worn }), teammates: ["tom", "sam", "ada"] })).toEqual(["ada"]);
	});
});

describe("the notice a displaced session is owed", () => {
	test("names the taker, the label, and the door that takes it back", () => {
		expect(takenNotice("tom", "ada")).toBe('ada took the label "tom" — `/team join tom` takes it back.');
	});
});
