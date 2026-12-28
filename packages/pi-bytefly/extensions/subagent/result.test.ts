import { describe, expect, test } from "bun:test";
import { Check } from "typebox/value";
import { SubagentToolResult, toSubagentStructured } from "./result.ts";
import type { RunRecord, SubagentDetails } from "./types.ts";

const record: RunRecord = {
	agent: "explorer",
	agentSource: "builtin",
	task: "find the parser",
	exitCode: 0,
	items: [
		{ type: "text", text: "found" },
		{ type: "toolCall", name: "read", args: { path: "src/a.ts", offset: 2 } },
	],
	omittedItems: 0,
	finalOutput: "found",
	stderrExcerpt: "",
	usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cost: 0.01, contextTokens: 15, turns: 1 },
};

describe("subagent structuredContent", () => {
	test("mirrors a single run and omits absent optional fields", () => {
		const details: SubagentDetails = {
			mode: "single",
			results: [record],
			agentScope: "user",
			readOnly: true,
			total: 1,
		};
		expect(toSubagentStructured(details)).toEqual({
			mode: "single",
			results: [
				{
					agent: "explorer",
					agentSource: "builtin",
					task: "find the parser",
					exitCode: 0,
					items: [
						{ type: "text", text: "found" },
						{ type: "toolCall", name: "read", args: { path: "src/a.ts", offset: 2 } },
					],
					omittedItems: 0,
					finalOutput: "found",
					stderrExcerpt: "",
					usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cost: 0.01, contextTokens: 15, turns: 1 },
				},
			],
			agentScope: "user",
			readOnly: true,
			total: 1,
		});
	});

	test("mirrors a refusal reason at the top level", () => {
		expect(toSubagentStructured({ mode: "single", results: [], error: "provide an agent and a task." })).toEqual({
			mode: "single",
			results: [],
			error: "provide an agent and a task.",
		});
	});

	test("the full mirror carries exactly the fields the output schema publishes", () => {
		const full: SubagentDetails = {
			mode: "workflow",
			results: [record],
			error: "none",
			agentScope: "both",
			projectAgentsDir: "/repo/.pi/agents",
			readOnly: true,
			total: 1,
			steps: [
				{
					id: "scan",
					agent: "explorer",
					kind: "fanout",
					state: "expanded",
					reads: ["files"],
					from: ["seed"],
					record: 0,
					children: [0],
					reason: { field: "files", value: 1 },
					verdict: { done: 1, failed: 0, total: 1 },
				},
			],
			budget: { runs: { used: 1, cap: 4 }, input: { used: 10, cap: 1000 } },
		};
		const mirrored = toSubagentStructured(full);
		expect(Object.keys(mirrored).sort()).toEqual(Object.keys(SubagentToolResult.properties).sort());
		expect(Check(SubagentToolResult, mirrored)).toBe(true);
	});

	test("mirrors workflow steps, skipped reasons and budget facts", () => {
		expect(
			toSubagentStructured({
				mode: "workflow",
				results: [record],
				projectAgentsDir: null,
				total: 2,
				steps: [
					{ id: "scan", agent: "explorer", kind: "run", state: "ran", record: 0 },
					{
						id: "check",
						agent: "reviewer",
						kind: "run",
						state: "skipped",
						from: ["scan"],
						reason: { field: "clean", value: true },
					},
				],
				budget: { runs: { used: 1, cap: 4 }, input: { used: 10, cap: 1000 } },
			}),
		).toEqual({
			mode: "workflow",
			results: [expect.objectContaining({ agent: "explorer" })],
			projectAgentsDir: null,
			total: 2,
			steps: [
				{ id: "scan", agent: "explorer", kind: "run", state: "ran", record: 0 },
				{
					id: "check",
					agent: "reviewer",
					kind: "run",
					state: "skipped",
					from: ["scan"],
					reason: { field: "clean", value: true },
				},
			],
			budget: { runs: { used: 1, cap: 4 }, input: { used: 10, cap: 1000 } },
		});
	});
});
