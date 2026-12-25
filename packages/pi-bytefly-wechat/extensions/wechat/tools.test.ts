/**
 * The `send_wechat` tool surface against the pack's tool contract: prompt metadata on every
 * channel, declared annotations, sequential execution, an output schema that carries `error`,
 * and a refused call marked `isError` with its reason mirrored in `structuredContent`.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerTools } from "./tools.ts";

interface CapturedTool {
	name: string;
	label?: unknown;
	description?: unknown;
	promptSnippet?: unknown;
	promptGuidelines?: unknown;
	parameters?: Record<string, unknown>;
	outputSchema?: Record<string, unknown>;
	annotations?: Record<string, unknown>;
	executionMode?: unknown;
	exposure?: unknown;
	defaultActive?: unknown;
	renderCall?: unknown;
	renderResult?: unknown;
	execute: (
		toolCallId: string,
		params: Record<string, unknown>,
		signal?: unknown,
		onUpdate?: unknown,
		ctx?: unknown,
	) => Promise<{
		content: Array<{ type: string; text?: string }>;
		details?: Record<string, unknown>;
		structuredContent?: Record<string, unknown>;
		isError?: boolean;
	}>;
}

function capture(): CapturedTool {
	const tools: CapturedTool[] = [];
	const pi = {
		registerTool: (tool: CapturedTool) => {
			tools.push(tool);
		},
	} as unknown as ExtensionAPI;
	registerTools(pi, { getBridge: () => undefined });
	const tool = tools[0];
	if (tool === undefined) throw new Error("send_wechat was not registered");
	return tool;
}

describe("the send_wechat tool surface", () => {
	test("declares prompt metadata, annotations, sequential mode and an error-carrying output schema", () => {
		const tool = capture();
		expect(tool.name).toBe("send_wechat");
		for (const field of ["label", "description", "promptSnippet"] as const) {
			expect(typeof tool[field] === "string" && (tool[field] as string).trim() !== "", field).toBe(true);
		}
		expect(Array.isArray(tool.promptGuidelines)).toBe(true);
		expect((tool.promptGuidelines as unknown[]).length).toBeGreaterThan(0);
		expect(tool.executionMode).toBe("sequential");
		expect(tool.exposure).toBe("deferred");
		expect(tool.defaultActive).toBeUndefined();
		expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false, openWorldHint: true });
		expect(typeof tool.annotations?.idempotentHint).toBe("boolean");
		expect(typeof tool.renderCall).toBe("function");
		expect(typeof tool.renderResult).toBe("function");
		const output = (tool.outputSchema as { properties?: Record<string, unknown> }).properties ?? {};
		expect("error" in output).toBe(true);
	});

	test("a refused call is isError and mirrors its reason in structuredContent", async () => {
		const tool = capture();
		const result = await tool.execute("call-1", {});
		expect(result.isError).toBe(true);
		expect(result.details).toMatchObject({ sent: false });
		expect(result.structuredContent).toMatchObject({
			sent: false,
			error: "Give exactly one of text, image, or file.",
		});
	});
});
