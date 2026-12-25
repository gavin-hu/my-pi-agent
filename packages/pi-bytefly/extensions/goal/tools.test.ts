/**
 * The goal transcript result: once the goal is done the widget leaves, so the result
 * must keep the objective in scrollback instead of printing only `Goal · done`.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import type { GoalDetails } from "./types.ts";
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

function goalRenderer(): RenderResult {
	let render: RenderResult | undefined;
	const pi = {
		registerTool: (tool: unknown) => {
			render = (tool as { renderResult?: RenderResult }).renderResult;
		},
	} as unknown as ExtensionAPI;
	registerTools(pi, {} as GoalRuntime);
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
