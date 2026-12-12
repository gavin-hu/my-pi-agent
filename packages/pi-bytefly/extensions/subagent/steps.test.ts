/**
 * The workflow view: the five laws the design settled, and the two views that draw them.
 *
 * The laws are the reason this suite exists rather than more cases in `render.test.ts` (which is at
 * its ledger row): a row with no process draws no verdict, a fan-out is one row, the rollup counts
 * steps while the footer counts runs, the call degrades before it clips, and `skipped` is never the
 * same word as `not reached`. Everything else here holds a shape the design note spelled out — the
 * budget fact, the contract row, the dotted children.
 */

import { describe, expect, test } from "bun:test";
import { Container } from "@earendil-works/pi-tui";
import { ARROW } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { LinesAtWidth } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { assistantMessage, runRecord } from "../../../../test/helpers/fixtures/subagent.ts";
import { fakeTheme } from "../../../../test/helpers/fakes.ts";
import { expandedSteps, collapsedStepsText, workflowCall } from "./steps.ts";
import type { RunRecord, StepView, SubagentDetails, WorkflowBudget } from "./types.ts";

const theme = fakeTheme;

/** Fixed render time, so a running row's spinner frame never depends on the wall clock. */
const NOW = 1_000_000;

/** One finished run, as the details keep it. */
function ran(agent: string, overrides: Parameters<typeof runRecord>[0] = {}): RunRecord {
	return runRecord({ agent, ...overrides });
}

/** One failed run: the exit code is what the record's verdict reads. */
function failed(agent: string, message = "check failed"): RunRecord {
	return runRecord({ agent, exitCode: 1, stopReason: "error", errorMessage: message });
}

/** A details whose whole graph is the steps a test hands it. */
function details(steps: StepView[], results: RunRecord[], budget?: WorkflowBudget): SubagentDetails {
	return { mode: "workflow", results, steps, total: steps.length, ...(budget === undefined ? {} : { budget }) };
}

/** The collapsed view's rows, at a width. */
function collapsed(detailsOf: SubagentDetails, width = 80): string[] {
	return new LinesAtWidth(collapsedStepsText(detailsOf, theme, NOW, width)).render(width);
}

/** The expanded view's rows, at a width. */
function expanded(detailsOf: SubagentDetails, width = 80): readonly string[] {
	const container = new Container();
	expandedSteps(container, detailsOf, theme, NOW);
	return container.render(width);
}

/** The one row a fragment names, or "" when it names none — a row, never a wrapped line. */
function rowWith(rows: readonly string[], fragment: string): string {
	return rows.find((row) => row.includes(fragment)) ?? "";
}

/** The marks a verdict may wear; `–` is the absence of one, so it is not here. */
const VERDICTS = ["✓", "✗", "⊘", "⠋"];

describe("the law: a row with no verdict glyph is not a process", () => {
	test("a skipped step draws no verdict, and says which predicate said no", () => {
		const rows = collapsed(
			details(
				[
					{ id: "scan", agent: "explorer", kind: "run", state: "ran", record: 0 },
					{ id: "fix-b", agent: "worker", kind: "run", state: "skipped", reason: { field: "clean", value: true } },
				],
				[ran("explorer")],
			),
		);
		const row = rowWith(rows, "fix-b");
		expect(row.startsWith("–"), "the row wears `–`, not a verdict").toBe(true);
		for (const verdict of VERDICTS) expect(row).not.toContain(verdict);
		expect(row).toContain("skipped");
		expect(row).toContain("clean=true");
	});

	test("a fan-out's group header wears no verdict either", () => {
		// `⇉` is not a mark a process earns: the header stands for eleven runs and owns none of them.
		const rows = collapsed(
			details(
				[{ id: "fan", agent: "worker", kind: "fanout", state: "expanded", children: [0, 1] }],
				[ran("worker"), ran("worker")],
			),
		);
		const header = rows.find((row) => row.includes("⇉")) ?? "";
		expect(header).toContain("⇉");
		expect(header).toContain("×2");
		for (const verdict of VERDICTS) expect(header).not.toContain(verdict);
	});
});

