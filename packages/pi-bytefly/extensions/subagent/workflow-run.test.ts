/**
 * Workflow mode over an injected runner: the waves, the three fates, and the budget.
 *
 * Every case here is a graph the block already draws a fixture for — a guard that says no, a
 * fan-out that loses a child and still feeds, a failed step that starves what waits on it — driven
 * with a scripted child so the assertions are about what the mode decided, not about a process.
 */

import { describe, expect, test } from "bun:test";
import { runWorkflowMode, type ModeContext } from "./orchestrate.ts";
import { planGraph } from "./workflow.ts";
import type { RunOptions } from "./run.ts";
import type { StepSpec, SubagentArgs } from "./schema.ts";
import { createResult, emptyUsage } from "./stream.ts";
import type { SingleResult, StepView } from "./types.ts";
import {
	assistantMessage,
	detailsOf,
	fakeToolCtx,
	registerSubagentTool,
} from "../../../../test/helpers/fixtures/subagent.ts";
import { callTool, resultText } from "../../../../test/helpers/tools.ts";

/** A child that finished, saying `text`, and reporting the tokens a run costs. */
function completed(options: RunOptions, text: string): SingleResult {
	return {
		...createResult(options.agentName, options.task, {
			exitCode: 0,
			step: options.step,
			usage: { ...emptyUsage(), input: 10, turns: 1 },
		}),
		messages: [assistantMessage(text, { input: 10 })],
	};
}

/** A child that failed, with the one line that explains it. */
function failed(options: RunOptions, message: string): SingleResult {
	return {
		...createResult(options.agentName, options.task, {
			exitCode: 1,
			stopReason: "error",
			errorMessage: message,
			step: options.step,
			usage: { ...emptyUsage(), input: 10, turns: 1 },
		}),
		messages: [assistantMessage("", { input: 10 })],
	};
}

/** What a fake child said, keyed by the task it was given rather than by its order. */
type Script = (options: RunOptions) => SingleResult;

/** Run a graph and hand back both the tool result and what the children were asked. */
async function runGraph(steps: StepSpec[], args: Partial<SubagentArgs>, script: Script) {
	const asked: RunOptions[] = [];
	const run = async (options: RunOptions) => {
		asked.push(options);
		return script(options);
	};
	const planned = planGraph(steps);
	if ("error" in planned) throw new Error(planned.error);
	const ctx: ModeContext = {
		run: run as never,
		args: { steps, ...args },
		defaults: {},
		defaultCwd: "/repo",
		makeDetails: (results) => detailsOf("workflow", results),
	};
	const result = await runWorkflowMode(ctx, planned.graph);
	const views: StepView[] = result.details?.steps ?? [];
	const view = (id: string): StepView => {
		const found = views.find((candidate) => candidate.id === id);
		if (found === undefined) throw new Error(`no step ${id} in the block: ${views.map((v) => v.id).join(", ")}`);
		return found;
	};
	return { result, asked, views, view, runs: result.details?.results ?? [] };
}

/** The ledger's own graph: scan, a guarded fix, a fan-out over the files, then a report. */
const LEDGER: StepSpec[] = [
	{ id: "scan", agent: "explorer", task: "find what is broken" },
	{ id: "fix-a", agent: "worker", task: "fix {scan.files}", from: ["scan"] },
	{ id: "fix-b", agent: "worker", task: "fix the rest", from: ["scan"], when: { field: "scan.clean", value: false } },
	{ id: "sweep", agent: "worker", task: "sweep {item}", from: ["scan"], items: { over: "scan.files" } },
	{ id: "report", agent: "planner", task: "report on {previous}", from: ["sweep"] },
];

const CLEAN = '{"clean":false,"files":["a.ts","b.ts"]}';
/** The same graph's other branch: nothing to fix, so the guarded step stands down. */
const ALREADY_CLEAN = '{"clean":true,"files":["a.ts","b.ts"]}';

