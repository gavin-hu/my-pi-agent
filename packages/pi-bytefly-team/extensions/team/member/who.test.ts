/**
 * The `<label>` question `/team kate` asks, split from the round it belongs to.
 *
 * Two records may hold one name now (#925), so the question has three answers rather than two: one
 * member's row, a refusal that names both ids, and the miss that points at the round. `round.test.ts`
 * is where the round's own lines are held, which is why this capability says so itself.
 */

import { describe, expect, test } from "bun:test";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { minuteOldCards } from "../../../../../test/helpers/fixtures/board-cards.ts";
import { oneMember } from "./round.ts";

const NOW = 1_000_000;
const card = minuteOldCards(NOW);

/** One live record: the id is the only thing telling two of them apart when they share a label. */
function mate(id: string, label: string): RosterSession {
	return { id, label, mode: "tui", lastSeen: NOW, mail: 0 };
}

describe("one member's line", () => {
	test("answers a name one record holds, with that record's row", () => {
		expect(oneMember([], NOW, [mate("s-core", "billing-core")], "billing-core")).toBe("team: billing-core — idle");
	});

	test("refuses a name two records hold, naming both ids rather than printing one row", () => {
		// Printing the first row would answer about the other session: the sentence hands over the ids.
		const twins = [mate("s-one", "billing-core"), mate("s-two", "billing-core")];
		expect(oneMember([], NOW, twins, "billing-core")).toBe(
			'team: "billing-core" names 2 sessions — use one of their ids: s-one, s-two',
		);
	});

	test("carries the state and the watch, from the same row the round prints", () => {
		const roster = [{ ...mate("s-core", "billing-core"), watching: { armed: false, wake: false } }];
		expect(oneMember([], NOW, roster, "billing-core")).toBe("team: billing-core — idle · not listening");
		const quiet = [{ ...mate("s-core", "billing-core"), lastSeen: NOW - 20 * 60_000 }];
		expect(oneMember([], NOW, quiet, "billing-core")).toBe("team: billing-core — idle · quiet 20m");
	});

	test("answers about an owner the board names and the bus has no record of", () => {
		const cards = [card("4", { lane: "execute", owner: { label: "nobody-home" } })];
		expect(oneMember(cards, NOW, [mate("s-lead", "billing-lead")], "nobody-home")).toBe(
			"team: nobody-home — #4 execute · not on the bus",
		);
	});

	test("answers to either word, so the name the round prints is a name that can be asked", () => {
		const roster = [{ ...mate("s-7", "profile-7"), details: { team: { name: "kate" } } }];
		expect(oneMember([], NOW, roster, "kate")).toBe("team: kate — idle");
		expect(oneMember([], NOW, roster, "profile-7")).toBe("team: kate — idle");
		// The label is compared the way the board compares it, so a typed case still finds the record.
		expect(oneMember([], NOW, roster, "KATE")).toBe("team: kate — idle");
	});

	test("says so when the label names nobody, and points at the round", () => {
		expect(oneMember([], NOW, [mate("s-lead", "billing-lead")], "ghost")).toBe(
			'team: no session or owner named "ghost" — /team lists the team',
		);
	});

	test("says the repository has no bus rather than that nobody is here", () => {
		expect(oneMember([], NOW, undefined, "kate")).toBe("team: no session bus on this repository — nobody has joined");
	});
});