describe("the law: a fan-out of 11 draws one row", () => {
	/** Eleven runs: nine clean, two failed, which is the ledger's worst fan-out. */
	const fanOut = details(
		[{ id: "fan", agent: "worker", kind: "fanout", state: "expanded", children: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }],
		[...Array(9)].map(() => ran("worker")).concat([failed("worker"), failed("worker")]),
	);

	test("collapsed, its runs are a count on the one row it draws", () => {
		const rows = collapsed(fanOut);
		expect(rows.filter((row) => row.includes("worker"))).toHaveLength(1);
		expect(rowWith(rows, "worker")).toContain("×11");
		expect(rows.join("\n")).not.toContain("4.1");
	});

	test("its tally counts the runs, and the first error is the only child row drawn", () => {
		const rows = collapsed(fanOut);
		expect(rowWith(rows, "9/11")).toContain("2 failed");
		expect(rows.filter((row) => row.includes("Error:")).length).toBe(1);
	});

	test("expanded, its children are dotted so a child never takes a step's number", () => {
		const rows = expanded(fanOut);
		const children = rows.filter((row) => /^[✓✗⊘] 1\.\d+ /.test(row));
		expect(children).toHaveLength(11);
		expect(rows.join("\n")).toContain(" 1.11 ");
		expect(children.some((row) => / 11\. /.test(row))).toBe(false);
	});
});

describe("the law: the rollup counts steps, the footer counts runs", () => {
	const three = details(
		[
			{ id: "scan", agent: "explorer", kind: "run", state: "ran", record: 0 },
			{ id: "fan", agent: "worker", kind: "fanout", state: "expanded", children: [1, 2] },
			{ id: "report", agent: "planner", kind: "run", state: "ran", record: 3 },
		],
		[ran("explorer"), ran("worker"), ran("worker"), ran("planner")],
	);

	test("the fraction is steps and the total is processes, and neither borrows the other's noun", () => {
		const rows = collapsed(three);
		expect(rows[0]).toContain("3/3 steps");
		expect(rows[0]).not.toContain("runs");
		expect(rowWith(rows, "Total (")).toContain("Total (4 runs)");
	});

	test("a failed step moves the numerator without moving the denominator", () => {
		const rows = collapsed(
			details(
				[
					{ id: "scan", agent: "explorer", kind: "run", state: "ran", record: 0 },
					{ id: "fix", agent: "worker", kind: "run", state: "ran", record: 1 },
				],
				[ran("explorer"), failed("worker")],
			),
		);
		expect(rows[0]).toContain("1/2 steps");
		expect(rows[0]).toContain("1 failed");
	});
});

describe("the law: skipped and not reached differ by word", () => {
	const both = details(
		[
			{ id: "fix-a", agent: "worker", kind: "run", state: "ran", record: 0 },
			{ id: "fix-b", agent: "worker", kind: "run", state: "skipped", reason: { field: "clean", value: false } },
			{ id: "report", agent: "planner", kind: "run", state: "not-reached", from: ["fix-a"] },
		],
		[failed("worker")],
	);

	test("each says its own fact, and neither says the other's", () => {
		const rows = collapsed(both);
		const skipped = rowWith(rows, "fix-b");
		const unreached = rowWith(rows, "report");
		expect(skipped).toContain("skipped");
		expect(skipped).not.toContain("not reached");
		expect(unreached).toContain("not reached");
		expect(unreached).not.toContain("skipped");
	});

	test("a step that was never asked says what it is waiting on", () => {
		expect(rowWith(collapsed(both), "report")).toContain("waits on fix-a");
	});
});

