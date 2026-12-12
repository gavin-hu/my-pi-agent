/**
 * The `/jobs` board's lanes: the partition, the strip, and the ring `Tab` walks.
 *
 * The screen that draws them is `jobs-screen.test.ts`'s; this is the pure half, and it is its own
 * suite so the screen's stays under the size bar. Records come from the shared job fixture, whose
 * default is another session's job — every case here that is about this session's work says so.
 */

import { describe, expect, test } from "bun:test";
import { jobRecord } from "../../../../../test/helpers/fixtures/job.ts";
import { JOB_LANES, JOB_PLACES, firstLane, jobLane, laneRows } from "./lanes.ts";
import { placeEmpty, placeLabel, stepPlace, tabPlaces } from "@gavin-hu/pi-bytefly/lib/surface/tui/strip.ts";

describe("the board's lanes", () => {
	test("every record lands in exactly one lane, and the counts sum to the store", () => {
		const jobs = [
			jobRecord({ id: "peer" }),
			jobRecord({ id: "mine", sessionId: "me" }),
			jobRecord({ id: "done", sessionId: "me", status: "exited", exitCode: 0, seen: true }),
			jobRecord({ id: "owed", sessionId: "me", status: "failed", exitCode: 1, seen: false }),
			jobRecord({ id: "orphan", held: true, status: "failed", exitCode: 1 }),
		];
		expect(jobs.map((job) => jobLane(job, "me"))).toEqual(["others", "running", "settled", "needs", "needs"]);
		const counted = JOB_LANES.reduce((total, lane) => total + laneRows(jobs, lane, "me").length, 0);
		expect(counted).toBe(jobs.length);
	});

	test("a held job is owed whoever owns it, and an untold outcome only by its own session", () => {
		// The orphan is nobody's: whoever reads it may take it, and nobody was told.
		expect(jobLane(jobRecord({ held: true, sessionId: "gone", status: "failed", seen: false }), "me")).toBe("needs");
		// A peer's own outcome is that session's to be told, so it is not this reader's debt.
		expect(jobLane(jobRecord({ sessionId: "peer", status: "failed", seen: false }), "me")).toBe("others");
		// This session's own running job is a state, not a debt, whatever `seen` says.
		expect(jobLane(jobRecord({ sessionId: "me", status: "running", seen: false }), "me")).toBe("running");
	});

	test("the board opens on the first lane with a row, and Tab rings all four", () => {
		expect(firstLane([jobRecord({ sessionId: "me", status: "exited", exitCode: 0, seen: true })], "me")).toBe(
			"settled",
		);
		expect(firstLane([jobRecord()], "me")).toBe("others");
		// An empty store still opens somewhere: the lane whose empty line says how to start one.
		expect(firstLane([], "me")).toBe("needs");
		expect(JOB_LANES.map((_, at) => stepPlace(JOB_PLACES, "needs", at))).toEqual([...JOB_LANES]);
		expect(stepPlace(JOB_PLACES, "others", 1)).toBe("needs");
		expect(stepPlace(JOB_PLACES, "needs", -1)).toBe("others");
	});

	test("the strip gives one place per lane, at every count including zero", () => {
		// A lane is a place whether or not it holds a row: the strip is the map of what `Tab` reaches,
		// and a store with nothing in it has the same four lanes as a full one.
		const jobs = [jobRecord({ sessionId: "me", status: "failed", seen: false }), jobRecord({ id: "j2" })];
		expect(tabPlaces(JOB_PLACES, (lane) => laneRows(jobs, lane, "me").length)).toEqual([
			{ key: "needs", label: "Needs you", count: 1 },
			{ key: "running", label: "Running", count: 0 },
			{ key: "settled", label: "Settled", count: 0 },
			{ key: "others", label: "Others", count: 1 },
		]);
		// An empty store is four zeroes, not four missing cells.
		expect(tabPlaces(JOB_PLACES, (lane) => laneRows([], lane, "me").length).map((place) => place.count)).toEqual([
			0, 0, 0, 0,
		]);
	});

	test("a lane names itself, and says what an empty one means", () => {
		for (const lane of JOB_LANES) {
			expect(placeLabel(JOB_PLACES, lane).length).toBeGreaterThan(0);
			expect(placeEmpty(JOB_PLACES, lane).length).toBeGreaterThan(0);
		}
	});
});
