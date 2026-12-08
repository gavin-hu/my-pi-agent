/**
 * The gate's plan: which chain a `check` runs, and why it is that one.
 *
 * The subject here is a decision rather than a process — `planFor` is pure, so what the gate would
 * run is a case and not a comment. What the cases hold, in order of what breaks quietly:
 *
 * - **the ordinary plan is exactly four commands** — format, types, `--changed=main`, and the `test/`
 *   sweeps, the last two over the browser tier. Without this one a later edit can drop a step and
 *   every other case still passes, which is the failure #745 exists to prevent: a `check` that has
 *   quietly become the fast half.
 * - **format and types are in every plan**, asked for or widened anyway, because they are what a
 *   landing owes whatever the tests cost.
 * - **the budget rides every test command**, so a narrower plan cannot lose the timeout the one
 *   `CASE_BUDGET_MS` states.
 * - **each widening has its own case**: `--all`, no branch diff, a runner file, and a `git` read that
 *   failed. The last is the one where a wrong answer silently skips the suites a change selects.
 * - **the closing line is the run's own**, and it is the case with no process: `run` ends in
 *   `process.exit`, so the seam is `summaryLine`, driven with the step that would have red'd. A
 *   closing line naming the wrong gate is what is held here, because a transcript read through `tail`
 *   keeps that line and nothing above it.
 */

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { BROWSER_SUITES } from "../test/helpers/browser-suites.ts";
import { CASE_BUDGET_MS } from "../test/helpers/budget.ts";
import {
	display,
	type Facts,
	hintFor,
	lanesOf,
	PARALLEL_HINT_MS,
	parseParallel,
	planFor,
	type Plan,
	RUNNER_FILES,
	SELECTION_FILES,
	summaryLine,
	WORKER_CAP,
	workersFor,
} from "./check.ts";

/** A branch that changed one leaf module. */
const LEAF: Facts = { changed: ["lib/shared/workflow/verify.ts"] };

/** A suite no other suite imports, so the case that runs the runner recurses into nothing. */
const LEAF_SUITE = "lib/kernel/core/files.test.ts";

/**
 * The machine every case measures against.
 *
 * A worker count is read off the box, so a plan that chose it from the box would make every case here
 * depend on the machine that ran it. Eight cores, so the cap is what a large plan hits.
 */
const BOX: Facts = { cores: 8 };

/** The commands as `display` spells them, which is what a reader sees and what a case can read. */
function lines(facts: Facts): string[] {
	return planFor({ ...BOX, ...facts }).commands.map((command) => display(command));
}

/** Every `bun test` line in a plan, so the budget can be asked of all of them. */
function testLines(facts: Facts): string[] {
	return lines(facts).filter((line) => line.startsWith("bun test"));
}

describe("the ordinary gate", () => {
	test("is format, types, this branch's suites, and the tree's sweeps, and nothing else", () => {
		const plan = planFor({ ...BOX, ...LEAF });
		expect(plan.commands).toHaveLength(4);
		expect(display(plan.commands[0] ?? [])).toBe("bun run check:format");
		expect(display(plan.commands[1] ?? [])).toBe("bun run check:types");
		// No tier and no ignore flag: the selection the graph makes is the selection that runs, and a
		// page suite the change reaches is a suite the gate pays for.
		expect(display(plan.commands[2] ?? [])).toBe(`bun test --timeout ${CASE_BUDGET_MS} --parallel=4 --changed=main`);
		expect(display(plan.commands[3] ?? [])).toBe(`bun test --timeout ${CASE_BUDGET_MS} --parallel=4 test/`);
	});

	test("says nothing about widening, because it did not widen", () => {
		expect(planFor(LEAF).why).toBeUndefined();
	});

	test("the sweeps, which no import graph can select", () => {
		// The tree contracts read files rather than import them, so `--changed` cannot see them. Dropping
		// this command would leave a docs change gated by nothing at all.
		expect(testLines(LEAF).filter((line) => line.endsWith(" test/"))).toHaveLength(1);
	});
});

