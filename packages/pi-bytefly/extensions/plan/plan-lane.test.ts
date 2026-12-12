/**
 * The states a plan file's record puts it in, and the strip the screen draws them with.
 *
 * `stateOf` is the one reader's answer, so the cases worth keeping are the four states, the
 * migration that gets an older file into one, and the precedence a close takes over the approval
 * that opened its run. The strip's half is measured rather than described: a count has to survive
 * the widths a person actually uses, and the kit drops whole cells when it cannot fit them.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { LEDGER_MARKER, LEDGER_SCHEMA, type PlanLedger, type PlanState, renderLedger } from "./ledger.ts";
import { stateOf } from "./plan-file.ts";
import { firstLane, LANES, PLAN_PLACES, laneRows } from "./plan-index.ts";
import { placeEmpty, placeLabel, stepPlace, tabPlaces } from "@gavin-hu/pi-bytefly/lib/surface/tui/strip.ts";
import { tabRow } from "@gavin-hu/pi-bytefly/lib/surface/tui/strip.ts";
import type { PlanSummary } from "./plans.ts";
import { fakeTheme, makeRecordingTheme } from "../../../../test/helpers/fakes.ts";

const BODY = "# Add rate limiting\n\n## Goal\nThe API answers 429.\n";

const LEDGER: PlanLedger = {
	schema: LEDGER_SCHEMA,
	revision: 1,
	sections: { outcome: "3f9a1c2" },
	deviations: [],
};

/** A plan file of this build's shape, with `over` replacing the record's own fields. */
function file(over: Partial<PlanLedger> = {}): string {
	return `${BODY}\n${renderLedger({ ...LEDGER, ...over })}`;
}

const APPROVAL = { at: "2026-12-05T11:14:00.000Z", by: "gavin", sections: { outcome: "3f9a1c2" } };
const CLOSED = { at: "2026-12-05T12:00:00.000Z", unproven: ["a1b2c3d"] };

/** A schema-1 file: the promise block a previous build wrote, which this one refuses. */
const SCHEMA_ONE = [
	"---",
	"plan: 1",
	'outcome: "The API answers 429."',
	"checks:",
	'  - claim: "the eleventh request is refused"',
	"not_doing:",
	'  - "not renaming a header"',
	"revision: 1",
	"deviations:",
	"  []",
	"comments:",
	"  []",
	"---",
	"",
	"## Steps",
	"- [ ] Bound the store",
].join("\n");

describe("the state a plan file is in", () => {
	test("a record nobody signed is unsigned", () => {
		expect(stateOf(file())).toEqual({ state: "unsigned" });
	});

	test("a record with an approval is approved", () => {
		expect(stateOf(file({ approved: APPROVAL }))).toEqual({ state: "approved" });
	});

	test("a close outranks the approval that opened its run", () => {
		// The close rides with the state: a row can say what the landing answered without parsing again.
		expect(stateOf(file({ approved: APPROVAL, closed: CLOSED }))).toEqual({
			state: "closed",
			close: { unproven: 1 },
		});
	});

	test("a schema-1 file is unrecorded, and its lane says which build wrote it", () => {
		const read = stateOf(SCHEMA_ONE);
		expect(read.state).toBe("unrecorded");
		expect(read.record?.message).toContain("schema-1");
	});

	test("a file with no ledger is unrecorded, with the line to fix", () => {
		const read = stateOf("# A plan\n\nNo record.");
		expect(read.state).toBe("unrecorded");
		expect(read.record?.line).toBe(1);
		expect(read.record?.message).toContain("holds none");
	});

	test("a record this build cannot read is unrecorded, with its own refusal", () => {
		// Hand-written rather than rendered: the writer only ever writes the schema it reads.
		const broken = `${BODY}\n${LEDGER_MARKER}\n<!--\n{ "schema": 9, "revision": 1, "sections": {}, "deviations": [] }\n-->\n`;
		const read = stateOf(broken);
		expect(read.state).toBe("unrecorded");
		expect(read.record?.message).toContain("schema");
	});
});

