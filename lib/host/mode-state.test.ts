/**
 * Plan mode as the branch carries it: the one flag a mode writes, and what a replay of untrusted
 * entries may read from it.
 *
 * The cases are about which write counts and what a malformed entry does — nothing, rather than
 * wiping a valid value. There is one mode since #1133: the seat was the second, and it is a lease in
 * the store now, so a branch entry can no longer say anything about who leads.
 */

import { describe, expect, test } from "bun:test";
import { isPlanModeEnabled, lastModeState, modeOf, PLAN_MODE_ENTRY_TYPE } from "./mode-state.ts";

// --- The plan-mode flag -----------------------------------------------------

describe("isPlanModeEnabled", () => {
	/** One persisted plan-mode state entry. */
	function state(enabled: unknown): unknown {
		return { type: "custom", customType: PLAN_MODE_ENTRY_TYPE, data: { enabled } };
	}

	test("is off for an empty or unrelated branch", () => {
		expect(isPlanModeEnabled([])).toBe(false);
		expect(
			isPlanModeEnabled([
				{ type: "message", id: "e1" },
				{ type: "custom", customType: "goal", data: { enabled: true } },
			]),
		).toBe(false);
	});

	test("follows the last valid entry on the branch", () => {
		expect(isPlanModeEnabled([state(true)])).toBe(true);
		expect(isPlanModeEnabled([state(true), state(false)])).toBe(false);
		expect(isPlanModeEnabled([state(false), state(true)])).toBe(true);
	});

	test("skips malformed entries instead of reading them as off", () => {
		expect(isPlanModeEnabled([state(true), state("yes")])).toBe(true);
		expect(isPlanModeEnabled([state(true), { type: "custom", customType: PLAN_MODE_ENTRY_TYPE, data: null }])).toBe(
			true,
		);
		expect(isPlanModeEnabled([state(true), { type: "custom", customType: PLAN_MODE_ENTRY_TYPE, data: {} }])).toBe(true);
		expect(isPlanModeEnabled([state(true), null, "nonsense"])).toBe(true);
	});
});

// --- The session mode -------------------------------------------------------

describe("lastModeState", () => {
	/** One persisted plan entry. */
	function entry(entryType: string, enabled: unknown, removed?: unknown): unknown {
		const data: Record<string, unknown> = { enabled };
		if (removed !== undefined) data.removed = removed;
		return { type: "custom", customType: entryType, data };
	}
	const plan = (enabled: unknown, removed?: unknown): unknown => entry(PLAN_MODE_ENTRY_TYPE, enabled, removed);

	test("is auto for an empty or unrelated branch", () => {
		expect(modeOf([])).toBe("auto");
		expect(lastModeState([{ type: "custom", customType: "goal", data: { enabled: true } }])).toEqual({ mode: "auto" });
	});

	// The last valid plan entry wins, so a write that turns the mode off is the mode off.
	test("follows the last plan entry, and skips one it cannot read", () => {
		expect(modeOf([plan(true), plan(false)])).toBe("auto");
		expect(modeOf([plan(false), plan(true)])).toBe("plan");
		expect(modeOf([plan(true), plan("yes")])).toBe("plan");
	});

	test("carries the tool set a plan entry hid, and only names a string it hid", () => {
		expect(lastModeState([plan(true, ["edit", "write"])])).toEqual({ mode: "plan", removed: ["edit", "write"] });
		expect(lastModeState([plan(true, ["edit", 3, null])])).toEqual({ mode: "plan", removed: ["edit"] });
		expect(lastModeState([plan(true, [])])).toEqual({ mode: "plan", removed: [] });
	});
});
