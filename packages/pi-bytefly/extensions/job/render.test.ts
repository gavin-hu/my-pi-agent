/**
 * The `job` tool's transcript results: the non-list branches are built through the width kit,
 * so a long label clips in one row instead of wrapping through Pi's `Text`.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import { Text, visibleWidth } from "@earendil-works/pi-tui";
import { registerTools } from "./tools.ts";
import type { JobRecord, JobsRuntime } from "./types.ts";

const theme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

interface RegisteredTool {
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
	} as unknown as ExtensionAPI;
	registerTools(pi, {} as unknown as JobsRuntime);
	const tool = tools[0];
	if (tool === undefined) throw new Error("job tool was not registered");
	return tool;
}

const tool = setup();

function record(patch: Partial<JobRecord> = {}): JobRecord {
	return {
		id: "j1",
		label: "build",
		command: "bun run build",
		cwd: "/repo",
		pid: 123,
		status: "exited",
		exitCode: 0,
		signal: null,
		startedAt: 1000,
		finishedAt: 2200,
		logPath: "/logs/j1.log",
		droppedBytes: 0,
		detached: false,
		wake: false,
		stdin: false,
		sessionId: "s1",
		seen: false,
		held: false,
		lastLine: "",
		statusPath: "/logs/j1.exit",
		startToken: "abc",
		...patch,
	};
}

function renderResult(result: unknown, expanded: boolean, width: number) {
	const component = tool.renderResult(result, { expanded }, theme, {
		lastComponent: undefined,
		args: { action: "status" },
		state: undefined,
		invalidate: () => {},
	});
	return { component, lines: component.render(width) };
}

describe("the job tool's non-list results", () => {
	test("clips a single job's outcome at the drawn width instead of wrapping", () => {
		const long = record({ label: "build the entire release bundle and publish artifacts" });
		const draw = renderResult({ content: [], details: { action: "status", job: long, sessionId: "s1" } }, false, 24);
		expect(draw.component).not.toBeInstanceOf(Text);
		expect(draw.lines).toHaveLength(1);
		expect(visibleWidth(draw.lines[0] ?? "")).toBeLessThanOrEqual(24);
		expect(draw.lines[0]).toContain("…");
		expect(draw.lines[0]).toContain("j1");
	});

	test("builds the empty and clear rows through the width kit", () => {
		const cases: Array<[unknown, string]> = [
			[{ action: "logs", job: record(), logs: "" }, "No output yet."],
			[{ action: "list", jobs: [], sessionId: "s1" }, "No jobs."],
			[{ action: "clear", cleared: 2, jobs: [] }, "Cleared 2 jobs."],
		];
		for (const [details, expected] of cases) {
			const draw = renderResult({ content: [], details }, false, 80);
			expect(draw.component).not.toBeInstanceOf(Text);
			expect(draw.lines.join("\n")).toContain(expected);
		}
	});

	test("folds and wraps a failure through the shared error row", () => {
		const failed = {
			content: [{ type: "text", text: "first sentence. Second sentence.\nThird line." }],
			details: { action: "status", error: "first sentence. Second sentence.\nThird line." },
			isError: true,
		};
		const collapsed = renderResult(failed, false, 30);
		const expanded = renderResult(failed, true, 30);
		expect(collapsed.component).not.toBeInstanceOf(Text);
		expect(expanded.component).not.toBeInstanceOf(Text);
		const collapsedText = collapsed.lines.join("\n");
		expect(collapsedText).toContain("first sentence.");
		expect(collapsedText).not.toContain("Third line.");
		expect(expanded.lines.join("\n")).toContain("Third line.");
		for (const line of [...collapsed.lines, ...expanded.lines]) {
			expect(visibleWidth(line)).toBeLessThanOrEqual(30);
		}
	});
});