describe("a guard decides a step at run time", () => {
	test("a step whose guard holds runs, and its sibling waits for nothing", async () => {
		const { view, runs } = await runGraph(LEDGER, {}, (options) =>
			options.agentName === "explorer" ? completed(options, CLEAN) : completed(options, "done"),
		);
		expect(view("scan").state).toBe("ran");
		expect(view("fix-a").state).toBe("ran");
		expect(view("fix-b").state).toBe("ran");
		// scan, fix-a, fix-b, the fan-out's two runs, report.
		expect(runs).toHaveLength(6);
	});

	test("a guard that says no is a skip, and the reason is the fact it read", async () => {
		const { view, runs } = await runGraph(LEDGER, {}, (options) =>
			options.agentName === "explorer" ? completed(options, ALREADY_CLEAN) : completed(options, "done"),
		);
		expect(view("fix-b").state).toBe("skipped");
		// The reason is the fact the guard read, in the block's own words — never the rule.
		expect(view("fix-b").reason).toEqual({ field: "scan.clean", value: true });
		expect(runs).toHaveLength(5);
	});

	test("a skipped step's descendants are not reached, and say what they wait on", async () => {
		const steps: StepSpec[] = [
			{ id: "scan", agent: "explorer", task: "scan" },
			{ id: "fix", agent: "worker", task: "fix", from: ["scan"], when: { field: "clean", value: true } },
			{ id: "report", agent: "planner", task: "report", from: ["fix"] },
		];
		const { view, runs } = await runGraph(steps, {}, (options) => completed(options, '{"clean":false}'));
		expect(view("fix").state).toBe("skipped");
		expect(view("report").state).toBe("not-reached");
		expect(view("report").from).toEqual(["fix"]);
		expect(runs).toHaveLength(1);
	});

	test("the task a step is given carries the field it asked for, not the parent's whole reply", async () => {
		const steps: StepSpec[] = [
			{ id: "scan", agent: "explorer", task: "scan" },
			{ id: "fix", agent: "worker", task: "fix {scan.files}", from: ["scan"] },
		];
		const { asked, view } = await runGraph(steps, {}, (options) => completed(options, CLEAN));
		expect(asked.find((options) => options.agentName === "worker")?.task).toBe('fix ["a.ts","b.ts"]');
		expect(view("fix").reads).toEqual(["scan.files"]);
	});
});

describe("a fan-out is a survey, not a gate", () => {
	test("its width comes from the array the parent's reply held", async () => {
		const { view, asked } = await runGraph(LEDGER, {}, (options) =>
			options.agentName === "explorer" ? completed(options, CLEAN) : completed(options, "done"),
		);
		expect(view("sweep").kind).toBe("fanout");
		expect(view("sweep").state).toBe("expanded");
		expect(view("sweep").children).toHaveLength(2);
		expect(asked.filter((options) => options.task.startsWith("sweep ")).map((options) => options.task)).toEqual([
			"sweep a.ts",
			"sweep b.ts",
		]);
	});

	test("a failed child is a tally, and the step below it still runs", async () => {
		const { view, runs } = await runGraph(LEDGER, {}, (options) => {
			if (options.agentName === "explorer") return completed(options, CLEAN);
			if (options.task === "sweep b.ts") return failed(options, "src/b.ts: unresolved import");
			return completed(options, "done");
		});
		expect(view("sweep").verdict).toEqual({ done: 1, failed: 1, total: 2 });
		expect(view("report").state).toBe("ran");
		expect(runs).toHaveLength(6);
	});

	test("an empty array runs nothing, and is not a skip", async () => {
		const steps: StepSpec[] = [
			{ id: "scan", agent: "explorer", task: "scan" },
			{ id: "sweep", agent: "worker", task: "sweep {item}", from: ["scan"], items: { over: "scan.files" } },
		];
		const { view } = await runGraph(steps, {}, (options) => completed(options, '{"files":[]}'));
		expect(view("sweep").state).toBe("expanded");
		expect(view("sweep").children).toEqual([]);
	});

	test("a field that is not an array is a skip carrying what it read", async () => {
		const steps: StepSpec[] = [
			{ id: "scan", agent: "explorer", task: "scan" },
			{ id: "sweep", agent: "worker", task: "sweep {item}", from: ["scan"], items: { over: "scan.files" } },
		];
		const { view } = await runGraph(steps, {}, (options) => completed(options, '{"files":"a.ts"}'));
		expect(view("sweep")).toMatchObject({ state: "skipped", reason: { field: "scan.files", value: "a.ts" } });
	});
});