describe("every plan", () => {
	const plans: Array<[string, Facts]> = [
		["the ordinary branch", LEAF],
		["--all", { all: true, changed: ["lib/shared/workflow/verify.ts"] }],
		["no branch diff", { changed: [] }],
		["a runner change", { changed: ["package.json"] }],
		["an unreadable diff", { changed: undefined }],
		["nothing known at all", {}],
	];

	for (const [what, facts] of plans) {
		test(`${what} starts with format and types`, () => {
			// A gate that lost this half would be faster and would stop being a gate.
			expect(lines(facts).slice(0, 2)).toEqual(["bun run check:format", "bun run check:types"]);
		});

		test(`${what} runs at least one test command, under the one budget`, () => {
			const tests = testLines(facts);
			expect(tests.length).toBeGreaterThan(0);
			for (const line of tests) expect(line).toContain(`--timeout ${CASE_BUDGET_MS}`);
		});
	}
});

describe("what widens the gate", () => {
	test("--all runs the full sweep", () => {
		expect(lines({ all: true, changed: ["lib/shared/workflow/verify.ts"] })).toEqual([
			"bun run check:format",
			"bun run check:types",
			`bun test --timeout ${CASE_BUDGET_MS} --parallel=4`,
		]);
		expect(planFor({ all: true, changed: [] }).why).toContain("check:all");
	});

	test("a tree with no branch to narrow against runs the full sweep", () => {
		expect(testLines({ changed: [] })).toEqual([`bun test --timeout ${CASE_BUDGET_MS} --parallel=4`]);
		expect(planFor({ changed: [] }).why).toContain("no branch to narrow against");
	});

	test("a runner file runs the full sweep, naming the file", () => {
		const facts: Facts = { changed: ["docs/tutorials/first-board.md", "test/helpers/preload.ts"] };
		expect(testLines(facts)).toEqual([`bun test --timeout ${CASE_BUDGET_MS} --parallel=4`]);
		expect(planFor(facts).why).toContain("`test/helpers/preload.ts`");
	});

	test("a diff that could not be read runs the full sweep rather than guessing narrow", () => {
		// A shallow clone, a detached HEAD, or a repository whose default branch is elsewhere has no
		// `main`. Narrowing here would skip exactly the suites the change reaches.
		expect(testLines({ changed: undefined })).toEqual([`bun test --timeout ${CASE_BUDGET_MS} --parallel=4`]);
		expect(planFor({ changed: undefined }).why).toContain("could not be read");
		expect(testLines({})).toEqual([`bun test --timeout ${CASE_BUDGET_MS} --parallel=4`]);
	});

	test("the runner is the files the test invocation is made of", () => {
		expect([...RUNNER_FILES].sort()).toEqual([
			"bun.lock",
			"bunfig.toml",
			"package.json",
			"scripts/check.ts",
			"test/gates/registry.ts",
			"test/helpers/browser-suites.ts",
			"test/helpers/preload.ts",
			"tsconfig.json",
		]);
		// The layer's declaration is the one path in the union that is *data*: it plans the layer it
		// declares, and its own answer is the next describe block.
		const logic = RUNNER_FILES.filter((path) => !SELECTION_FILES.includes(path));
		for (const path of logic)
			expect(testLines({ changed: [path] })).toEqual([`bun test --timeout ${CASE_BUDGET_MS} --parallel=4`]);
	});
});

