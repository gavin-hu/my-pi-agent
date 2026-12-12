/**
 * The one write: what it appends, what it shows, and the order of the two.
 *
 * A writer that only updated the runtime would leave the branch behind, and the branch is
 * what `/resume` and `/tree` read — so the envelope and the order are the whole contract
 * here, and both are cheaper to prove against a double than through a tool call.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { Goal } from "@gavin-hu/pi-bytefly/lib/record/goal/record.ts";
import { recordGoal } from "./record.ts";
import type { GoalRuntime } from "./runtime.ts";

const GOAL: Goal = { objective: "ship the parser", status: "active" };

/** One appended payload, as the fake pi records it. */
interface Appended {
	customType: string;
	data?: unknown;
}

/** A runtime double: the writer only ever calls `setGoal`, so that is all it declares. */
function fakeRuntime(order: string[], seen: Array<Goal | null>): Pick<GoalRuntime, "setGoal"> {
	return {
		setGoal: (goal) => {
			order.push("setGoal");
			seen.push(goal);
		},
	};
}

/** A pi double: the writer only ever appends, so that is all it declares. */
function fakePi(order: string[], appended: Appended[]): Pick<ExtensionAPI, "appendEntry"> {
	return {
		appendEntry: (customType, data) => {
			order.push("appendEntry");
			appended.push({ customType, data });
		},
	};
}

describe("recordGoal", () => {
	test("appends the goal's envelope, then syncs the rail", () => {
		const order: string[] = [];
		const appended: Appended[] = [];
		const seen: Array<Goal | null> = [];

		recordGoal(fakePi(order, appended), fakeRuntime(order, seen), GOAL);

		expect(appended).toEqual([{ customType: "goal", data: { goal: GOAL } }]);
		expect(seen).toEqual([GOAL]);
		// The rail must never show a goal the branch does not hold.
		expect(order).toEqual(["appendEntry", "setGoal"]);
	});

	test("records a clear as a null goal", () => {
		const order: string[] = [];
		const appended: Appended[] = [];
		const seen: Array<Goal | null> = [];

		recordGoal(fakePi(order, appended), fakeRuntime(order, seen), null);

		expect(appended).toEqual([{ customType: "goal", data: { goal: null } }]);
		expect(seen).toEqual([null]);
	});
});