describe("the law: the call degrades rather than clips", () => {
	/** A five-step graph with a fan-out: the call's two optional rows. */
	const request = {
		steps: [
			{ id: "scan", agent: "explorer" },
			{ id: "fix-a", agent: "worker", from: ["scan"] },
			{ id: "fix-b", agent: "worker", from: ["scan"], when: { field: "clean" } },
			{ id: "verify", agent: "reviewer", from: ["fix-a", "fix-b"] },
			{ id: "report", agent: "planner", from: ["scan"], items: { over: "scan.files", max: 8 } },
		],
	};

	test("the label carries the counts, which is what survives a narrow block", () => {
		const call = workflowCall(request, theme);
		expect(call?.label).toBe("workflow · 5 steps · 1 fan-out");
	});

	test("at 45 columns the graph is dropped whole, and the fan-out's row is what is left", () => {
		const wide = workflowCall(request, theme);
		const narrow = workflowCall(request, theme, 20);
		expect(wide?.rows).toHaveLength(2);
		expect(narrow?.rows).toHaveLength(1);
		expect(narrow?.rows[0]).toContain("1..8");
	});

	test("the call is three rows at most, whatever the graph holds", () => {
		const call = workflowCall(request, theme);
		expect((call?.rows.length ?? 0) + 1).toBeLessThanOrEqual(3);
	});

	test("names past the third are counted, as a call's row counts them", () => {
		const many = workflowCall({ steps: ["a", "b", "c", "d", "e"].map((id) => ({ id, agent: "worker" })) }, theme);
		expect(many?.rows[0]).toContain("+2");
	});

	test("two steps that name no parent are siblings, and a parented step follows an arrow", () => {
		// A batch is what `tasks[]` used to be, and its steps have no order to draw: the row says
		// `∥`, where `from` says `→`. One arrow for the whole graph was the retired shape's claim.
		const batch = workflowCall(
			{
				steps: [
					{ id: "calls", agent: "explorer" },
					{ id: "tests", agent: "worker" },
				],
			},
			theme,
		);
		expect(batch?.rows[0]).toContain("calls");
		expect(batch?.rows[0]).toContain("tests");
		expect(batch?.rows[0]).not.toContain(ARROW);

		const chained = workflowCall(
			{
				steps: [
					{ id: "find", agent: "explorer" },
					{ id: "fix", agent: "worker", from: ["find"] },
				],
			},
			theme,
		);
		expect(chained?.rows[0]).toContain(ARROW);
	});

	test("a request that is not a graph draws nothing, so the single run owns the call", () => {
		expect(workflowCall(undefined, theme)).toBeUndefined();
		expect(workflowCall({ steps: [] }, theme)).toBeUndefined();
		expect(workflowCall({ steps: [{ agent: "worker" }] }, theme)).toBeUndefined();
	});
});

describe("the block's other facts", () => {
	test("a declared budget is one faint fact, and a budget nobody declared draws none", () => {
		const withBudget = collapsed(
			details([{ id: "scan", agent: "explorer", kind: "run", state: "ran", record: 0 }], [ran("explorer")], {
				runs: { used: 14, cap: 20 },
				input: { used: 84_000, cap: 120_000 },
			}),
		);
		expect(withBudget.join("\n")).toContain("budget: 14/20 runs · 84k/120k in");
		const without = collapsed(
			details([{ id: "scan", agent: "explorer", kind: "run", state: "ran", record: 0 }], [ran("explorer")]),
		);
		expect(without.join("\n")).not.toContain("budget:");
	});

	test("the expanded block draws the contract a step's output parsed as", () => {
		const rows = expanded(
			details(
				[{ id: "scan", agent: "explorer", kind: "run", state: "ran", record: 0 }],
				[ran("explorer", { messages: [assistantMessage('{"clean": false, "files": ["a.ts", "b.ts"]}')] })],
			),
		);
		expect(rows.join("\n")).toContain('⇒ contract {"clean":false,"files":["a.ts","b.ts"]}');
	});

	test("the expanded block draws what a step feeds, and a fan-out's items with it", () => {
		const rows = expanded(
			details(
				[{ id: "fan", agent: "worker", kind: "fanout", state: "expanded", from: ["scan"], children: [0, 1] }],
				[ran("worker"), ran("worker")],
			),
		);
		expect(rows.join("\n")).toContain("↳ feeds: scan, items(worker ×2)");
	});

	test("a fan-out whose runs feed one step says so with a tail fact, never a mark", () => {
		const rows = expanded(
			details(
				[
					{ id: "fan", agent: "worker", kind: "fanout", state: "expanded", children: [0, 1] },
					{ id: "report", agent: "planner", kind: "run", state: "ran", from: ["fan"], record: 2 },
				],
				[ran("worker"), ran("worker"), ran("planner")],
			),
		);
		expect(rows.join("\n")).toContain("⇇ fan-in: report");
	});

	test("a step whose record is missing from results draws no row it cannot back", () => {
		const rows = collapsed(details([{ id: "scan", agent: "explorer", kind: "run", state: "ran", record: 7 }], []));
		expect(rowWith(rows, "scan").startsWith("–")).toBe(true);
		expect(rows.join("\n")).toContain("Total (0 runs)");
	});
});
