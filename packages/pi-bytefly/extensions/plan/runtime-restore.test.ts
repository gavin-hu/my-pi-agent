/**
 * What a restore of the session branch gives back.
 *
 * `/resume` and a `/tree` hop both land on a branch, and the branch is the only
 * record: the mode, the tools it hid, the footer chip's plan, and the review
 * baselines the changed-section markers compare against. These cases drive
 * `restore()` over a branch fixture, so what a host hands back is what is read.
 */

import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { planCtx, planRuntimeSetup, stateEntry, writeEntry } from "../../../../test/helpers/fixtures/plan.ts";
import { toolResultEntry } from "../../../../test/helpers/entries.ts";
import { ENTER_CONSENT_TYPE, PLAN_TOOL } from "./runtime.ts";

/** The entry a granted session writes, as the writer at the bottom of `runtime.ts` spells it. */
const grantedEntry = { type: "custom", customType: ENTER_CONSENT_TYPE, data: { allow: "session" } };

describe("plan runtime — branch restore", () => {
	test("names the plan the branch last wrote, so the chip survives a resume", () => {
		const first = "/repo/.pi/plans/2026-10-08-1530-first.md";
		const second = "/repo/.pi/plans/2026-10-09-0900-second.md";
		const { runtime, ctx, statusCalls } = planRuntimeSetup({
			branch: [stateEntry(true), writeEntry(first), writeEntry(second)],
		});

		runtime.restore(ctx);

		expect(runtime.lastPlanPath()).toBe(resolve(second));
		expect(String(statusCalls.at(-1)?.text)).toBe(`${GLYPHS.plan} plan · 2026-10-09-0900-second`);
	});

	test("leaves the chip bare on a branch that wrote no plan", () => {
		const { runtime, ctx, statusCalls } = planRuntimeSetup({ branch: [stateEntry(true)] });

		runtime.restore(ctx);

		expect(runtime.lastPlanPath()).toBeUndefined();
		expect(String(statusCalls.at(-1)?.text)).toBe(`${GLYPHS.plan} plan`);
	});

	test("names no plan from a rejected write or another action's result", () => {
		const written = "/repo/.pi/plans/2026-10-08-1530-first.md";
		const { runtime, ctx } = planRuntimeSetup({
			branch: [
				stateEntry(true),
				writeEntry(written),
				toolResultEntry(PLAN_TOOL, { action: "write", path: "/repo/.pi/plans/rejected.md", error: "no title" }),
				toolResultEntry(PLAN_TOOL, { action: "present", approved: false, plan: "# Plan", planPath: "/repo/other.md" }),
			],
		});

		runtime.restore(ctx);

		expect(runtime.lastPlanPath()).toBe(resolve(written));
	});

	test("leaves the chip bare when the only write on the branch was rejected", () => {
		const { runtime, ctx, statusCalls } = planRuntimeSetup({
			branch: [
				stateEntry(true),
				toolResultEntry(PLAN_TOOL, { action: "write", path: "/repo/.pi/plans/rejected.md", error: "no title" }),
			],
		});

		runtime.restore(ctx);

		expect(runtime.lastPlanPath()).toBeUndefined();
		expect(String(statusCalls.at(-1)?.text)).toBe(`${GLYPHS.plan} plan`);
	});

	test("restores the hidden tools of the branch it left plan mode on", () => {
		const { runtime, ctx, activeTools, pi } = planRuntimeSetup({ active: ["read", "write", "edit"] });
		runtime.enable(ctx); // removed = [write, edit]

		// A `/tree` navigation: the host resets the active set to the target
		// branch's declared tools before emitting `session_tree`.
		pi.setActiveTools(["read", "grep", "job"]);
		const treeCtx = planCtx({ branch: [stateEntry(true, ["write", "edit", "job"])] }).ctx;
		runtime.restore(treeCtx);
		runtime.disable(treeCtx);

		const active = activeTools();
		expect(active).toContain("write");
		expect(active).toContain("edit");
		expect(active).toContain("job");
	});

	test("a plan-off branch restore does not re-add the previous branch's hidden tools", () => {
		const { runtime, ctx, activeTools, pi } = planRuntimeSetup({ active: ["read", "write", "edit"] });
		runtime.enable(ctx);

		// The host restores a base set without write/edit; plan mode was off there.
		pi.setActiveTools(["read", "grep"]);
		const offCtx = planCtx({ branch: [stateEntry(false)] }).ctx;
		runtime.restore(offCtx);

		expect(activeTools()).not.toContain("write");
		expect(activeTools()).toContain("grep");
	});
});

describe("plan runtime — the session's entry grant", () => {
	test("replays a grant the branch carries, so a resume does not ask again", () => {
		const { runtime, ctx } = planRuntimeSetup({ branch: [grantedEntry] });

		runtime.restore(ctx);

		expect(runtime.enterAllowed()).toBe(true);
		expect(runtime.isEnabled()).toBe(false);
	});

	test("a `/tree` hop that lands before the grant asks again", () => {
		const { runtime, ctx } = planRuntimeSetup({ branch: [stateEntry(true), grantedEntry] });
		runtime.restore(ctx);
		expect(runtime.enterAllowed()).toBe(true);

		// The hop's branch stops at the mode entry: the grant is after it, so it is not this branch's.
		runtime.restore(planCtx({ branch: [stateEntry(true)] }).ctx);

		expect(runtime.enterAllowed()).toBe(false);
	});

	test("a branch with no entry, and one with a word this build never wrote, both read as unasked", () => {
		const { runtime, ctx } = planRuntimeSetup({ branch: [stateEntry(true)] });
		runtime.restore(ctx);
		expect(runtime.enterAllowed()).toBe(false);

		const forged = { type: "custom", customType: ENTER_CONSENT_TYPE, data: { allow: "forever" } };
		runtime.restore(planCtx({ branch: [forged] }).ctx);
		expect(runtime.enterAllowed()).toBe(false);
	});
});

describe("plan runtime — the seat is no mode", () => {
	/**
	 * A `lead-mode` entry: what an older build wrote on a seated session's branch. It is read by
	 * nothing now (#1133) — the office is a lease in the store — so a resumed transcript that still
	 * carries one enters plan exactly as a fresh one does, and no branch can refuse the mode.
	 */
	const leadEntry = (enabled = true): unknown => ({
		type: "custom",
		customType: "lead-mode",
		data: { enabled },
	});

	test("enters on a branch whose old lead entry says the seat was held", () => {
		const { runtime, activeTools } = planRuntimeSetup();
		const legacy = planCtx({ branch: [leadEntry()] });

		expect(runtime.enable(legacy.ctx)).toBeUndefined();
		expect(runtime.isEnabled()).toBe(true);
		expect(activeTools()).not.toContain("write");
	});

	test("enters and leaves on an empty branch", () => {
		const { runtime, ctx, activeTools } = planRuntimeSetup();

		expect(runtime.toggle(ctx)).toBe(true);
		expect(activeTools()).not.toContain("write");
		expect(runtime.toggle(ctx)).toBe(false);
		expect(activeTools()).toContain("write");
	});
});
