import { describe, expect, test } from "bun:test";
import { toSubagentStructured } from "./result.ts";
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