describe("a failed run step starves what waits on it", () => {
	test("nothing below it is dispatched, and each says whose fault it was", async () => {
		const steps: StepSpec[] = [
			{ id: "scan", agent: "explorer", task: "scan" },
			{ id: "fix", agent: "worker", task: "fix", from: ["scan"] },
			{ id: "report", agent: "planner", task: "report", from: ["fix"] },
		];
		const { view, runs, result } = await runGraph(steps, {}, (options) =>
			options.agentName === "explorer" ? failed(options, "explorer died") : completed(options, "done"),
		);
		expect(runs).toHaveLength(1);
		expect(view("fix").state).toBe("not-reached");
		expect(view("report").state).toBe("not-reached");
		expect(result.isError).toBe(true);
	});
});

describe("the budget stops the call between waves", () => {
	test("a declared run cap leaves the rest skipped, with the cap named", async () => {
		const { view, runs } = await runGraph(LEDGER, { budget: { runs: 3 } }, (options) =>
			options.agentName === "explorer" ? completed(options, CLEAN) : completed(options, "done"),
		);
		expect(runs).toHaveLength(3);
		expect(view("report").state).toBe("skipped");
		expect(view("report").reason).toEqual({ field: "budget", value: "3 runs" });
	});

	test("the details carry the cap the caller declared, and only that", async () => {
		const declared = await runGraph(LEDGER, { budget: { runs: 4 } }, (options) =>
			options.agentName === "explorer" ? completed(options, CLEAN) : completed(options, "done"),
		);
		expect(declared.result.details?.budget?.runs).toEqual({ used: 4, cap: 4 });
		expect(declared.result.details?.budget?.input).toBeUndefined();

		const undeclared = await runGraph(LEDGER, {}, (options) =>
			options.agentName === "explorer" ? completed(options, CLEAN) : completed(options, "done"),
		);
		expect(undeclared.result.details?.budget).toBeUndefined();
	});

	test("an input cap is read when the wave settles, so the wave that crossed it still finished", async () => {
		const { view, runs } = await runGraph(LEDGER, { budget: { input: 50 } }, (options) =>
			options.agentName === "explorer" ? completed(options, CLEAN) : completed(options, "done"),
		);
		// wave 1 spends 30 input tokens and crosses the 50 cap with wave 0 — the wave finishes whole.
		expect(runs.length).toBeGreaterThan(1);
		expect(view("report").state).toBe("skipped");
		expect(view("report").reason).toEqual({ field: "budget", value: "50 in" });
	});
});

describe("the block and the text", () => {
	test("a cycle is refused as a sentence, before anything is reserved or spawned", async () => {
		let ran = 0;
		const tool = registerSubagentTool(async (options) => {
			ran += 1;
			return completed(options, "{}");
		});
		const result = await callTool(
			tool,
			{
				steps: [
					{ id: "a", agent: "worker", task: "a", from: ["b"] },
					{ id: "b", agent: "worker", task: "b", from: ["a"] },
				],
			},
			fakeToolCtx(),
		);
		expect(resultText(result)).toContain("cycle");
		// No block: a refusal is a sentence, not a workflow with no rows in it.
		expect(result.details.steps).toBeUndefined();
		expect(ran).toBe(0);
	});

	test("every record a row names is the record it owns", async () => {
		const { view, runs } = await runGraph(LEDGER, {}, (options) =>
			options.agentName === "explorer" ? completed(options, CLEAN) : completed(options, "done"),
		);
		expect(runs[view("scan").record ?? -1]?.agent).toBe("explorer");
		for (const child of view("sweep").children ?? []) expect(runs[child]?.task.startsWith("sweep ")).toBe(true);
		expect(runs[view("report").record ?? -1]?.task).toContain("report on");
	});

	test("the text leads with the rollup, names each run, and quotes a failure", async () => {
		const { result } = await runGraph(LEDGER, {}, (options) => {
			if (options.agentName === "explorer") return completed(options, CLEAN);
			if (options.task === "sweep b.ts") return failed(options, "src/b.ts: unresolved import");
			return completed(options, "done");
		});
		const text = result.content[0] && "text" in result.content[0] ? result.content[0].text : "";
		// A failed child is the fan-out's tally, so the rollup counts that step as one the workflow
		// did not do — the block's own rule, and why the text and the block never disagree.
		expect(text).toContain("Workflow: 4/5 steps · 6 runs");
		expect(text).toContain("### [scan] explorer · completed");
		expect(text).toContain("### [sweep.2] worker · failed");
		expect(text).toContain("src/b.ts: unresolved import");
		expect(result.isError).toBe(true);
	});
});
