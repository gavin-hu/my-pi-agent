/**
 * The `git` tool's running state: a partial result is handed to the host before the command
 * spawns, and the partial renderer draws a running row with the verb it is running.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { registerGitTool } from "./tool.ts";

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
	) => Promise<{ details?: Record<string, unknown> }>;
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
		exec: async () => ({ stdout: "", stderr: "", code: 0, killed: false, truncated: false }),
	} as unknown as ExtensionAPI;
	registerGitTool(pi);
	const tool = tools[0];
	if (tool === undefined) throw new Error("git tool was not registered");
	return tool;
}

describe("the git tool's progress", () => {
	test("hands the host a partial result before running the command", async () => {
		const tool = setup();
		const updates: unknown[] = [];
		const result = await tool.execute(
			"call-1",
			{ action: "status" },
			undefined,
			(partial: unknown) => updates.push(partial),
			{ cwd: process.cwd() } as ExtensionContext,
		);
		expect(updates).toEqual([{ content: [], details: undefined }]);
		expect(result.details).toMatchObject({ action: "status", exitCode: 0 });
	});

	test("draws a running row naming the verb while the call is partial", () => {
		const tool = setup();
		const component = tool.renderResult(
			{ content: [], details: undefined },
			{ expanded: false, isPartial: true },
			theme,
			{
				lastComponent: undefined,
				args: { action: "fetch" },
				state: undefined,
				invalidate: () => {},
			},
		);
		expect(component.render(80).join("\n")).toContain("Running git fetch…");
	});
});