describe("the board the lanes make", () => {
	const NOW = 1_796_000_000_000;
	const DAY = 86_400_000;

	/** One plan summary in `state`, `days` before NOW. */
	function summary(state: PlanState, name: string, days = 1): PlanSummary {
		return {
			path: `/plans/2026-10-01-0900-${name}.md`,
			relativePath: `~/.pi/agent/plans/key/2026-10-01-0900-${name}.md`,
			title: name,
			modified: NOW - days * DAY,
			bytes: 512,
			steps: { done: 0, total: 1 },
			state,
		};
	}

	/** A store of the four lanes, in the walk's order: newest first, across the lanes. */
	function store(): PlanSummary[] {
		return [
			summary("unsigned", "rate-limiting", 1),
			summary("approved", "wave-three", 2),
			summary("unsigned", "cache-busting", 3),
			summary("approved", "semver-bump", 4),
		];
	}

	test("a lane lists its own plans and keeps the walk's order", () => {
		const rows = laneRows(store(), "unsigned");
		expect(rows.map((row) => row.title)).toEqual(["rate-limiting", "cache-busting"]);
		expect(laneRows(store(), "closed")).toEqual([]);
	});

	test("the board opens on the first lane with a row, and on `unsigned` when it holds none", () => {
		expect(firstLane(store())).toBe("unsigned");
		expect(firstLane([summary("approved", "wave-three")])).toBe("approved");
		expect(firstLane([])).toBe("unsigned");
		expect(firstLane([summary("unrecorded", "hand-written")])).toBe("unrecorded");
	});

	test("the ring wraps both ways and stays inside the four lanes", () => {
		expect(stepPlace(PLAN_PLACES, "unsigned", -1)).toBe("unrecorded");
		expect(stepPlace(PLAN_PLACES, "unrecorded", 1)).toBe("unsigned");
		expect(stepPlace(PLAN_PLACES, "approved", 2)).toBe("unrecorded");
		expect(stepPlace(PLAN_PLACES, "closed", 0)).toBe("closed");
	});

	test("every lane names itself and says what its emptiness means, once", () => {
		expect(LANES.map((lane) => placeLabel(PLAN_PLACES, lane))).toEqual([
			"Unsigned",
			"Approved",
			"Closed",
			"Unrecorded",
		]);
		const lines = LANES.map((lane) => placeEmpty(PLAN_PLACES, lane));
		expect(lines.every((line) => line.length > 0)).toBe(true);
		expect(new Set(lines).size).toBe(LANES.length);
	});

	test("the strip answers every lane's count at 100, 80 and 60 columns", () => {
		const theme = makeRecordingTheme();
		// The two count sets a person meets: this repository's store, and the machine's.
		const stores: [number, number, number, number][] = [
			[6, 105, 0, 0],
			[84, 106, 79, 473],
		];
		for (const counts of stores) {
			const rows = LANES.flatMap((state, index) =>
				Array.from({ length: counts[index] ?? 0 }, (_, at) => summary(state, `${state}-${at}`)),
			);
			for (const width of [100, 80, 60]) {
				const line =
					tabRow(
						theme,
						width,
						tabPlaces(PLAN_PLACES, (state) => laneRows(rows, state).length),
						"unsigned",
					) ?? "";
				for (const [index, state] of LANES.entries()) {
					expect(line, `${width} columns`).toContain(`${placeLabel(PLAN_PLACES, state)} ${counts[index]}`);
				}
				expect(visibleWidth(line)).toBeLessThanOrEqual(width);
			}
		}
	});

	test("at 40 columns it drops whole tabs rather than half a name, and marks the loss", () => {
		const rows = LANES.flatMap((state) => Array.from({ length: 84 }, (_, at) => summary(state, `${state}-${at}`)));
		const line =
			tabRow(
				makeRecordingTheme(),
				40,
				tabPlaces(PLAN_PLACES, (state) => laneRows(rows, state).length),
				"unsigned",
			) ?? "";
		expect(line).toContain("Unsigned 84");
		expect(line).toContain("…");
		expect(visibleWidth(line)).toBeLessThanOrEqual(40);
		// A dropped tab is absent, never clipped: every name on the line is a whole one.
		expect(line).not.toContain("Unreco");
	});

	test("carries the four places and no fact: the store's size is the rule's business", () => {
		const rows = [summary("unsigned", "a"), summary("approved", "b")];
		expect(tabPlaces(PLAN_PLACES, (state) => laneRows(rows, state).length).map((place) => place.key)).toEqual([
			...LANES,
		]);
		expect(
			tabPlaces(PLAN_PLACES, (state) => laneRows(rows, state).length).reduce((total, place) => total + place.count, 0),
		).toBe(rows.length);
		// The footprint rode this row as a fifth cell, which read as a fifth tab. A size is not a place.
		expect(
			tabRow(
				fakeTheme,
				80,
				tabPlaces(PLAN_PLACES, (state) => laneRows(rows, state).length),
				"unsigned",
			) ?? "",
		).not.toContain("kB");
	});
});
