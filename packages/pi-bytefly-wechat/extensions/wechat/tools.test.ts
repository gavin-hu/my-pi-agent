/**
 * The `send_wechat` tool surface against the pack's tool contract: prompt metadata on every
 * channel, declared annotations, sequential execution, an output schema that carries `error`,
 * and a refused call marked `isError` with its reason mirrored in `structuredContent`.
 */

import { describe, expect, test } from "bun:test";
import { Text, visibleWidth } from "@earendil-works/pi-tui";
import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import { WECHAT_POLICY } from "./contribution.ts";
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

function capture(bridge?: {
	sendToOwner: (message: unknown) => Promise<{ ok: boolean; error?: string }>;
}): CapturedTool {
	const tools: CapturedTool[] = [];
	const pi = {
		registerTool: (tool: CapturedTool) => {
			tools.push(tool);
		},
	} as unknown as ExtensionAPI;
	registerTools(pi, { getBridge: () => bridge as never });
	const tool = tools[0];
	if (tool === undefined) throw new Error("send_wechat was not registered");
	return tool;
}

const THEME = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
} as unknown as Theme;

type Rendered = { render(width: number): string[] };

function renderCall(
	tool: CapturedTool,
	args: Record<string, unknown>,
	options: { cwd: string; argsComplete?: boolean },
): Rendered {
	const render = tool.renderCall as (args: unknown, theme: Theme, context: Record<string, unknown>) => Rendered;
	return render(args, THEME, {
		lastComponent: undefined,
		cwd: options.cwd,
		argsComplete: options.argsComplete ?? true,
	});
}

function renderResult(
	tool: CapturedTool,
	args: Record<string, unknown>,
	result: { content: Array<{ type: string; text?: string }>; details?: Record<string, unknown>; isError?: boolean },
	options: { expanded: boolean; isPartial?: boolean },
	lastComponent?: unknown,
): Rendered {
	const render = tool.renderResult as (
		result: unknown,
		options: unknown,
		theme: Theme,
		context: Record<string, unknown>,
	) => Rendered;
	return render(result, options, THEME, {
		lastComponent,
		args,
		state: undefined,
		invalidate: () => {},
		cwd: "/repo",
	});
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

	test("is a stated routing exemption in its own policy contribution, because no shell command does its job", () => {
		const tool = capture();
		expect(Object.prototype.hasOwnProperty.call(WECHAT_POLICY.routeExempt ?? {}, tool.name)).toBe(true);
		expect((WECHAT_POLICY.routeExempt?.[tool.name] ?? "").trim()).not.toBe("");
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

	test("names media by a path that distinguishes sibling directories and clips at width", () => {
		const tool = capture();
		const first = renderCall(tool, { image: "/repo/a/plot.png" }, { cwd: "/repo" }).render(80);
		const second = renderCall(tool, { image: "/repo/b/plot.png" }, { cwd: "/repo" }).render(80);
		expect(first).toHaveLength(1);
		expect(second).toHaveLength(1);
		expect(first[0]).toContain("a/plot.png");
		expect(second[0]).toContain("b/plot.png");
		expect(first[0]).not.toBe(second[0]);

		const narrow = renderCall(tool, { file: "/repo/reports/deep/weekly-report-2026.pdf" }, { cwd: "/repo" }).render(30);
		expect(narrow).toHaveLength(1);
		expect(visibleWidth(narrow[0] ?? "")).toBeLessThanOrEqual(30);
		expect(narrow[0]).toContain("…");

		const streaming = renderCall(tool, { text: "hel" }, { cwd: "/repo", argsComplete: false }).render(80);
		expect(streaming).toHaveLength(1);
		expect(streaming[0]?.endsWith("…")).toBe(true);
	});

	test("carries send detail on a successful send", async () => {
		const tool = capture({ sendToOwner: async () => ({ ok: true }) });
		const args = { file: "/repo/reports/weekly.pdf" };
		const result = await tool.execute("call-1", args, undefined, undefined, { cwd: "/repo" });
		expect(result.isError).toBeUndefined();
		expect(result.details).toMatchObject({ sent: true, detail: "file reports/weekly.pdf" });
		expect(result.structuredContent).toMatchObject({ sent: true, detail: "file reports/weekly.pdf" });

		const component = renderResult(tool, args, result, { expanded: false });
		expect(component).not.toBeInstanceOf(Text);
		const lines = component.render(80);
		expect(lines).toHaveLength(1);
		expect(lines[0]).toContain("Sent to WeChat owner");
		expect(lines[0]).toContain("file reports/weekly.pdf");
		expect(visibleWidth(lines[0] ?? "")).toBeLessThanOrEqual(80);
	});

	test("keeps error and rejection detail expandable", () => {
		const tool = capture();
		const error = {
			content: [{ type: "text", text: "Error: WeChat send failed: The bridge rejected the message." }],
			details: { sent: false, error: "The bridge rejected the message. More detail here.\nSecond line." },
		};
		const collapsed = renderResult(tool, { file: "/repo/a/plot.png" }, error, { expanded: false }).render(80);
		expect(collapsed.join("\n")).toContain("The bridge rejected the message.");
		expect(collapsed.join("\n")).not.toContain("More detail here.");
		expect(collapsed.join("\n")).not.toContain("Second line.");
		const expanded = renderResult(tool, { file: "/repo/a/plot.png" }, error, { expanded: true }).render(80);
		expect(expanded.join("\n")).toContain("More detail here.");
		expect(expanded.join("\n")).toContain("Second line.");

		const rejection = {
			content: [{ type: "text", text: "The call was refused. Extra reason on line two.\nThird line." }],
			details: {},
			isError: true,
		};
		const collapsedRejection = renderResult(tool, { file: "/repo/a/plot.png" }, rejection, { expanded: false }).render(
			80,
		);
		expect(collapsedRejection.join("\n")).toContain("The call was refused.");
		expect(collapsedRejection.join("\n")).not.toContain("Extra reason");
		const expandedRejection = renderResult(tool, { file: "/repo/a/plot.png" }, rejection, { expanded: true }).render(
			80,
		);
		expect(expandedRejection.join("\n")).toContain("Extra reason");
		expect(expandedRejection.join("\n")).toContain("Third line.");
	});
});
