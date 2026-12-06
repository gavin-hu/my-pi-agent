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
	RUNNER_FILES,
	SELECTION_FILES,
	WORKER_CAP,
	WORKER_MIN_FILES,
	workersFor,
} from "./check.ts";

/** A branch that changed one leaf module. */
const LEAF: Facts = { changed: ["lib/shared/workflow/verify.ts"] };

/** A diff large enough that workers buy something, as `WORKER_MIN_FILES` is the boundary itself. */
const HUB: Facts = { changed: Array.from({ length: WORKER_MIN_FILES }, (_, index) => `lib/hub${index}.ts`) };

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
		const plan = planFor(LEAF);
		expect(plan.commands).toHaveLength(4);
		expect(display(plan.commands[0] ?? [])).toBe("bun run check:format");
		expect(display(plan.commands[1] ?? [])).toBe("bun run check:types");
		// No tier and no ignore flag: the selection the graph makes is the selection that runs, and a
		// page suite the change reaches is a suite the gate pays for.
		expect(display(plan.commands[2] ?? [])).toBe(`bun test --timeout ${CASE_BUDGET_MS} --changed=main`);
		expect(display(plan.commands[3] ?? [])).toBe(`bun test --timeout ${CASE_BUDGET_MS} test/`);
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
		const plan = planFor({ changed: [DECLARATION, ADDED_SUITE] });
		expect(plan.commands).toHaveLength(4);
		expect(display(plan.commands[2] ?? [])).toBe(`bun test --timeout ${CASE_BUDGET_MS} --changed=main`);
		expect(display(plan.commands[3] ?? [])).toBe(`bun test --timeout ${CASE_BUDGET_MS} test/`);
		expect(plan.why).toContain("adds rows");
	});

	test("removing or moving a row runs the layer it declares, under the one budget", () => {
		// A removal changes coverage, not just the diff: the suites the declaration still names are the
		// honest set, and they ride the fourth command as the paths the law reads.
		const plan = planFor({ changed: [DECLARATION], selectionRemoved: true });
		expect(plan.commands).toHaveLength(5);
		expect((plan.commands[3] ?? []).slice(4)).toEqual([...BROWSER_SUITES].sort());
		for (const line of plan.commands.slice(2).map((command) => display(command))) {
			expect(line).toContain(`--timeout ${CASE_BUDGET_MS}`);
		}
		expect(display(plan.commands[4] ?? [])).toBe(`bun test --timeout ${CASE_BUDGET_MS} test/`);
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

	test("is chosen from the selection when nobody asked, and never above the cap", () => {
		// A leaf change is under a second either way, so four processes would only start up.
		expect(lines(LEAF).some((line) => line.includes("--parallel"))).toBe(false);
		expect(lines({ changed: [LEAF_SUITE] }).some((line) => line.includes("--parallel"))).toBe(false);
		// A hub-shaped diff and a full sweep both take the machine's count, inside the cap.
		expect(testLines(HUB)).toEqual([
			`bun test --timeout ${CASE_BUDGET_MS} --parallel=4 --changed=main`,
			`bun test --timeout ${CASE_BUDGET_MS} --parallel=4 test/`,
		]);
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
	test("is one below the box's cores for a large selection, and never above the cap", () => {
		expect(workersFor({ ...HUB, cores: 8 })).toBe(4);
		expect(workersFor({ ...HUB, cores: 4 })).toBe(3);
		expect(workersFor({ all: true, cores: 32 })).toBe(WORKER_CAP);
		// A box with nothing to spare keeps the serial default rather than asking for zero.
		expect(workersFor({ all: true, cores: 2 })).toBe(1);
	});

	test("is one for a selection small enough that workers buy nothing", () => {
		expect(workersFor({ ...BOX, changed: ["a.ts"] })).toBe(1);
		// No branch to narrow against is the full sweep, which is the one run always worth workers.
		expect(workersFor({ ...BOX, changed: [] }, true)).toBe(4);
	});
});

describe("the two lanes", () => {
	test("splits the chain by what a command is, keeping each lane's order", () => {
		const lanes = lanesOf(planFor({ ...BOX, ...LEAF }).commands);
		expect(lanes.static.map((command) => display(command))).toEqual(["bun run check:format", "bun run check:types"]);
		expect(lanes.tests.map((command) => display(command))).toEqual([
			`bun test --timeout ${CASE_BUDGET_MS} --changed=main`,
			`bun test --timeout ${CASE_BUDGET_MS} test/`,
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
	const step = (facts: Facts = LEAF): readonly string[] => planFor(facts).commands[2] ?? [];

	test("names the command that would have been faster, and the seconds it took", () => {
		const hint = hintFor({ command: step(), ms: 129_400 });
		expect(hint).toContain("129s");
		expect(hint).toContain("bun run check --parallel=4");
	});

	test("says nothing below the bar, when the run already asked, or for a step that is not a test run", () => {
		expect(hintFor({ command: step(), ms: PARALLEL_HINT_MS - 1 })).toBeUndefined();
		expect(hintFor({ command: step({ ...LEAF, parallel: 4 }), ms: PARALLEL_HINT_MS * 10 })).toBeUndefined();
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
