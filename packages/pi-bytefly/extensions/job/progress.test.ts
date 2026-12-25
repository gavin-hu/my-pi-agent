/**
 * The `job` tool's running state: a partial result renders the waiting line, never a rejection,
 * including when the partial carries no details at all.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import { registerTools } from "./tools.ts";
import type { JobsRuntime } from "./types.ts";

interface RegisteredTool {
	renderResult: (
		result: unknown,
		options: { expanded: boolean; isPartial?: boolean },
		theme: Theme,
		context: unknown,
	) => { render(width: number): string[] };
}

function renderPartial(details: unknown): { lines: string[]; roles: string[] } {
	const tools: RegisteredTool[] = [];
	const pi = {
		registerTool: (tool: RegisteredTool) => {
			tools.push(tool);
		},
	} as unknown as ExtensionAPI;
	registerTools(pi, {} as unknown as JobsRuntime);
	const tool = tools[0];
	if (tool === undefined) throw new Error("job tool was not registered");
	const roles: string[] = [];
	const theme = {
		fg: (token: string, text: string) => {
			roles.push(token);
			return text;
		},
		bold: (text: string) => text,
	} as unknown as Theme;
	const component = tool.renderResult({ content: [], details }, { expanded: false, isPartial: true }, theme, {
		lastComponent: undefined,
		args: { action: "wait" },
		state: undefined,
		invalidate: () => {},
	});
	return { lines: component.render(80), roles };
}

describe("the job tool's partial state", () => {
	test("draws the waiting line, never a rejection, for a partial with no details", () => {
		const draw = renderPartial(undefined);
		const drawn = draw.lines.join("\n");
		expect(drawn).toContain("Waiting…");
		expect(drawn).not.toContain("Error:");
		expect(draw.roles).not.toContain("error");
	});

	test("names the job while waiting when the partial carries its details", () => {
		const draw = renderPartial({ action: "wait", job: { id: "j1" } });
		expect(draw.lines.join("\n")).toContain("Waiting on j1…");
		expect(draw.lines.join("\n")).not.toContain("Error:");
	});
});
