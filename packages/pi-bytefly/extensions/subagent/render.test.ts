/**
 * The subagent transcript renderers: width-built workflow calls, expanded component reuse, and
 * matching collapsed/expanded text roles.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { Container, visibleWidth } from "@earendil-works/pi-tui";
import { renderSubagentCall, renderSubagentResult } from "./render.ts";
import type { RunRecord, SubagentDetails } from "./types.ts";

const plainTheme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

function recordingTheme(): { theme: Theme; roles: Set<string> } {
	const roles = new Set<string>();
	const theme = {
		fg: (token: string, text: string) => {
			roles.add(token);
			return text;
		},
		bold: (text: string) => text,
		bg: (_token: string, text: string) => text,
	} as unknown as Theme;
	return { theme, roles };
}

const USAGE = { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cost: 0, contextTokens: 0, turns: 1 };

function runRecord(patch: Partial<RunRecord> = {}): RunRecord {
	return {
		agent: "worker",
		task: "Check the gate",
		exitCode: 0,
		items: [{ type: "text", text: "Report body" }],
		omittedItems: 0,
		finalOutput: "Report body",
		stderrExcerpt: "",
		usage: USAGE,
		startedAt: 1000,
		finishedAt: 2200,
		...patch,
	};
}

describe("the workflow call", () => {
	const workflow = {
		steps: [
			{ id: "collect-the-first-report", agent: "worker", task: "a" },
			{ id: "collect-second-report", agent: "worker", task: "b", from: "collect-the-first-report" },
			{ id: "collect-third-report", agent: "worker", task: "c", from: "collect-second-report" },
		],
	};

	test("draws a graph row wider than the old 45-column budget at 80 columns", () => {
		const lines = renderSubagentCall(workflow, plainTheme, { argsComplete: true }).render(80);
		expect(lines).toHaveLength(2);
		expect(lines[1]).toContain("collect-the-first-report");
		expect(lines[1]).toContain("collect-third-report");
		expect(visibleWidth(lines[1] ?? "")).toBeLessThanOrEqual(80);
	});

	test("fits the graph row at 40 columns with a counted tail, and omits it when no name fits", () => {
		const narrow = renderSubagentCall(workflow, plainTheme, { argsComplete: true }).render(40);
		expect(narrow).toHaveLength(2);
		expect(narrow[1]).toContain("collect-the-first-report");
		expect(narrow[1]).toContain("+2");
		expect(narrow.every((line) => visibleWidth(line) <= 40)).toBe(true);

		const tiny = renderSubagentCall(workflow, plainTheme, { argsComplete: true }).render(20);
		expect(tiny).toHaveLength(1);
		expect(tiny[0]).not.toContain("collect");
		expect(visibleWidth(tiny[0] ?? "")).toBeLessThanOrEqual(20);
	});
});

describe("the expanded result", () => {
	test("reuses the container and its children across unchanged frames", () => {
		const details: SubagentDetails = { mode: "single", results: [runRecord()] };
		const result = { content: [], details };
		const context = { state: {}, invalidate: () => {} };
		const first = renderSubagentResult(result, { expanded: true, now: 0 }, plainTheme, context);
		expect(first).toBeInstanceOf(Container);
		const child = (first as Container).children[0];
		const second = renderSubagentResult(result, { expanded: true, now: 0 }, plainTheme, {
			...context,
			lastComponent: first,
		});
		expect(second).toBe(first);
		expect((second as Container).children[0]).toBe(child);
	});

	test("draws a child's text in toolOutput in both collapsed and expanded views", () => {
		const details: SubagentDetails = { mode: "single", results: [runRecord()] };
		const result = { content: [], details };
		const collapsed = recordingTheme();
		renderSubagentResult(result, { expanded: false, now: 0 }, collapsed.theme, {
			state: {},
			invalidate: () => {},
		}).render(80);
		const expanded = recordingTheme();
		renderSubagentResult(result, { expanded: true, now: 0 }, expanded.theme, {
			state: {},
			invalidate: () => {},
		}).render(80);
		expect(collapsed.roles.has("toolOutput")).toBe(true);
		expect(expanded.roles.has("toolOutput")).toBe(true);
	});

	test("counts only settled clean steps in a workflow rollup", () => {
		const ok = runRecord({ task: "ok" });
		const bad = runRecord({ task: "bad", exitCode: 1, errorMessage: "boom", items: [], finalOutput: "" });
		const details: SubagentDetails = {
			mode: "workflow",
			results: [ok, bad],
			steps: [
				{ id: "ok", agent: "worker", kind: "run", state: "ran", record: 0 },
				{
					id: "skip",
					agent: "worker",
					kind: "run",
					state: "skipped",
					reason: { field: "ok", value: false },
				},
				{ id: "bad", agent: "worker", kind: "run", state: "ran", record: 1 },
				{ id: "late", agent: "worker", kind: "run", state: "not-reached", from: ["bad"] },
			],
			total: 4,
		};
		const lines = renderSubagentResult({ content: [], details }, { expanded: false, now: 0 }, plainTheme, {
			state: {},
			invalidate: () => {},
		}).render(100);
		const rollup = lines.find((line) => line.includes("1/4 steps")) ?? "";
		expect(rollup).toContain("1/4 steps");
		expect(rollup).toContain("1 failed");
		expect(rollup).toContain("1 skipped");
		expect(rollup).toContain("1 not reached");
	});

	test("keeps an expanded step error's status role instead of overpainting it faint", () => {
		const failed = runRecord({ exitCode: 1, errorMessage: "boom", items: [], finalOutput: "" });
		const details: SubagentDetails = {
			mode: "workflow",
			results: [failed],
			steps: [{ id: "scan", agent: "worker", kind: "run", state: "ran", record: 0 }],
			total: 1,
		};
		const theme = {
			fg: (token: string, text: string) => (token === "error" ? `E:${text}:E` : token === "dim" ? `D:${text}:D` : text),
			bold: (text: string) => text,
			bg: (_token: string, text: string) => text,
		} as unknown as Theme;
		const lines = renderSubagentResult({ content: [], details }, { expanded: true, now: 0 }, theme, {
			state: {},
			invalidate: () => {},
		}).render(80);
		const errorLine = lines.find((line) => line.includes("Error:")) ?? "";
		expect(errorLine).toContain("E:");
		expect(errorLine).not.toContain("D:");
	});
});
