/**
 * The `/plans` store screen in a headless `pi-tui` frame: the lane list, Enter into a read-only
 * view with no signing keys, Esc back to the list, and `d` deleting only after its y/N confirm.
 */

import { existsSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { PLAN_ENTER_ONCE } from "@gavin-hu/pi-bytefly/lib/host/mode-entry.ts";
import { openTuiPlan, planBody, type TuiPlanFixture } from "../../fixtures/plan.ts";
import type { ToolExchange } from "../../harness/host.ts";

function pathOf(exchange: ToolExchange): string {
	const details = exchange.result.details as { path?: string };
	if (details.path === undefined) throw new Error(`the plan write answered no path: ${exchange.text}`);
	return details.path;
}

describe("the terminal plans store", () => {
	let fixture: TuiPlanFixture;

	beforeEach(async () => {
		fixture = await openTuiPlan();
	});

	afterEach(async () => {
		await fixture?.close();
	});

	test("opens the lane list, reads a plan without signing keys, and deletes only after its confirm", async () => {
		const { host, plan } = fixture;
		host.setSelect(PLAN_ENTER_ONCE);
		await plan.enter();
		const written = await plan.write("Alpha plan", planBody({ title: "Alpha plan" }));
		const path = pathOf(written);
		await plan.exit();
		expect(existsSync(path)).toBe(true);

		const running = plan.startCommand("plans");
		await plan.waitFor("Plans · Unsigned");
		expect(plan.text()).toContain("Alpha plan");

		plan.press("\r");
		await plan.waitFor("Plan · alpha-plan");
		expect(plan.text()).toContain("Alpha plan");
		expect(plan.text()).toContain("The change lands.");
		expect(plan.text()).toContain("Esc back");
		expect(plan.text()).toContain("w browser");
		expect(plan.text()).not.toContain("a approve");
		expect(plan.text()).not.toContain("r refine");
		expect(plan.text()).not.toContain("x exit plan");
		plan.press("a");
		expect(plan.text()).toContain("Plan · alpha-plan");

		plan.press("\x1b");
		await plan.waitFor("Plans · Unsigned");
		expect(plan.text()).toContain("Alpha plan");

		plan.press("d");
		await plan.waitFor("? y/N");
		expect(plan.text()).toContain("Delete ");
		plan.press("n");
		expect(existsSync(path)).toBe(true);
		expect(plan.text()).toContain("Alpha plan");

		plan.press("d");
		await plan.waitFor("? y/N");
		plan.press("y");
		await plan.waitFor("No plans yet");
		expect(existsSync(path)).toBe(false);

		plan.press("\x1b");
		await running;
	});
});