describe("a declaration change", () => {
	/** The layer's list, and a suite file a branch adding a row would carry beside it. */
	const DECLARATION = "test/helpers/browser-suites.ts";
	const ADDED_SUITE = "extensions/board/view/hold.test.ts";

	test("adding a row for a suite this branch names keeps the ordinary chain", () => {
		// The branch's own diff carries the suite the row declares, so `--changed=main` runs it: the
		// declaration adds nothing the gate is not already paying for.
		const plan = planFor({ ...BOX, changed: [DECLARATION, ADDED_SUITE] });
		expect(plan.commands).toHaveLength(4);
		expect(display(plan.commands[2] ?? [])).toBe(`bun test --timeout ${CASE_BUDGET_MS} --parallel=4 --changed=main`);
		expect(display(plan.commands[3] ?? [])).toBe(`bun test --timeout ${CASE_BUDGET_MS} --parallel=4 test/`);
		expect(plan.why).toContain("adds rows");
	});

	test("removing or moving a row runs the layer it declares, under the one budget", () => {
		// A removal changes coverage, not just the diff: the suites the declaration still names are the
		// honest set, and they ride the fourth command as the paths the law reads.
		const plan = planFor({ ...BOX, changed: [DECLARATION], selectionRemoved: true });
		expect(plan.commands).toHaveLength(5);
		expect((plan.commands[3] ?? []).filter((entry) => entry.endsWith(".test.ts"))).toEqual([...BROWSER_SUITES].sort());
		for (const line of plan.commands.slice(2).map((command) => display(command))) {
			expect(line).toContain(`--timeout ${CASE_BUDGET_MS}`);
		}
		expect(display(plan.commands[4] ?? [])).toBe(`bun test --timeout ${CASE_BUDGET_MS} --parallel=4 test/`);
		expect(plan.why).toContain("lost a row");
	});

	test("a runner-logic file in the same diff wins over the selection list", () => {
		// The case the split can get wrong while looking right: a card that adds a suite row and edits
		// the runner in one branch must run everything, whatever the declaration says.
		const plan = planFor({ changed: [DECLARATION, "scripts/check.ts", ADDED_SUITE], selectionRemoved: true });
		expect(plan.commands).toHaveLength(3);
		expect(testLines({ changed: [DECLARATION, "scripts/check.ts"] })).toEqual([
			`bun test --timeout ${CASE_BUDGET_MS} --parallel=4`,
		]);
		expect(plan.why).toContain("scripts/check.ts");
	});

	test("the law registry is logic, not selection", () => {
		// A law row added to the registry is run by `test/gates/laws.test.ts`, and a law that never ran
		// is worse than a slow sweep — so the registry keeps the full sweep.
		expect(SELECTION_FILES).not.toContain("test/gates/registry.ts");
		expect(testLines({ changed: ["test/gates/registry.ts"] })).toEqual([
			`bun test --timeout ${CASE_BUDGET_MS} --parallel=4`,
		]);
	});

	test("names the layer it declares, so its command cannot drift from the law's list", () => {
		expect([...BROWSER_SUITES].length).toBeGreaterThan(40);
		const layer = planFor({ changed: [DECLARATION], selectionRemoved: true }).commands[3] ?? [];
		for (const path of BROWSER_SUITES) expect(layer).toContain(path);
	});
});

describe("the line a reader sees", () => {
	test("names bun rather than the interpreter's path", () => {
		// The gate prints its chain as it runs, so this is what a transcript shows.
		expect(display([process.execPath, "test", "--timeout", String(CASE_BUDGET_MS)])).toBe(
			`bun test --timeout ${CASE_BUDGET_MS}`,
		);
	});

	test("prints a command that is its own binary as it is", () => {
		expect(display(["git", "status"])).toBe("git status");
	});
});

describe("a worker count a caller asks for", () => {
	test("rides both test commands, after the budget, and nothing else", () => {
		const plan = planFor({ ...LEAF, parallel: 4 });
		expect(display(plan.commands[0] ?? [])).toBe("bun run check:format");
		expect(display(plan.commands[1] ?? [])).toBe("bun run check:types");
		expect(display(plan.commands[2] ?? [])).toBe(`bun test --timeout ${CASE_BUDGET_MS} --parallel=4 --changed=main`);
		expect(display(plan.commands[3] ?? [])).toBe(`bun test --timeout ${CASE_BUDGET_MS} --parallel=4 test/`);
	});

	test("is carried by a widened plan too, because only a human asked for it", () => {
		expect(display(planFor({ all: true, parallel: 4 }).commands[2] ?? [])).toBe(
			`bun test --timeout ${CASE_BUDGET_MS} --parallel=4`,
		);
	});

	test("is on every test command, because no run is slower for it", () => {
		// Measured: one file is 0.19 s at four workers against 0.20 s at one, and the full sweep is 94.6 s
		// against 150.5 s. So the count rides the plan rather than a guess about the selection's size.
		for (const facts of [LEAF, { changed: [LEAF_SUITE] }, { all: true }, { changed: [] }]) {
			for (const line of testLines(facts)) expect(line).toContain("--parallel=4");
		}
		expect(testLines({ all: true })).toEqual([`bun test --timeout ${CASE_BUDGET_MS} --parallel=4`]);
	});

	test("a caller's count is clamped to the cap rather than dropped", () => {
		// A cap that silently discarded the flag would look exactly like one that honoured it.
		expect(workersFor({ ...BOX, parallel: 8 })).toBe(WORKER_CAP);
		expect(workersFor({ ...BOX, parallel: 2 })).toBe(2);
		expect(workersFor({ ...BOX, parallel: 1 })).toBe(1);
	});
});

