/**
 * The two execution shapes, driven through an injected runner: single mode, workflow waves,
 * guards, fan-outs, budgets, and what the model-facing text and details carry.
 */

import { describe, expect, test } from "bun:test";
import type { Message } from "@earendil-works/pi-ai";
import { runSingleMode, runWorkflowMode, type ModeContext } from "./orchestrate.ts";
import type { RunOptions } from "./run.ts";
import type { StepSpec, SubagentArgs } from "./schema.ts";
import { createResult, emptyUsage, toRecord } from "./stream.ts";
import type { SingleResult, SubagentDetails } from "./types.ts";
import { planGraph, type PlannedGraph } from "./workflow.ts";

function messageWith(text: string): Message {
	return { role: "assistant", content: [{ type: "text", text }] } as unknown as Message;
}

function resultFor(options: RunOptions, output: string, patch: Partial<SingleResult> = {}): SingleResult {
	const result = createResult(options.agentName, options.task, {
		agentSource: "builtin",
		step: options.step,
		taskTemplate: options.taskTemplate,
		startedAt: 100,
		finishedAt: 200,
		exitCode: 0,
		...patch,
	});
	result.messages = [messageWith(output)];
	return result;
}

function context(
	args: SubagentArgs,
	run: (options: RunOptions) => Promise<SingleResult>,
	overrides: Partial<ModeContext> = {},
): ModeContext {
	return {
		run,
		args,
		defaults: {},
		defaultCwd: "/tmp/project",
		makeDetails: (results) => ({
			mode: args.steps ? "workflow" : "single",
			results: results.map(toRecord),
			total: args.steps?.length ?? 1,
		}),
		...overrides,
	};
}

function graphOf(steps: StepSpec[]): PlannedGraph {
	const planned = planGraph(steps);
	if ("error" in planned) throw new Error(planned.error);
	return planned.graph;
}

function outputText(result: { content: ReadonlyArray<{ type: string; text?: string }> }): string {
	return result.content.map((part) => (part.type === "text" ? (part.text ?? "") : "")).join("");
}

function flaggedError(result: object): boolean {
	return "isError" in result && (result as { isError?: unknown }).isError === true;
}

describe("single mode", () => {
	test("returns the final output and a record, and names a failed run", async () => {
		const seen: RunOptions[] = [];
		const ok = await runSingleMode(
			context({ agent: "worker", task: "do it", readOnly: true }, async (options) => {
				seen.push(options);
				return resultFor(options, "done");
			}),
		);
		expect(outputText(ok)).toBe("done");
		expect(flaggedError(ok)).toBe(false);
		expect(ok.details.results).toHaveLength(1);
		expect(ok.details.results[0]?.agent).toBe("worker");
		expect(seen[0]?.readOnly).toBe(true);
		expect(seen[0]?.cwd).toBeUndefined();

		const empty = await runSingleMode(context({ agent: "worker", task: "x" }, async (o) => resultFor(o, "")));
		expect(outputText(empty)).toBe("(no output)");

		const failed = await runSingleMode(
			context({ agent: "worker", task: "x" }, async (o) =>
				resultFor(o, "partial", { exitCode: 1, errorMessage: "boom" }),
			),
		);
		expect(flaggedError(failed)).toBe(true);
		expect(outputText(failed)).toBe("Agent worker failed: boom");
	});
});

