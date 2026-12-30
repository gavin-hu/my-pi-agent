/**
 * The `/plans` store screen in a real Pi terminal: the lane list, Enter into a read-only view with
 * no signing keys, Esc back to the list, and `d` deleting only after its y/N confirm.
 */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { CASE_TIMEOUT_MS } from "../../fixtures/pi.ts";
import { planBody, withPlan } from "../../fixtures/plan.ts";

test("opens the lane list, reads a plan without signing keys, and deletes only after its confirm", {
	timeout: CASE_TIMEOUT_MS,
}, async () => {
	await withPlan(
		{
			caseName: "plans-store",
			turns: [
				{
					prompt: "enter plan mode",
					steps: [{ toolCall: { name: "plan", args: { action: "enter" } } }],
				},
				{
					prompt: "write the alpha plan",
					steps: [
						{
							toolCall: {
								name: "plan",
								args: { action: "write", title: "Alpha plan", body: planBody({ title: "Alpha plan" }) },
							},
						},
					],
				},
				{
					prompt: "leave plan mode",
					steps: [{ toolCall: { name: "plan", args: { action: "exit" } } }],
				},
			],
		},
		async (session) => {
			const entered = await session.startPrompt("enter plan mode");
			await session.waitText("Enter plan mode");
			await session.press("Enter");
			await session.ack(entered);

			await session.prompt("write the alpha plan");
			await session.waitText("Saved plan");
			const path = session.state.vars().lastPlan;
			assert.equal(typeof path, "string");
			if (typeof path !== "string") throw new Error("the plan write recorded no path");

			await session.prompt("leave plan mode");
			assert.equal(existsSync(path), true);

			await session.command("/plans");
			await session.waitText("Plans · Unsigned");
			await session.expectText("Alpha plan");

			await session.press("Enter");
			await session.waitText("Where do you want to view it?");
			await session.press("Enter");
			await session.waitText("Plan · alpha-plan");
			await session.expectText("The change lands.");
			await session.expectText("Esc back");
			await session.expectText("w browser");
			await session.expectText("a approve", { not: true });
			await session.expectText("r refine", { not: true });
			await session.expectText("x exit plan", { not: true });
			await session.press("a");
			await session.expectText("Plan · alpha-plan");

			await session.press("Escape");
			await session.waitText("Plans · Unsigned");
			await session.expectText("Alpha plan");

			// `v` asks for the view surface again, then the list returns; the remembered terminal
			// surface lets the next Enter skip the question.
			await session.press("v");
			await session.waitText("Where do you want to view it?");
			await session.press("Enter");
			await session.waitText("Plans · Unsigned");
			await session.press("Enter");
			await session.waitText("Plan · alpha-plan");
			await session.press("Escape");
			await session.waitText("Plans · Unsigned");

			await session.press("d");
			await session.waitText("? y/N");
			await session.expectText("Delete ");
			await session.press("n");
			assert.equal(existsSync(path), true);
			await session.expectText("Alpha plan");

			await session.press("d");
			await session.waitText("? y/N");
			await session.press("y");
			await session.waitText("No plans yet");
			assert.equal(existsSync(path), false);

			await session.press("Escape");
		},
	);
});