describe("the workers a plan chooses", () => {
	test("is one below the box's cores, and never above the cap", () => {
		expect(workersFor({ cores: 8 })).toBe(4);
		expect(workersFor({ cores: 4 })).toBe(3);
		expect(workersFor({ cores: 32 })).toBe(WORKER_CAP);
		// A box with nothing to spare keeps the serial chain rather than asking for zero workers.
		expect(workersFor({ cores: 2 })).toBe(1);
		expect(workersFor({})).toBe(workersFor({}));
	});
});

describe("the two lanes", () => {
	test("splits the chain by what a command is, keeping each lane's order", () => {
		const lanes = lanesOf(planFor({ ...BOX, ...LEAF }).commands);
		expect(lanes.static.map((command) => display(command))).toEqual(["bun run check:format", "bun run check:types"]);
		expect(lanes.tests.map((command) => display(command))).toEqual([
			`bun test --timeout ${CASE_BUDGET_MS} --parallel=4 --changed=main`,
			`bun test --timeout ${CASE_BUDGET_MS} --parallel=4 test/`,
		]);
	});

	test("keeps a widened plan's extra test command in the test lane", () => {
		// The declaration's own removal runs the whole layer as one more `bun test`: a lane that put it
		// with format and types would run it before the suites it belongs with.
		const lanes = lanesOf(
			planFor({ ...BOX, changed: ["test/helpers/browser-suites.ts"], selectionRemoved: true }).commands,
		);
		expect(lanes.static).toHaveLength(2);
		expect(lanes.tests).toHaveLength(3);
		for (const command of lanes.tests) expect(display(command)).toContain(`--timeout ${CASE_BUDGET_MS}`);
	});
});

describe("the flag as the wrapper reads it", () => {
	test("takes a positive count", () => {
		expect(parseParallel(["--all"])).toEqual({});
		expect(parseParallel(["--parallel=4"])).toEqual({ parallel: 4 });
		expect(parseParallel(["--all", "--parallel=2"])).toEqual({ parallel: 2 });
	});

	test("refuses a bare flag or a count that is not a positive number, rather than dropping it", () => {
		// A silent drop is a gate that ignores what it was asked; filling in a number is a gate guessing
		// the cores of a machine it has not met.
		for (const argv of [["--parallel"], ["--parallel=0"], ["--parallel=four"], ["--parallel="]]) {
			expect(parseParallel(argv).refusal).toContain("--parallel=4");
			expect(parseParallel(argv).parallel).toBeUndefined();
		}
	});
});

describe("the advice a slow step gets", () => {
	/** The serial chain, which is the only one a plan cannot be told about — it chooses its workers. */
	const serial = (): readonly string[] => planFor({ ...LEAF, parallel: 1 }).commands[2] ?? [];

	test("names the command that would have been faster, and the seconds it took", () => {
		const hint = hintFor({ command: serial(), ms: 129_400 });
		expect(hint).toContain("129s");
		expect(hint).toContain("bun run check --parallel=4");
	});

	test("says nothing below the bar, when the plan already asked, or for a step that is not a test run", () => {
		expect(hintFor({ command: serial(), ms: PARALLEL_HINT_MS - 1 })).toBeUndefined();
		expect(hintFor({ command: planFor(LEAF).commands[2] ?? [], ms: PARALLEL_HINT_MS * 10 })).toBeUndefined();
		expect(hintFor({ command: planFor(LEAF).commands[0] ?? [], ms: PARALLEL_HINT_MS * 10 })).toBeUndefined();
	});
});

