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
 * The twelve-step fixture is the ledger's worst case at the step cap, so a field left out here is a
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
		label: "two steps, one ok and one failed",
		args: {
			steps: [
				{ id: "calls", agent: "explorer", task: "find the retry logic" },
				{ id: "tests", agent: "worker", task: "run the failing check" },
			],
		},
		result: {
			content: [{ type: "text", text: "workflow: 1 of 2 steps ran, 1 failed." }],
			details: {
				mode: "workflow",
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
				// The graph is the drawing's half: one row per step, and each names the record it owns.
				steps: [
					{ id: "calls", agent: "explorer", kind: "run", state: "ran", record: 0 },
					{ id: "tests", agent: "worker", kind: "run", state: "ran", record: 1 },
				],
			},
		},
	},
	{
		name: "subagent-many",
		group: "package",
		tool: "subagent",
		label: "twelve steps, one failed, one in its own directory",
		args: {
			steps: [
				{ id: "retry", agent: "explorer", task: "find the retry logic" },
				{ id: "check", agent: "worker", task: "run the failing check" },
				{ id: "auth", agent: "planner", task: "map the auth middleware and its call sites" },
				{ id: "races", agent: "reviewer", task: "check the diff for races" },
				{ id: "constants", agent: "explorer", task: "locate the retry constants" },
				{ id: "flaky", agent: "worker", task: "fix the flaky retry test" },
				{ id: "eval", agent: "reviewer", task: "read the eval harness" },
				{ id: "rollout", agent: "planner", task: "sketch the rollout", cwd: "/tmp/elsewhere" },
				{ id: "docs", agent: "worker", task: "note the retry policy in the README" },
				{ id: "ci", agent: "reviewer", task: "read the workflow that runs the tests" },
				{ id: "perf", agent: "explorer", task: "time the retry loop" },
				{ id: "notes", agent: "planner", task: "write the migration note" },
			],
		},
		result: {
			content: [{ type: "text", text: "workflow: 11 of 12 steps ran, 1 failed." }],
			details: {
				mode: "workflow",
				total: 12,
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
					run("worker", "note the retry policy in the README", { finishedAt: 1_700_000_012_500 }),
					run("reviewer", "read the workflow that runs the tests", { finishedAt: 1_700_000_009_900 }),
					run("explorer", "time the retry loop", {
						items: [said("3 ms a call, 40 ms warmed.")],
						finalOutput: "3 ms a call, 40 ms warmed.",
						finishedAt: 1_700_000_013_400,
					}),
					run("planner", "write the migration note", { finishedAt: 1_700_000_016_700 }),
				],
				// Twelve rows: one per step, in declaration order, each naming the record it owns.
				steps: [
					{ id: "retry", agent: "explorer", kind: "run", state: "ran", record: 0 },
					{ id: "check", agent: "worker", kind: "run", state: "ran", record: 1 },
					{ id: "auth", agent: "planner", kind: "run", state: "ran", record: 2 },
					{ id: "races", agent: "reviewer", kind: "run", state: "ran", record: 3 },
					{ id: "constants", agent: "explorer", kind: "run", state: "ran", record: 4 },
					{ id: "flaky", agent: "worker", kind: "run", state: "ran", record: 5 },
					{ id: "eval", agent: "reviewer", kind: "run", state: "ran", record: 6 },
					{ id: "rollout", agent: "planner", kind: "run", state: "ran", record: 7 },
					{ id: "docs", agent: "worker", kind: "run", state: "ran", record: 8 },
					{ id: "ci", agent: "reviewer", kind: "run", state: "ran", record: 9 },
					{ id: "perf", agent: "explorer", kind: "run", state: "ran", record: 10 },
					{ id: "notes", agent: "planner", kind: "run", state: "ran", record: 11 },
				],
			},
		},
	},
	// A graph is drawn, not run: these two fixtures are the only producers of a `steps` list, and
	// the picture is the shipped renderer's own output.
	{
		name: "subagent-plan",
		group: "package",
		tool: "subagent",
		label: "a five-step workflow with one fan-out",
		args: {
			steps: [
				{ id: "scan", agent: "explorer" },
				{ id: "fix-a", agent: "worker", from: ["scan"], when: { field: "clean" } },
				{ id: "fix-b", agent: "worker", from: ["scan"], when: { field: "clean" } },
				{ id: "verify", agent: "worker", from: ["fix-a", "fix-b"], items: { over: "scan.files", max: 8 } },
				{ id: "report", agent: "planner", from: ["verify"] },
			],
		},
		result: {
			content: [{ type: "text", text: "workflow: 5 of 5 steps ran." }],
			details: {
				mode: "workflow",
				total: 5,
				agentScope: "user",
				projectAgentsDir: `${CWD}/.pi/agents`,
				readOnly: false,
				results: [
					run("explorer", "scan the tree for what the fix touches", {
						finalOutput: '{"clean": false, "files": ["a.ts", "b.ts"]}',
						items: [said('{"clean": false, "files": ["a.ts", "b.ts"]}')],
						finishedAt: 1_700_000_004_000,
					}),
					run("worker", "fix a.ts", { finishedAt: 1_700_000_018_000 }),
					run("worker", "fix b.ts", { finishedAt: 1_700_000_019_400 }),
					run("worker", "verify a.ts", { finishedAt: 1_700_000_026_000 }),
					run("planner", "report what moved", { finishedAt: 1_700_000_031_000 }),
				],
				steps: [
					{ id: "scan", agent: "explorer", kind: "run", state: "ran", record: 0 },
					{ id: "fix-a", agent: "worker", kind: "run", state: "ran", from: ["scan"], record: 1 },
					{ id: "fix-b", agent: "worker", kind: "run", state: "ran", from: ["scan"], record: 2 },
					{
						id: "verify",
						agent: "worker",
						kind: "run",
						state: "ran",
						from: ["fix-a", "fix-b"],
						record: 3,
					},
					{ id: "report", agent: "planner", kind: "run", state: "ran", from: ["verify"], record: 4 },
				],
			},
		},
	},
	{
		name: "subagent-dag",
		group: "package",
		tool: "subagent",
		label: "a skip, a fan-out of eleven with two failures, and a fan-in",
		options: { expanded: true },
		args: {
			steps: [
				{ id: "scan", agent: "explorer" },
				{ id: "fix-b", agent: "worker", from: ["scan"], when: { field: "clean" } },
				{ id: "sweep", agent: "worker", from: ["scan"], items: { over: "scan.files", max: 8 } },
				{ id: "report", agent: "planner", from: ["sweep"] },
			],
		},
		result: {
			content: [{ type: "text", text: "workflow: 3 of 4 steps ran, 1 skipped." }],
			details: {
				mode: "workflow",
				total: 4,
				agentScope: "user",
				projectAgentsDir: `${CWD}/.pi/agents`,
				readOnly: false,
				budget: { runs: { used: 13, cap: 20 }, input: { used: 84_000, cap: 120_000 } },
				results: [
					run("explorer", "scan the tree for what the fix touches", {
						finalOutput: '{"clean": false, "files": ["a.ts", "b.ts"]}',
						items: [said('{"clean": false, "files": ["a.ts", "b.ts"]}')],
						finishedAt: 1_700_000_004_000,
					}),
					// The eleven the fan-out runs: nine clean, two failed, which is the tally the row prints.
					...["a.ts", "b.ts", "c.ts", "d.ts", "e.ts", "f.ts", "g.ts", "h.ts", "i.ts"].map((file) =>
						run("worker", `fix ${file}`, { finishedAt: 1_700_000_041_000 }),
					),
					run("worker", "fix j.ts", {
						exitCode: 1,
						stopReason: "error",
						errorMessage: "src/j.test.ts failed: expected 3 retries, got 2",
						finishedAt: 1_700_000_039_000,
					}),
					run("worker", "fix k.ts", {
						exitCode: 1,
						stopReason: "error",
						errorMessage: "src/k.ts: unresolved import",
						finishedAt: 1_700_000_040_000,
					}),
					run("planner", "report what moved, and what did not", { finishedAt: 1_700_000_049_000 }),
				],
				steps: [
					{ id: "scan", agent: "explorer", kind: "run", state: "ran", record: 0 },
					{
						id: "fix-b",
						agent: "worker",
						kind: "run",
						state: "skipped",
						from: ["scan"],
						reason: { field: "clean", value: false },
					},
					{
						id: "sweep",
						agent: "worker",
						kind: "fanout",
						state: "expanded",
						from: ["scan"],
						children: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
					},
					{ id: "report", agent: "planner", kind: "run", state: "ran", from: ["sweep"], record: 12 },
				],
			},
		},
	},
];
