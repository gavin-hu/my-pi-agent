/**
 * The goal session, written and read back: one funnel, one branch.
 *
 * The five suites beside this one are module suites — they call `registerTools`, or
 * `createGoalRuntime`, or read `lastGoal` directly. This one crosses the boundary the host
 * crosses: `goal(pi)`, a tool call, the branch it writes, and a second session over that
 * branch. What it can assert that none of them can is the repo's own invariant — state that
 * must survive `/resume` lives in a custom entry and is rebuilt from the branch — because the
 * branch here is the array the extension appended to, not a fixture the suite typed.
 *
 * The imports are the rule: the factory, the tool name from `lib/`, the entry type from
 * `lib/`, and the kernel. Nothing else from `extensions/goal/`, so a failure here names a
 * behaviour rather than an internal function.
 */

import { describe, expect, test } from "bun:test";
import { GOAL_ENTRY_TYPE } from "@gavin-hu/pi-bytefly/lib/record/goal/record.ts";
import { GOAL_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { lastWidget } from "../../../../test/helpers/entries.ts";
import { fakeTheme, fakeTui, screenText } from "../../../../test/helpers/fakes.ts";
import { openSession, type Session } from "../../../../test/kernel/session.ts";
import goal from "./index.ts";

/** The rail as a reader sees it, or `undefined` when the session draws none. */
function railOf(view: Session): string | undefined {
	const content = lastWidget(view.record.widgetCalls);
	if (content === undefined) return undefined;
	if (typeof content !== "function") throw new Error("the goal rail is a widget factory");
	const component = content(fakeTui(24), fakeTheme) as Parameters<typeof screenText>[0];
	return screenText(component, 80);
}

/** The goal a branch entry records, or `undefined` for an entry that records none. */
function goalIn(entry: { data?: unknown }): unknown {
	const data = entry.data as { goal?: unknown } | undefined;
	return data?.goal;
}

const ACTIVE = { objective: "ship it", status: "active" };

describe("goal through one session", () => {
	test("a set writes one goal entry and answers with the goal it recorded", async () => {
		const view = await openSession(goal);

		const result = await view.call(GOAL_TOOL, { objective: "ship it" });

		expect(result.details).toEqual({ goal: ACTIVE, action: "set" });
		expect(view.entries).toHaveLength(1);
		expect(view.entries[0]?.customType).toBe(GOAL_ENTRY_TYPE);
		expect(goalIn(view.entries[0] ?? {})).toEqual(ACTIVE);
		expect(railOf(view)).toContain("ship it");
	});

	test("a session restarted over that branch shows the same goal and the same rail", async () => {
		const live = await openSession(goal);
		await live.call(GOAL_TOOL, { objective: "ship it" });

		// The revived session never saw the call: the branch is its only route to "ship it".
		const revived = await live.restart();
		await revived.command("goal", "");

		expect(railOf(revived)).toBe(railOf(live));
		expect(revived.record.notifications.at(-1)).toBe("Goal (active): ship it");
	});

	test("an entry written from outside is read back by the same session on /tree", async () => {
		const view = await openSession(goal);
		expect(railOf(view)).toBeUndefined();

		// The way a branch gains a goal the runtime never wrote: a peer session's entry, or a
		// `/tree` step onto a branch that holds one. Nothing syncs the runtime, so the rail can
		// only come from folding the branch this same session reads.
		await view.pi.appendEntry(GOAL_ENTRY_TYPE, { goal: ACTIVE });
		await view.emit("session_tree", {});

		expect(railOf(view)).toContain("ship it");
	});

	test("a sibling session shares nothing with it", async () => {
		const live = await openSession(goal);
		await live.call(GOAL_TOOL, { objective: "ship it" });

		// Same factory, its own empty branch. Anything readable here came from module state,
		// which is the leak the branch-as-the-only-channel rule exists to forbid.
		const sibling = await openSession(goal);

		expect(sibling.entries).toEqual([]);
		expect(railOf(sibling)).toBeUndefined();
		expect(railOf(live)).toContain("ship it");
	});

	test("a refused call carries the previous goal and writes no entry", async () => {
		const view = await openSession(goal);
		await view.call(GOAL_TOOL, { objective: "ship it" });

		// A blank objective with `done` is a shape the schema allows and the record refuses, so
		// the refusal is the tool's own — the host's schema check is the kernel's, not this.
		const refused = await view.call(GOAL_TOOL, { objective: "", status: "done" });

		expect(refused.isError).toBe(true);
		expect((refused.details as { goal?: unknown }).goal).toEqual(ACTIVE);
		expect(view.entries).toHaveLength(1);
		expect(railOf(view)).toContain("ship it");
	});

	test("a clear is the branch's fact: a third session draws no rail", async () => {
		const live = await openSession(goal);
		await live.call(GOAL_TOOL, { objective: "ship it" });
		await live.call(GOAL_TOOL, { objective: "" });

		expect(goalIn(live.entries.at(-1) ?? {})).toBeNull();

		const revived = await live.restart();
		await revived.command("goal", "");

		expect(railOf(revived)).toBeUndefined();
		expect(revived.record.notifications.at(-1)).not.toContain("Goal (active)");
	});

	test("a session that ended clears the rail, refuses a call, and still replays", async () => {
		const live = await openSession(goal);
		await live.call(GOAL_TOOL, { objective: "ship it" });
		const rail = railOf(live);

		await live.shutdown();

		expect(live.closed).toBe(true);
		expect(railOf(live)).toBeUndefined();
		// Acting on a session that is gone is refused rather than quietly allowed...
		await expect(live.call(GOAL_TOOL, { objective: "again" })).rejects.toThrow(/shut down/);

		// ...and the end of a session is not the loss of its record: the next one reads the branch.
		const revived = await live.restart();
		expect(railOf(revived)).toBe(rail);
	});

	test("a print session draws no rail and answers through the notice", async () => {
		const view = await openSession(goal, { mode: "print" });

		// Written first: in `tui` this call installs the rail, so the absence below is about the mode
		// and not about a session that never had a goal.
		await view.call(GOAL_TOOL, { objective: "ship it" });
		await view.command("goal", "");

		// Two questions, the second strictly stronger: nothing to draw, and nothing was ever set.
		expect(lastWidget(view.record.widgetCalls)).toBeUndefined();
		expect(view.record.widgetCalls).toEqual([]);
		expect(view.record.notifications.at(-1)).toBe("Goal (active): ship it");
	});
});
