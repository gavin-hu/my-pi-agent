/**
 * The plan review screen in a headless `pi-tui` frame: consent, save, present, and the keys that
 * answer the review — approve (`a` then `y`), keep (`Esc`), exit (`x`), a sent note (`c`/Enter/`s`),
 * a typed direction (`r`), and the changed-section mark on the next present.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { PLAN_ENTER_ONCE } from "@gavin-hu/pi-bytefly/lib/host/mode-entry.ts";
import { openTuiPlan, planBody, type TuiPlanFixture } from "../../fixtures/plan.ts";
import type { ToolExchange } from "../../harness/host.ts";

interface PlanDetailsView {
	path?: string;
	answer?: string;
	signed?: boolean;
	refinement?: string;
}

function detailsOf(exchange: ToolExchange): PlanDetailsView {
	return exchange.result.details as PlanDetailsView;
}

function pathOf(exchange: ToolExchange): string {
	const path = detailsOf(exchange).path;
	if (path === undefined) throw new Error(`the plan write answered no path: ${exchange.text}`);
	return path;
}

describe("the terminal plan review", () => {
	let fixture: TuiPlanFixture;

	beforeEach(async () => {
		fixture = await openTuiPlan();
	});

	afterEach(async () => {
		await fixture?.close();
	});

	test("enters with consent, saves, and approves through a then y", async () => {
		const { host, plan } = fixture;
		host.setSelect(PLAN_ENTER_ONCE);
		const entered = await plan.enter();
		expect(entered.text).toContain("You are now in plan mode");

		const written = await plan.write("Test plan", planBody());
		expect(written.text).toContain("Wrote the plan to");
		const path = pathOf(written);

		const pending = plan.startPresent(path);
		await plan.waitFor("Plan Review");
		expect(plan.text()).toContain("The change lands.");
		plan.press("a");
		await plan.waitFor("Approve & run the plan?");
		plan.press("y");
		const approved = await pending.settle();

		expect(detailsOf(approved)).toMatchObject({ action: "present", answer: "approved", signed: true });
		expect(approved.text).toContain("Plan approved");
		expect(approved.text).toContain("The change lands.");

		const executed = host.executeToolCalls.map((call) => call.name);
		expect(executed).toContain("todo");
		expect(executed).toContain("goal");
		const goalCall = host.executeToolCalls.find((call) => call.name === "goal");
		expect(goalCall?.args.objective).toBe("The change lands.");
		const todoCall = host.executeToolCalls.find((call) => call.name === "todo");
		expect(JSON.stringify(todoCall?.args)).toContain("Do the first thing");

		const exit = await plan.call({ action: "exit" });
		expect(exit.text).toContain("Not in plan mode");
	});

	test("keeps the plan on Esc and exits without a stamp on x", async () => {
		const { host, plan } = fixture;
		host.setSelect(PLAN_ENTER_ONCE);
		await plan.enter();
		const path = pathOf(await plan.write("Test plan", planBody()));

		const kept = plan.startPresent(path);
		await plan.waitFor("Plan Review");
		plan.press("\x1b");
		const keptExchange = await kept.settle();
		expect(detailsOf(keptExchange)).toMatchObject({ action: "present", answer: "kept" });
		expect(keptExchange.text).toContain("Stay in plan mode");

		const exited = plan.startPresent(path);
		await plan.waitFor("Plan Review");
		plan.press("x");
		const exitedExchange = await exited.settle();
		expect(detailsOf(exitedExchange)).toMatchObject({ action: "present", answer: "cancelled" });
		expect(exitedExchange.text).toContain("Plan mode is off");

		const leave = await plan.call({ action: "exit" });
		expect(leave.text).toContain("Not in plan mode");
	});

	test("sends a note as a refinement and types a direction", async () => {
		const { host, plan } = fixture;
		host.setSelect(PLAN_ENTER_ONCE);
		await plan.enter();
		const path = pathOf(await plan.write("Test plan", planBody()));

		const noting = plan.startPresent(path);
		await plan.waitFor("Plan Review");
		plan.press("c");
		await plan.waitFor("Enter add");
		plan.type("tighten the steps");
		plan.press("\r");
		plan.press("G");
		await plan.waitFor("tighten the steps");
		expect(plan.text()).toContain("NOTES");
		plan.press("s");
		const noted = await noting.settle();
		expect(detailsOf(noted)).toMatchObject({ action: "present", answer: "refined" });
		expect(detailsOf(noted).refinement).toContain("tighten the steps");

		const directing = plan.startPresent(path);
		await plan.waitFor("Plan Review");
		plan.press("r");
		await plan.waitFor("Refine the plan:");
		plan.type("add a rollback step");
		plan.press("\r");
		const directed = await directing.settle();
		expect(detailsOf(directed)).toMatchObject({ action: "present", answer: "refined" });
		expect(detailsOf(directed).refinement).toContain("add a rollback step");
	});

	test("marks a changed section on the next present", async () => {
		const { host, plan } = fixture;
		host.setSelect(PLAN_ENTER_ONCE);
		await plan.enter();
		const path = pathOf(await plan.write("Test plan", planBody()));

		const first = plan.startPresent(path);
		await plan.waitFor("Plan Review");
		plan.press("\x1b");
		const firstExchange = await first.settle();
		expect(detailsOf(firstExchange)).toMatchObject({ action: "present", answer: "kept" });

		await plan.write("Test plan", planBody({ goal: "The change lands sooner." }), path);
		const changed = plan.startPresent(path);
		await plan.waitFor(/1 section changed since your last review/);
		expect(plan.text()).toContain("The change lands sooner.");
		plan.press("\x1b");
		const changedExchange = await changed.settle();
		expect(detailsOf(changedExchange)).toMatchObject({ action: "present", answer: "kept" });
	});
});
