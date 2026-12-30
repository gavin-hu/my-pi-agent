/**
 * The `team` mail tool's running state: a partial result is handed to the host before the call
 * resolves, and the partial renderer draws its own working row rather than a rejection.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { registerTools as registerMailTools } from "./tools.ts";

const theme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
} as unknown as Theme;

interface RegisteredTool {
	execute: (
		toolCallId: string,
		params: Record<string, unknown>,
		signal: unknown,
		onUpdate: unknown,
		ctx: ExtensionContext,
	) => Promise<{ isError?: boolean }>;
	renderResult: (
		result: unknown,
		options: { expanded: boolean; isPartial?: boolean },
		theme: Theme,
		context: unknown,
	) => { render(width: number): string[] };
}

function setup(): RegisteredTool {
	const tools: RegisteredTool[] = [];
	const pi = {
		registerTool: (tool: RegisteredTool) => {
			tools.push(tool);
		},
		on: () => () => {},
	} as unknown as ExtensionAPI;
	registerMailTools(pi, {} as Parameters<typeof registerMailTools>[1], undefined, async () => undefined);
	const tool = tools[0];
	if (tool === undefined) throw new Error("team tool was not registered");
	return tool;
}

describe("the team mail tool's progress", () => {
	test("hands the host a partial result before the call resolves", async () => {
		const tool = setup();
		const updates: unknown[] = [];
		const result = await tool.execute(
			"call-1",
			{ action: "bogus" },
			undefined,
			(partial: unknown) => updates.push(partial),
			{} as ExtensionContext,
		);
		expect(updates).toEqual([{ content: [], details: undefined }]);
		expect(result.isError).toBe(true);
	});

	test("draws a working row while the call is partial, never a rejection", () => {
		const tool = setup();
		const component = tool.renderResult(
			{ content: [], details: undefined },
			{ expanded: false, isPartial: true },
			theme,
			{ lastComponent: undefined, args: { action: "read" }, state: undefined, invalidate: () => {} },
		);
		const drawn = component.render(80).join("\n");
		expect(drawn).toContain("Working…");
		expect(drawn).not.toContain("Error:");
	});
});
