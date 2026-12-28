/**
 * The goal transcript result: once the goal is done the widget leaves, so the result
 * must keep the objective in scrollback instead of printing only `Goal · done`.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import type { Goal, GoalDetails } from "./types.ts";
import type { GoalRuntime } from "./runtime.ts";
import { registerTools } from "./tools.ts";

const theme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
} as unknown as Theme;

type RenderResult = (
	result: { content: ReadonlyArray<{ type: "text"; text: string }>; details: GoalDetails },
	options: { expanded: boolean },
	theme: Theme,
	context: { lastComponent?: unknown },
) => { render(width: number): string[] };

type GoalTool = {
	execute: (...args: unknown[]) => Promise<{ isError?: boolean; details?: unknown; structuredContent?: unknown }>;
	renderResult?: RenderResult;
};

function goalTool(runtime: GoalRuntime = {} as GoalRuntime, extra: Record<string, unknown> = {}): GoalTool {
	let captured: GoalTool | undefined;
	const pi = {
		registerTool: (tool: unknown) => {
			captured = tool as GoalTool;
		},
		...extra,
	} as unknown as ExtensionAPI;
	registerTools(pi, runtime);
	if (captured === undefined) throw new Error("goal tool did not register");
	return captured;
}

function goalRenderer(): RenderResult {
	const render = goalTool().renderResult;
	if (render === undefined) throw new Error("goal tool did not register a renderer");
	return render;
}

describe("goal result in scrollback", () => {
	test("keeps the full objective when the goal completes", () => {
		const goal = { objective: "ship the parser cleanly", status: "done" as const };
		const component = goalRenderer()(
			{
				content: [{ type: "text", text: `Goal done: ${goal.objective}` }],
				details: { action: "done", goal },
			},
			{ expanded: false },
			theme,
			{},
		);
		const output = component.render(80).join("\n");
		expect(output).toContain("Goal · done · ship the parser cleanly");
	});
});

describe("goal completion write", () => {
	function runtimeWith(initial: Goal | null) {
		let current = initial;
		const appended: Array<{ customType: string; data?: unknown }> = [];
		const runtime = {
			getGoal: () => (current ? { ...current } : null),
			setGoal: (next: Goal | null) => {
				current = next;
			},
		} as unknown as GoalRuntime;
		const tool = goalTool(runtime, {
			appendEntry: (customType: string, data?: unknown) => {
				appended.push({ customType, data });
			},
		});
		return { tool, appended, current: () => current };
	}

	test("refuses to finish an active goal with a different objective", async () => {
		const { tool, appended, current } = runtimeWith({ objective: "ship the parser", status: "active" });
		const result = await tool.execute("call", { objective: "ship something else", status: "done" });
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({
			goal: { objective: "ship the parser", status: "active" },
			action: "done",
			error: expect.stringContaining("unchanged"),
		});
		expect(current()).toEqual({ objective: "ship the parser", status: "active" });
		expect(appended).toEqual([]);
	});

	test("finishes the goal when the same objective is resent", async () => {
		const { tool, appended, current } = runtimeWith({ objective: "ship the parser", status: "active" });
		const ctx = { sessionManager: { getBranch: () => [] } } as unknown as ExtensionContext;
		const result = await tool.execute(
			"call",
			{ objective: "ship the parser", status: "done" },
			undefined,
			undefined,
			ctx,
		);
		expect(result.isError).toBeUndefined();
		expect(result.structuredContent).toEqual({
			goal: { objective: "ship the parser", status: "done" },
			action: "done",
			openTodos: 0,
		});
		expect(current()).toEqual({ objective: "ship the parser", status: "done" });
		expect(appended).toEqual([
			{ customType: "goal", data: { goal: { objective: "ship the parser", status: "done" } } },
		]);
	});

	test("reports the open todo count as data when the goal finishes", async () => {
		const { tool } = runtimeWith({ objective: "ship the parser", status: "active" });
		const branch = [
			{
				type: "message",
				message: {
					role: "toolResult",
					toolName: "todo",
					details: {
						action: "write",
						todos: [
							{ content: "One", status: "pending" },
							{ content: "Two", status: "completed" },
						],
					},
				},
			},
		];
		const ctx = { sessionManager: { getBranch: () => branch } } as unknown as ExtensionContext;
		const result = await tool.execute(
			"call",
			{ objective: "ship the parser", status: "done" },
			undefined,
			undefined,
			ctx,
		);
		expect(result.isError).toBeUndefined();
		expect(result.details).toMatchObject({ action: "done", openTodos: 1 });
		expect(result.structuredContent).toMatchObject({ openTodos: 1 });
	});

	test("names a refused malformed write as set, not clear", async () => {
		const { tool, current } = runtimeWith({ objective: "ship the parser", status: "active" });
		const result = await tool.execute("call", { status: "done" });
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toMatchObject({
			goal: { objective: "ship the parser", status: "active" },
			action: "done",
		});
		const malformed = await tool.execute("call", { status: "active" });
		expect(malformed.isError).toBe(true);
		expect(malformed.structuredContent).toMatchObject({ action: "set" });
		expect(current()).toEqual({ objective: "ship the parser", status: "active" });
	});
});
