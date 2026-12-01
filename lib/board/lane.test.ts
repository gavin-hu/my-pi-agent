/**
 * The lane table: the words every surface prints, the ownership and terminal rules
 * `isCard` and the lifecycle read, and the transition matrix the tool generates from.
 *
 * A lane table is only worth having if the surfaces cannot spell a lane a second way, so
 * what is pinned here is the table's shape — one rule per lane, one route per pair, and no
 * route back into the pool or out of `done`.
 */

import { describe, expect, test } from "bun:test";
import type { Card } from "./card.ts";
import { isLane, LANES } from "./lane.ts";
import {
	LANE_RULES,
	laneIndex,
	movableLanes,
	targetsFrom,
	transitionOf,
	TRANSITIONS,
	workStartedAt,
} from "../workflow/transitions.ts";

describe("the lane table", () => {
	test("is the five lanes, in the order every surface reads them", () => {
		expect([...LANES]).toEqual(["backlog", "plan", "execute", "blocked", "done"]);
		expect(laneIndex("backlog")).toBe(0);
		expect(laneIndex("done")).toBe(4);
	});

	test("gives every lane a word, an empty word, and a role", () => {
		for (const lane of LANES) {
			const rule = LANE_RULES[lane];
			expect(rule.label, lane).not.toBe("");
			expect(rule.empty, lane).not.toBe("");
			expect(["muted", "warn", "accent", "danger", "success"]).toContain(rule.role);
		}
	});

	test("has one ownerless lane and one terminal one, which is what the card invariant reads", () => {
		expect(LANES.filter((lane) => LANE_RULES[lane].ownerless)).toEqual(["backlog"]);
		expect(LANES.filter((lane) => LANE_RULES[lane].terminal)).toEqual(["done"]);
		expect(LANES.filter((lane) => LANE_RULES[lane].pulled)).toEqual(["plan", "execute"]);
	});

	test("recognizes a lane, and refuses anything else", () => {
		expect(isLane("execute")).toBe(true);
		expect(isLane("doing")).toBe(false);
		expect(isLane(4)).toBe(false);
		expect(isLane(undefined)).toBe(false);
	});
});

describe("the transitions", () => {
	test("is the flow, and nothing else", () => {
		expect(TRANSITIONS.map((transition) => `${transition.from}->${transition.to}`)).toEqual([
			"backlog->plan",
			"plan->execute",
			"plan->blocked",
			"execute->plan",
			"execute->blocked",
			"execute->done",
			"blocked->plan",
			"blocked->execute",
		]);
	});

	test("carries the gates each route needs, and the same ones at both doors into execute", () => {
		expect(transitionOf("plan", "execute")?.needs).toEqual(["waiting", "contract", "artifact", "approval"]);
		expect(transitionOf("blocked", "execute")?.needs).toEqual(transitionOf("plan", "execute")?.needs);
		expect(transitionOf("execute", "done")?.needs).toEqual(["waiting", "review", "landing", "artifact"]);
		expect(transitionOf("plan", "blocked")?.needs).toEqual(["blocker"]);
		// The dependency gate is the pull's and `execute`'s, not planning's: the wait is read
		// against the contract, so a blocked card comes back to `plan` with one unfinished.
		expect(transitionOf("blocked", "plan")?.needs).toEqual([]);
		expect(transitionOf("execute", "plan")?.needs).toEqual([]);
	});

	test("offers no route into the pool and none out of done", () => {
		for (const lane of LANES) expect(transitionOf(lane, "backlog"), lane).toBeUndefined();
		for (const lane of LANES) expect(transitionOf("done", lane), lane).toBeUndefined();
		expect(targetsFrom("backlog")).toEqual(["plan"]);
		expect(targetsFrom("blocked")).toEqual(["plan", "execute"]);
		expect(targetsFrom("done")).toEqual([]);
	});

	test("names the lanes a tool accepts: everything but the pool", () => {
		expect(movableLanes()).toEqual(["plan", "execute", "blocked", "done"]);
	});
});

describe("when the card's work began", () => {
	test("answers the first entry into execute, not the latest", () => {
		// The reclaim shape: the card worked, was put back, and came back to `execute` afterwards. Its
		// lane age is the later entry; the work began at the first one, which is the window a landing
		// has to sit inside.
		const card: Pick<Card, "log" | "createdAt"> = {
			createdAt: 1_000,
			log: [
				{ lane: "backlog", by: "lead", at: 2_000 },
				{ lane: "plan", by: "lead", at: 3_000 },
				{ lane: "execute", by: "lead", at: 4_000 },
				{ lane: "backlog", by: "lead", at: 5_000 },
				{ lane: "execute", by: "lead", at: 6_000 },
			],
		};
		expect(workStartedAt(card)).toBe(4_000);
	});

	test("falls back to creation for a card that never worked, and for one whose first entry dropped off", () => {
		// The log is capped and drops its oldest lines first, so the fallback is live: creation is
		// earlier than any landing, which keeps the window wide rather than narrowing it.
		expect(workStartedAt({ createdAt: 1_000, log: [{ lane: "plan", by: "lead", at: 2_000 }] })).toBe(1_000);
		expect(workStartedAt({ createdAt: 1_000 })).toBe(1_000);
	});
});
