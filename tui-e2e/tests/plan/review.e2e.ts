/**
 * The plan review screen in a real Pi terminal: consent, save, present, and the keys that answer
 * the review — approve (`a` then `y`), keep (`Esc`), exit (`x`), a typed direction (`r`), and the
 * changed-section mark on the next present. Notes belong to the browser page, not this screen.
 */

import { test } from "node:test";
import { CASE_TIMEOUT_MS, type PiSession } from "../../fixtures/pi.ts";
import { planBody, withPlan } from "../../fixtures/plan.ts";

async function enterPlan(session: PiSession, turn: number): Promise<void> {
	await session.waitText("Enter plan mode");
	await session.press("Enter");
	await session.ack(turn);
}

async function openReview(session: PiSession, prompt: string, ask = true): Promise<number> {
	const turn = await session.startPrompt(prompt);
	if (ask) {
		await session.waitText("Where do you want to review it?");
		await session.press("Enter");
	}
	await session.waitText("Plan Review");
	return turn;
}

const WRITE_STEP = {
	toolCall: {
		name: "plan",
		args: { action: "write", title: "Test plan", body: planBody() },
	},
};

test("enters with consent, saves, and approves through a then y", { timeout: CASE_TIMEOUT_MS }, async () => {
	await withPlan(
		{
			caseName: "plan-review-approve",
			turns: [
				{ prompt: "enter plan mode", steps: [{ toolCall: { name: "plan", args: { action: "enter" } } }] },
				{ prompt: "write the plan", steps: [WRITE_STEP] },
				{
					prompt: "present the plan",
					steps: [{ toolCall: { name: "plan", args: { action: "present", file: "$lastPlan" } } }],
				},
				{ prompt: "leave plan mode", steps: [{ toolCall: { name: "plan", args: { action: "exit" } } }] },
			],
		},
		async (session) => {
			const entered = await session.startPrompt("enter plan mode");
			await enterPlan(session, entered);
			await session.expectText("≡ plan");

			await session.prompt("write the plan");
			await session.expectText("Saved plan");

			const presenting = await openReview(session, "present the plan");
			await session.expectText("The change lands.");
			await session.press("a");
			await session.waitText("Approve & run the plan?");
			await session.press("y");
			await session.ack(presenting);
			await session.expectText("Plan approved");
			await session.press("ctrl+o");
			await session.expectText("The change lands.");

			await session.prompt("leave plan mode");
			await session.expectText("Not in plan mode");
		},
	);
});

test("keeps the plan on Esc and exits without a stamp on x", { timeout: CASE_TIMEOUT_MS }, async () => {
	await withPlan(
		{
			caseName: "plan-review-keep-exit",
			turns: [
				{ prompt: "enter plan mode", steps: [{ toolCall: { name: "plan", args: { action: "enter" } } }] },
				{ prompt: "write the plan", steps: [WRITE_STEP] },
				{
					prompt: "keep the plan",
					steps: [{ toolCall: { name: "plan", args: { action: "present", file: "$lastPlan" } } }],
				},
				{
					prompt: "exit plan mode from review",
					steps: [{ toolCall: { name: "plan", args: { action: "present", file: "$lastPlan" } } }],
				},
				{ prompt: "leave plan mode", steps: [{ toolCall: { name: "plan", args: { action: "exit" } } }] },
			],
		},
		async (session) => {
			const entered = await session.startPrompt("enter plan mode");
			await enterPlan(session, entered);
			await session.prompt("write the plan");

			const kept = await openReview(session, "keep the plan");
			await session.press("Escape");
			await session.ack(kept);
			await session.expectText("Plan not approved");

			const exited = await openReview(session, "exit plan mode from review", false);
			await session.press("x");
			await session.ack(exited);
			await session.expectText("Plan mode off — plan not approved");

			await session.prompt("leave plan mode");
			await session.expectText("Not in plan mode");
		},
	);
});

test("types a direction and leaves no notes surface on the review screen", { timeout: CASE_TIMEOUT_MS }, async () => {
	await withPlan(
		{
			caseName: "plan-review-refine",
			turns: [
				{ prompt: "enter plan mode", steps: [{ toolCall: { name: "plan", args: { action: "enter" } } }] },
				{ prompt: "write the plan", steps: [WRITE_STEP] },
				{
					prompt: "present the plan for a direction",
					steps: [{ toolCall: { name: "plan", args: { action: "present", file: "$lastPlan" } } }],
				},
				{
					prompt: "present the plan again",
					steps: [{ toolCall: { name: "plan", args: { action: "present", file: "$lastPlan" } } }],
				},
			],
		},
		async (session) => {
			const entered = await session.startPrompt("enter plan mode");
			await enterPlan(session, entered);
			await session.prompt("write the plan");

			const directing = await openReview(session, "present the plan for a direction");
			await session.expectText("c note", { not: true });
			await session.expectText("s send", { not: true });
			await session.press("c");
			await session.expectText("Enter add", { not: true });
			await session.press("r");
			await session.waitText("Refine the plan:");
			await session.expectText("Shift+Enter newline");
			await session.type("add a rollback");
			await session.press("Shift+Enter");
			await session.type("step and a guard");
			await session.press("Enter");
			await session.ack(directing);
			await session.expectText("Refining the plan");
			await session.expectText("add a rollback");
			await session.expectText("step and a guard");

			// The reviewed plan is remembered as terminal for this session, so the next present
			// opens the screen without asking where to review again.
			const again = await openReview(session, "present the plan again", false);
			await session.press("Escape");
			await session.ack(again);
			await session.expectText("Plan not approved");
		},
	);
});

test("marks a changed section on the next present", { timeout: CASE_TIMEOUT_MS }, async () => {
	await withPlan(
		{
			caseName: "plan-review-changed",
			turns: [
				{ prompt: "enter plan mode", steps: [{ toolCall: { name: "plan", args: { action: "enter" } } }] },
				{ prompt: "write the plan", steps: [WRITE_STEP] },
				{
					prompt: "keep the first plan",
					steps: [{ toolCall: { name: "plan", args: { action: "present", file: "$lastPlan" } } }],
				},
				{
					prompt: "revise the plan",
					steps: [
						{
							toolCall: {
								name: "plan",
								args: {
									action: "write",
									title: "Test plan",
									file: "$lastPlan",
									body: planBody({ goal: "The change lands sooner." }),
								},
							},
						},
					],
				},
				{
					prompt: "present the changed plan",
					steps: [{ toolCall: { name: "plan", args: { action: "present", file: "$lastPlan" } } }],
				},
			],
		},
		async (session) => {
			const entered = await session.startPrompt("enter plan mode");
			await enterPlan(session, entered);
			await session.prompt("write the plan");

			const first = await openReview(session, "keep the first plan");
			await session.press("Escape");
			await session.ack(first);
			await session.expectText("Plan not approved");

			await session.prompt("revise the plan");
			await session.waitText("Saved plan");

			const changed = await openReview(session, "present the changed plan", false);
			await session.waitText("1 section changed since your last review");
			await session.expectText("The change lands sooner.");
			await session.press("Escape");
			await session.ack(changed);
			await session.expectText("Plan not approved");
		},
	);
});
