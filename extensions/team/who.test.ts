/**
 * The `<label>` question `/team who <name>` asks, split from the listing it belongs to.
 *
 * Two records may hold one name now (#925), so the question has three answers rather than two: one
 * session's row, a refusal that names both ids, and the miss that points at the listing. `round.test.ts`
 * is at its named height, which is why this capability has the room to say so itself.
 */

import { describe, expect, test } from "bun:test";
import type { RosterSession } from "../../lib/session-roster.ts";
import { whoText } from "./round.ts";

const NOW = 1_000_000;

/** One live record: the id is the only thing telling two of them apart when they share a label. */
function mate(id: string, label: string): RosterSession {
	return { id, label, mode: "tui", lastSeen: NOW, mail: 0 };
}

describe("whoText's single-name question", () => {
	test("answers a name one record holds, with that record's row", () => {
		expect(whoText([], NOW, [mate("s-core", "billing-core")], "billing-core")).toBe(
			"team: billing-core — idle · live",
		);
	});

	test("refuses a name two records hold, naming both ids rather than printing one row", () => {
		// Printing the first row would answer about the other session: the sentence hands over the ids.
		const twins = [mate("s-one", "billing-core"), mate("s-two", "billing-core")];
		expect(whoText([], NOW, twins, "billing-core")).toBe(
			'team: "billing-core" names 2 sessions — use one of their ids: s-one, s-two',
		);
	});
});
