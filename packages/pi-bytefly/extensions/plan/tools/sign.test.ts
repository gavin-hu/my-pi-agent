/**
 * What an approval leaves behind: the stamp, plan mode off, the todo seed, and the session goal.
 *
 * The review screen's e2e case asserts what the person sees; these assert the effects the app
 * now gives another surface (the todo list and the goal widget) through `ctx.executeTool`.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import type { PlanRuntime } from "../runtime.ts";
import type { StoredPlan } from "../plans.ts";
import { LEDGER_SCHEMA, renderLedger } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import { signApproved } from "./sign.ts";

const BODY = [
	"# Test plan",
	"",
	"## Goal",
	"The change lands.",
	"",
	"## Steps",
	"1. Do the first thing — gate: judged",
].join("\n");

const PLAN_TEXT = `${BODY}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: { outcome: "3f9a1c2", steps: "9e3b7d1" }, deviations: [] })}`;

const PLAN: StoredPlan = {
	path: "/plans/2026-01-01-test-plan.md",
	relativePath: "~/.pi/agent/plans/test/test-plan.md",
	content: PLAN_TEXT,
	bytes: PLAN_TEXT.length,
};

const JUDGED_BODY = [
	"# Test plan",
	"",
	"## Goal",
	"The change lands.",
	"",
	"## Verification",
	"- [ ] The screen reads well — judged",
	"- [ ] The suite is green — run: `bun test`",
	"",
	"## Steps",
	"1. Do the first thing — gate: judged",
].join("\n");

const JUDGED_TEXT = `${JUDGED_BODY}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [] })}`;
const JUDGED_PLAN: StoredPlan = { ...PLAN, content: JUDGED_TEXT, bytes: JUDGED_TEXT.length };

describe("signApproved", () => {
	test("stamps the plan, ends plan mode, seeds the todo list and sets the goal", async () => {
		const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
		let disabled = false;
		let seeded: string[] | undefined;
		const pi = {
			getAllTools: () => [{ name: "goal" }, { name: "todo", parameters: { properties: { todos: { maxItems: 20 } } } }],
		} as unknown as ExtensionAPI;
		const ctx = {
			cwd: "/tmp/repo",
			sessionManager: { getBranch: () => [] },
			executeTool: async (name: string, args: Record<string, unknown>) => {
				calls.push({ name, args });
				return {
					isError: false,
					toolCall: { name, arguments: args },
					result: { content: [{ type: "text", text: "ok" }] },
				};
			},
		} as unknown as ExtensionToolContext;
		const runtime = {
			ledger: {
				setApproval: async (_cwd: string, path: string, _at: string) => ({ ...PLAN, path }),
			},
			disable: () => {
				disabled = true;
			},
			seeded: () => undefined,
			markSeeded: (_path: string, steps: readonly string[]) => {
				seeded = [...steps];
			},
		} as unknown as PlanRuntime;

		const signed = await signApproved(pi, runtime, ctx, PLAN);

		expect(disabled).toBe(true);
		expect(calls.map((call) => call.name)).toEqual(["todo", "goal"]);
		expect(JSON.stringify(calls[0]?.args)).toContain("Do the first thing");
		expect(calls[1]?.args).toEqual({ objective: "The change lands.", status: "active" });
		expect(seeded).toHaveLength(1);
		expect(seeded?.[0]).toContain("Do the first thing");
		expect(signed.summary).toContain("Plan approved");
		expect(signed.summary).toContain("Set the session goal from the plan: The change lands.");
	});

	test("seeds the judged acceptance row last and names the judged checks in the summary", async () => {
		const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
		const pi = {
			getAllTools: () => [{ name: "todo", parameters: { properties: { todos: { maxItems: 20 } } } }],
		} as unknown as ExtensionAPI;
		const ctx = {
			cwd: "/tmp/repo",
			sessionManager: { getBranch: () => [] },
			executeTool: async (name: string, args: Record<string, unknown>) => {
				calls.push({ name, args });
				return {
					isError: false,
					toolCall: { name, arguments: args },
					result: { content: [{ type: "text", text: "ok" }] },
				};
			},
		} as unknown as ExtensionToolContext;
		const runtime = {
			ledger: {
				setApproval: async (_cwd: string, path: string) => ({ ...JUDGED_PLAN, path }),
			},
			disable: () => {},
			seeded: () => undefined,
			markSeeded: () => {},
		} as unknown as PlanRuntime;

		const signed = await signApproved(pi, runtime, ctx, JUDGED_PLAN);

		const todos = (calls[0]?.args as unknown as { todos?: Array<{ content: string }> } | undefined)?.todos ?? [];
		expect(todos.map((todo) => todo.content)).toEqual([
			"Do the first thing — gate: judged",
			"Accept the plan's judged checks: The screen reads well",
		]);
		expect(signed.summary).toContain("These checks are yours to judge when the work is done:");
		expect(signed.summary).toContain("1. The screen reads well");
	});
});