describe("workflow mode", () => {
	test("walks waves, hands contracts down, fans out, skips a refused guard, and streams updates", async () => {
		const steps: StepSpec[] = [
			{ id: "scan", agent: "explorer", task: "scan files" },
			{
				id: "check",
				agent: "reviewer",
				task: "review {scan.clean}",
				from: ["scan"],
				when: { field: "scan.clean", value: true },
			},
			{
				id: "fix",
				agent: "worker",
				task: "fix {item} for {scan.clean}",
				from: ["scan"],
				items: { over: "scan.files", max: 2 },
			},
			{ id: "join", agent: "worker", task: "summarize {fix.done}", from: ["fix"] },
		];
		const calls: RunOptions[] = [];
		const updates: SubagentDetails[] = [];
		const run = async (options: RunOptions): Promise<SingleResult> => {
			calls.push(options);
			if (options.agentName === "explorer") {
				return resultFor(options, JSON.stringify({ clean: false, files: ["a.ts", "b.ts", "c.ts"] }));
			}
			if (options.task.startsWith("fix ")) {
				const partial = resultFor(options, "working", { exitCode: -1, finishedAt: undefined });
				options.onUpdate?.({ content: [], details: options.makeDetails([partial]) }, partial);
				return resultFor(options, `done ${options.task}`);
			}
			return resultFor(options, "all set");
		};

		const result = await runWorkflowMode(
			context({ steps }, run, { onUpdate: (partial) => updates.push(partial.details) }),
			graphOf(steps),
		);
		expect(flaggedError(result)).toBe(false);
		expect(calls.map((call) => call.agentName)).toEqual(["explorer", "worker", "worker", "worker"]);
		expect(calls.some((call) => call.agentName === "reviewer")).toBe(false);
		const fixTasks = calls.filter((call) => call.task.startsWith("fix ")).map((call) => call.task);
		expect(fixTasks).toEqual(["fix a.ts for false", "fix b.ts for false"]);
		expect(calls[0]?.step).toBe(1);
		expect(calls.at(-1)?.task).toBe("summarize 2");
		expect(calls.at(-1)?.step).toBe(4);

		expect(result.details.steps).toEqual([
			{ id: "scan", agent: "explorer", kind: "run", state: "ran", record: 0 },
			{
				id: "check",
				agent: "reviewer",
				kind: "run",
				state: "skipped",
				from: ["scan"],
				reason: { field: "scan.clean", value: false },
			},
			{
				id: "fix",
				agent: "worker",
				kind: "fanout",
				state: "expanded",
				from: ["scan"],
				reads: ["scan.clean"],
				children: [1, 2],
				verdict: { done: 2, failed: 0, total: 2 },
			},
			{
				id: "join",
				agent: "worker",
				kind: "run",
				state: "ran",
				from: ["fix"],
				reads: ["fix.done"],
				record: 3,
			},
		]);
		expect(result.details.results).toHaveLength(4);
		expect(result.details.budget).toBeUndefined();
		expect(result.details.total).toBe(4);

		const text = outputText(result);
		expect(text).toContain("Workflow: 3/4 steps · 1 skipped · 4 runs");
		expect(text).toContain("### [check] skipped · scan.clean=false");
		expect(text).toContain("### [fix.1] worker · completed");
		expect(text).toContain("### [join] worker · completed");
		expect(text).toContain("1 of 3 items of `fix` not dispatched (max 2).");

		expect(updates.length).toBeGreaterThan(0);
		const last = updates.at(-1);
		expect(last?.results).toHaveLength(4);
		expect(last?.steps?.map((step) => step.state)).toEqual(["ran", "skipped", "expanded", "ran"]);
	});

	test("a clean workflow counts every settled step", async () => {
		const steps: StepSpec[] = [
			{ id: "a", agent: "worker", task: "a" },
			{ id: "b", agent: "worker", task: "b", from: ["a"] },
		];
		const result = await runWorkflowMode(
			context({ steps }, async (options) => resultFor(options, options.task)),
			graphOf(steps),
		);
		expect(outputText(result)).toContain("Workflow: 2/2 steps · 2 runs");
	});

	test("a failed run starves its descendants, which say what they waited on", async () => {
		const steps: StepSpec[] = [
			{ id: "a", agent: "worker", task: "a" },
			{ id: "b", agent: "worker", task: "b", from: ["a"] },
			{ id: "c", agent: "worker", task: "c", from: ["b"] },
		];
		const calls: RunOptions[] = [];
		const result = await runWorkflowMode(
			context({ steps }, async (options) => {
				calls.push(options);
				return resultFor(options, "", { exitCode: 1, errorMessage: "nope" });
			}),
			graphOf(steps),
		);
		expect(flaggedError(result)).toBe(true);
		expect(calls).toHaveLength(1);
		expect(result.details.results).toHaveLength(1);
		expect(result.details.steps).toEqual([
			{ id: "a", agent: "worker", kind: "run", state: "ran", record: 0 },
			{ id: "b", agent: "worker", kind: "run", state: "not-reached", from: ["a"] },
			{ id: "c", agent: "worker", kind: "run", state: "not-reached", from: ["b"] },
		]);
		const text = outputText(result);
		expect(text).toContain("Workflow: 0/3 steps · 1 failed · 2 not reached · 1 run");
		expect(text).toContain("### [b] not reached · waits on a");
		expect(text).toContain("### [c] not reached · waits on b");
	});

	test("a fan-out child's failure is counted but does not starve what follows", async () => {
		const steps: StepSpec[] = [
			{ id: "scan", agent: "explorer", task: "scan" },
			{
				id: "fan",
				agent: "worker",
				task: "work {item}",
				from: ["scan"],
				items: { over: "scan.files" },
			},
			{ id: "done", agent: "worker", task: "done {fan.done}", from: ["fan"] },
		];
		const calls: RunOptions[] = [];
		const result = await runWorkflowMode(
			context({ steps }, async (options) => {
				calls.push(options);
				if (options.agentName === "explorer") {
					return resultFor(options, JSON.stringify({ files: ["a", "b"] }));
				}
				if (options.task === "work b") {
					return resultFor(options, "", { exitCode: 1, errorMessage: "bad" });
				}
				return resultFor(options, `ok ${options.task}`);
			}),
			graphOf(steps),
		);
		expect(flaggedError(result)).toBe(true);
		expect(calls.at(-1)?.task).toBe("done 1");
		expect(result.details.steps?.[1]).toEqual({
			id: "fan",
			agent: "worker",
			kind: "fanout",
			state: "expanded",
			from: ["scan"],
			children: [1, 2],
			verdict: { done: 1, failed: 1, total: 2 },
		});
		expect(result.details.steps?.[2]).toEqual({
			id: "done",
			agent: "worker",
			kind: "run",
			state: "ran",
			from: ["fan"],
			reads: ["fan.done"],
			record: 3,
		});
		const text = outputText(result);
		expect(text).toContain("Workflow: 2/3 steps · 1 failed · 4 runs");
		expect(text).toContain("### [fan.2] worker · failed");
		expect(text).toContain("### [done] worker · completed");
	});

	test("the run budget skips the runs nobody starts and reports what was spent", async () => {
		const steps: StepSpec[] = [
			{ id: "a", agent: "worker", task: "a" },
			{ id: "b", agent: "worker", task: "b" },
			{ id: "c", agent: "worker", task: "c" },
		];
		const calls: RunOptions[] = [];
		const result = await runWorkflowMode(
			context({ steps, budget: { runs: 2 } }, async (options) => {
				calls.push(options);
				return resultFor(options, options.task);
			}),
			graphOf(steps),
		);
		expect(flaggedError(result)).toBe(false);
		expect(calls).toHaveLength(2);
		expect(result.details.results).toHaveLength(2);
		expect(result.details.budget).toEqual({ runs: { used: 2, cap: 2 } });
		expect(result.details.steps?.[2]).toEqual({
			id: "c",
			agent: "worker",
			kind: "run",
			state: "skipped",
			reason: { field: "budget", value: "2 runs" },
		});
		expect(outputText(result)).toContain("Workflow: 2/3 steps · 1 skipped · 2 runs");
		expect(outputText(result)).toContain("### [c] skipped · budget=2 runs");
	});

	test("the run budget reports the fan-out items it does not dispatch", async () => {
		const steps: StepSpec[] = [
			{ id: "scan", agent: "explorer", task: "scan" },
			{ id: "fan", agent: "worker", task: "work {item}", from: ["scan"], items: { over: "scan.files" } },
		];
		const calls: RunOptions[] = [];
		const result = await runWorkflowMode(
			context({ steps, budget: { runs: 2 } }, async (options) => {
				calls.push(options);
				if (options.agentName === "explorer") {
					return resultFor(options, JSON.stringify({ files: ["a", "b", "c"] }));
				}
				return resultFor(options, `done ${options.task}`);
			}),
			graphOf(steps),
		);
		expect(flaggedError(result)).toBe(false);
		expect(calls).toHaveLength(2);
		expect(result.details.steps?.[1]).toMatchObject({
			id: "fan",
			state: "expanded",
			children: [1],
			verdict: { done: 1, failed: 0, total: 1 },
		});
		const text = outputText(result);
		expect(text).toContain("Workflow: 2/2 steps · 2 runs");
		expect(text).toContain("2 of 3 items of `fan` not dispatched (budget 2 runs).");
	});

	test("the input budget stops between waves and never kills the wave that crossed it", async () => {
		const steps: StepSpec[] = [
			{ id: "a", agent: "worker", task: "a" },
			{ id: "b", agent: "worker", task: "b", from: ["a"] },
		];
		const calls: RunOptions[] = [];
		const result = await runWorkflowMode(
			context({ steps, budget: { input: 1000 } }, async (options) => {
				calls.push(options);
				return resultFor(options, "spent", { usage: { ...emptyUsage(), input: 1200 } });
			}),
			graphOf(steps),
		);
		expect(calls).toHaveLength(1);
		expect(result.details.budget).toEqual({ input: { used: 1200, cap: 1000 } });
		expect(result.details.steps?.[1]).toEqual({
			id: "b",
			agent: "worker",
			kind: "run",
			state: "skipped",
			from: ["a"],
			reason: { field: "budget", value: "1000 in" },
		});
		expect(result.details.results[0]?.usage.input).toBe(1200);
		expect(outputText(result)).toContain("### [b] skipped · budget=1000 in");
	});
});