describe("the runner's own answer", () => {
	test("accepts the flag this gate forwards, and runs the suite it names", () => {
		// The one case here that starts a second process, and the reason is the card: a flag the runner
		// ignored would make every `verify` in the repository a no-op, and one it rejected would break
		// them all at once. Neither is visible from a green run, so the flag is spent here — once, over a
		// leaf suite. `PI_NO_LEASE` because a nested run that booted a browser would wait on a seat this
		// suite's pane may already be holding, and the flag under test has nothing to do with capacity.
		const run = spawnSync(process.execPath, ["test", "--timeout", String(CASE_BUDGET_MS), "--parallel=4", LEAF_SUITE], {
			cwd: join(import.meta.dir, ".."),
			env: { ...process.env, PI_NO_LEASE: "1" },
			encoding: "utf8",
		});
		expect(run.status).toBe(0);
		// Honoured, not merely tolerated: the banner names the worker count the flag asked for, which is
		// the half a green run cannot show — a flag that parsed and was then ignored looks identical.
		expect(run.stdout).toContain("PARALLEL");
	});
});

describe("the line a run ends with", () => {
	/** The ordinary gate, which is the plan every landing is compared against. */
	const ordinary = (): Plan => planFor({ ...BOX, ...LEAF });

	test("says which gate ran, how many commands, how long, and that it was green", () => {
		expect(summaryLine(ordinary(), { ms: 108_000 })).toBe(
			"narrowed (this branch's suites + test/) — 4 commands, 1m48s, green",
		);
	});

	test("carries the widening reason the top of the run gave, so the end names the same widen", () => {
		const plan = planFor({ ...BOX, changed: ["package.json"] });
		const line = summaryLine(plan, { ms: 127_000 });
		expect(line.startsWith("widened (")).toBe(true);
		expect(line).toContain(plan.why ?? "");
		expect(line).toContain("3 commands");
		expect(line.endsWith(", 2m07s, green")).toBe(true);
	});

	test("names the step that red'd, since the command is the half a truncated tail never saw", () => {
		// The failing step is the plan's own command rather than a hand-typed string: a chain that
		// changes shape has to change this line with it.
		const plan = ordinary();
		const failed = plan.commands[2] ?? [];
		expect(summaryLine(plan, { ms: 52_400, failed })).toBe(
			`narrowed (this branch's suites + test/) — 4 commands, 52s, red at \`${display(failed)}\``,
		);
	});

	test("rounds to the second, pads the minutes, and reads the number it is given", () => {
		expect(summaryLine(ordinary(), { ms: 0 })).toContain(", 0s, green");
		expect(summaryLine(ordinary(), { ms: 59_600 })).toContain(", 1m00s, green");
		expect(summaryLine(ordinary(), { ms: 600_000 })).toContain(", 10m00s, green");
		// The duration is the outcome's, not the plan's: two spans over one plan read apart. `run`'s own
		// call site, behind `process.exit`, is the half this suite cannot see.
		expect(summaryLine(ordinary(), { ms: 52_400 })).not.toBe(summaryLine(ordinary(), { ms: 108_000 }));
	});

	test("says narrowed only for the plan that did not widen", () => {
		const widened: Facts[] = [
			{ all: true, changed: ["lib/shared/workflow/verify.ts"] },
			{ changed: [] },
			{ changed: ["package.json"] },
			{ changed: undefined },
			{},
		];
		for (const facts of widened) {
			expect(summaryLine(planFor({ ...BOX, ...facts }), { ms: 9000 }).startsWith("widened (")).toBe(true);
		}
		expect(summaryLine(ordinary(), { ms: 9000 }).startsWith("narrowed (")).toBe(true);
	});
});
