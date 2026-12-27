/**
 * A refinement's notes: the ones it keeps, and the ones it reports dropping when a section goes.
 */

import { describe, expect, test } from "bun:test";
import { LEDGER_SCHEMA, type PlanNote, renderLedger } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import { readPlanFile } from "@gavin-hu/pi-bytefly/lib/record/plans/plan-file.ts";
import { carryNotes } from "./plan-note.ts";

const BEFORE = [
	"# Add rate limiting",
	"",
	"## Goal",
	"The API answers 429.",
	"",
	"## Risks",
	"- A burst is refused — guard: the suite names the boundary",
].join("\n");

const AFTER = ["# Add rate limiting", "", "## Goal", "The API answers 429 after ten a second."].join("\n");

const OUTCOME_NOTE: PlanNote = {
	at: "2026-12-09T10:00:00.000Z",
	section: "outcome",
	quote: "The API answers 429.",
	text: "say what the 429 answers",
};

const RISK_NOTE: PlanNote = {
	at: "2026-12-09T10:01:00.000Z",
	section: "risks",
	quote: "A burst is refused",
	text: "name the guard",
};

const NOTES: PlanNote[] = [OUTCOME_NOTE, RISK_NOTE];

function withNotes(body: string, notes: readonly PlanNote[]): string {
	return `${body}\n\n${renderLedger({
		schema: LEDGER_SCHEMA,
		revision: 1,
		sections: {},
		deviations: [],
		notes: [...notes],
	})}`;
}

describe("carrying notes through a refinement", () => {
	test("keeps the notes whose section survives, and reports the ones whose section is gone", () => {
		const carried = carryNotes(withNotes(BEFORE, NOTES), withNotes(AFTER, []));
		expect(carried.dropped).toBe(1);
		const read = readPlanFile(carried.content);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.file.ledger.notes?.map((note) => note.at)).toEqual(["2026-12-09T10:00:00.000Z"]);
	});

	test("leaves the plan untouched and drops nothing when every section still holds its note", () => {
		const next = withNotes(AFTER, [OUTCOME_NOTE]);
		const carried = carryNotes(withNotes(BEFORE, [OUTCOME_NOTE]), next);
		expect(carried).toEqual({ content: next, dropped: 0 });
	});

	test("does not count a note the new ledger already carries as dropped", () => {
		const next = withNotes(AFTER, [OUTCOME_NOTE]);
		const carried = carryNotes(withNotes(BEFORE, []), next);
		expect(carried).toEqual({ content: next, dropped: 0 });
	});
});
