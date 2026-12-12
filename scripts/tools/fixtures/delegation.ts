/**
 * The delegated runs: the foreground `subagent` call, and what each agent did.
 *
 * A delegation renders both halves — the agents it ran and what each one did —
 * so the fixture carries the run records, not a prose result.
 */

import type { RecordItem, RunRecord } from "@gavin-hu/pi-bytefly/extensions/subagent/types.ts";
import type { ToolFixture } from "./types.ts";
import { CWD } from "./workspace.ts";

/** One tool call as the record keeps it. */
function call(name: string, args: Record<string, unknown>): RecordItem {
	return { type: "toolCall", name, args };
}

/** One assistant text part as the record keeps it. */
function said(text: string): RecordItem {
	return { type: "text", text };
}

/**
 * One run as the block draws it: every field the renderer reads, the rest at a settled default.
 *
 * The eight-task fixture is the ledger's worst case at the task cap, so a field left out here is a
 * row the ceiling never sees.
 */
function run(agent: string, task: string, over: Partial<RunRecord> = {}): RunRecord {
	return {
		agent,
		agentSource: "builtin",
		task,
		exitCode: 0,
		items: [],
		omittedItems: 0,
		finalOutput: "",
		stderrExcerpt: "",
		usage: { input: 1200, output: 90, cacheRead: 400, cacheWrite: 0, cost: 0, contextTokens: 1600, turns: 1 },
		model: "anthropic/claude-sonnet-4-5",
		stopReason: "end",
		startedAt: 1_700_000_000_000,
		finishedAt: 1_700_000_008_000,
		...over,
	};
}

/** One entry per delegation tool, in gallery order. */
export const DELEGATION_FIXTURES: ToolFixture[] = [
	{
		name: "subagent",
		group: "package",
		label: "a parallel run, one ok and one failed",
		args: {
			tasks: [
				{ agent: "explorer", task: "find the retry logic" },
				{ agent: "worker", task: "run the failing check" },
			],
		},
		result: {
			content: [{ type: "text", text: "parallel: 1 of 2 tasks succeeded." }],
			details: {
				mode: "parallel",
				total: 2,
				agentScope: "user",
				projectAgentsDir: `${CWD}/.pi/agents`,
				readOnly: false,
				results: [
					{
						agent: "explorer",
						agentSource: "builtin",
						task: "find the retry logic",
						exitCode: 0,
						omittedItems: 0,
						items: [
							{ type: "toolCall", name: "grep", args: { pattern: "retry", path: "src" } },
							{ type: "text", text: "`withRetry` in `src/http.ts:42` retries 3 times with exponential backoff." },
						],
						finalOutput: "`withRetry` in `src/http.ts:42` retries 3 times with exponential backoff.",
						stderrExcerpt: "",
						usage: {
							input: 8400,
							output: 320,
							cacheRead: 1200,
							cacheWrite: 0,
							cost: 0.0042,
							contextTokens: 9600,
							turns: 2,
						},
						model: "anthropic/claude-sonnet-4-5",
						stopReason: "end",
						startedAt: 1_700_000_000_000,
						finishedAt: 1_700_000_008_000,
					},
					{
						agent: "worker",
						agentSource: "project",
						task: "run the failing check",
						exitCode: 1,
						omittedItems: 0,
						items: [{ type: "toolCall", name: "bash", args: { command: "bun run check:all" } }],
						finalOutput: "",
						stderrExcerpt: 'error: Could not resolve "./lib/surface/tui/watcher.ts"',
						errorMessage: "check failed: unresolved import",
						usage: {
							input: 3100,
							output: 90,
							cacheRead: 0,
							cacheWrite: 0,
							cost: 0.0011,
							contextTokens: 3190,
							turns: 1,
						},
						model: "anthropic/claude-sonnet-4-5",
						stopReason: "error",
						startedAt: 1_700_000_000_000,
						finishedAt: 1_700_000_009_000,
					},
				],
			},
		},
	},
	{
		name: "subagent-many",
		group: "package",
		tool: "subagent",
		label: "eight tasks, one failed, one in its own directory",
		args: {
			tasks: [
				{ agent: "explorer", task: "find the retry logic" },
				{ agent: "worker", task: "run the failing check" },
				{ agent: "planner", task: "map the auth middleware and its call sites" },
				{ agent: "reviewer", task: "check the diff for races" },
				{ agent: "explorer", task: "locate the retry constants" },
				{ agent: "worker", task: "fix the flaky retry test" },
				{ agent: "reviewer", task: "read the eval harness" },
				{ agent: "planner", task: "sketch the rollout", cwd: "/tmp/elsewhere" },
			],
		},
		result: {
			content: [{ type: "text", text: "parallel: 7 of 8 tasks succeeded." }],
			details: {
				mode: "parallel",
				total: 8,
				agentScope: "user",
				projectAgentsDir: `${CWD}/.pi/agents`,
				readOnly: false,
				results: [
					run("explorer", "find the retry logic", {
						items: [call("grep", { pattern: "retry", path: "src/http" }), said("`withRetry` in `src/http.ts:42`.")],
						finalOutput: "`withRetry` in `src/http.ts:42`.",
						finishedAt: 1_700_000_008_000,
					}),
					run("worker", "run the failing check", {
						agentSource: "project",
						exitCode: 1,
						stopReason: "error",
						errorMessage: "build failed: unresolved import",
						items: [call("bash", { command: "bun run check:all" })],
						finishedAt: 1_700_000_009_000,
					}),
					// A note longer than the 80-column budget: the block clips it, and the ceiling counts
					// the row the clip leaves rather than the rows the raw text would wrap to.
					run("planner", "map the auth middleware, its six call sites and the one test that pins their order", {
						items: [said("The middleware is mounted in `src/server.ts:88`.")],
						finalOutput: "The middleware is mounted in `src/server.ts:88`.",
						finishedAt: 1_700_000_011_200,
					}),
					run("reviewer", "check the diff for races", {
						items: [call("bash", { command: "git diff --stat" }), said("No shared state added.")],
						finalOutput: "No shared state added.",
						finishedAt: 1_700_000_014_800,
					}),
					run("explorer", "locate the retry constants", {
						items: [said("`MAX_ATTEMPTS` is 3 in `src/http.ts:12`.")],
						finalOutput: "`MAX_ATTEMPTS` is 3 in `src/http.ts:12`.",
						finishedAt: 1_700_000_007_100,
					}),
					run("worker", "fix the flaky retry test", {
						items: [call("edit", { file_path: "src/http.test.ts" }), said("The test awaited the wrong tick.")],
						finalOutput: "The test awaited the wrong tick.",
						finishedAt: 1_700_000_022_400,
					}),
					// A quiet success: no item, so the collapsed block owes it no body row at all.
					run("reviewer", "read the eval harness", { finishedAt: 1_700_000_006_300 }),
					run("planner", "sketch the rollout", {
						cwd: "/tmp/elsewhere",
						items: [said("Ship behind a flag, then drop the old path.")],
						finalOutput: "Ship behind a flag, then drop the old path.",
						finishedAt: 1_700_000_018_900,
					}),
				],
			},
		},
	},
];
