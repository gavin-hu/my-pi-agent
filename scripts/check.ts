#!/usr/bin/env bun
/**
 * `bun run check`: the landing gate, behind the lock that makes two panes queue.
 *
 * Two names run this file. `check` is what a landing pays: format, types, then the tests the change
 * actually reaches — `--changed=main` plus the `test/` sweeps, which read the tree rather than import
 * it and so cannot be selected by an import graph. `check:all` is the full sweep, which is CI's job,
 * `publish.yml`'s, and a release's.
 *
 * Every plan starts with format and types: they are what a landing owes whatever the tests cost, and
 * `scripts/check.test.ts` fails if a later edit drops them.
 *
 * The chain is printed as it runs, so a narrow gate says which half it is narrowing to rather than
 * leaving a reader to trust that the missing one was not owed.
 *
 * The budget rides the command a person types: `bunfig.toml` has no key for `--timeout` and
 * `setDefaultTimeout` does not reach a hook, so the number is written here and
 * `test/wait-budget.test.ts` holds it to `CASE_BUDGET_MS`.
 *
 * The chain runs as two lanes. The static half — format, then types — is started once and runs
 * *beside* the test commands rather than before them, so a landing pays the slower lane instead of
 * the sum of both. Its output is one line each when it is green, so it is buffered and printed when
 * the lane is done rather than interleaved with a test run's: the chain is still printed before
 * anything starts, so a transcript still names every command.
 *
 * Workers ride the plan. A caller's `--parallel` is clamped to `WORKER_CAP`, and a plan nobody asked
 * for takes the machine's count when its selection is large enough for workers to buy anything —
 * measured, the full sweep is 150.5 s at one worker and 94.6 s at four, while a nine-file change is
 * 0.8 s either way.
 */

import { spawn, spawnSync } from "node:child_process";
import { availableParallelism, tmpdir } from "node:os";
import { BROWSER_SUITES } from "../test/helpers/browser-suites.ts";
import { acquireGate } from "./gate-lock.ts";
import { reclaimLine, sweep } from "./sweep-profiles.ts";

/** One command in the chain: what to run, as `spawnSync` takes it. */
export type Command = readonly string[];

/** `--timeout 60000`, which is `CASE_BUDGET_MS`. See the note above: it cannot live in a config file. */
const BUDGET: readonly string[] = ["--timeout", "60000"];

/** The flag as the wrapper takes it: `--parallel=<n>`, and never a value of its own choosing. */
const PARALLEL_FLAG = "--parallel=";

/** What a refusal says, since a silent drop is a gate that ignores what it was asked. */
const PARALLEL_REFUSAL = "`--parallel` wants a worker count: `bun run check --parallel=4`";

/**
 * A test step past this says what a parallel run would have cost.
 *
 * The number is the tree's, not a guess: the sweep every `check` runs is 8.8 s serial and 4.7 s at
 * four workers (`test/README.md#what-a-change-costs`), so a step this long is a hub's selection or a
 * slower machine, and either way it is the one a reader wants named.
 */
export const PARALLEL_HINT_MS = 30_000;

/** The most workers any plan may ask for, whatever the machine has. */
export const WORKER_CAP = 4;

/**
 * The run a plan must reach before workers buy more than they cost.
 *
 * Twenty, measured on this tree: `test/` is 41 files and takes 20.1 s at one worker against 9.9 s at
 * four, while a nine-file leaf change is 0.8 s either way — so the boundary sits between the two, and
 * `test/README.md`'s numbers say the same thing about the same sweep.
 */
export const WORKER_MIN_FILES = 20;

/** What `--parallel=<n>` asked for, or the one sentence that refuses the spelling. */
export function parseParallel(argv: readonly string[]): { parallel?: number; refusal?: string } {
	const argument = argv.find((value) => value === "--parallel" || value.startsWith(PARALLEL_FLAG));
	if (argument === undefined) return {};
	const digits = argument.slice(PARALLEL_FLAG.length);
	if (argument === "--parallel" || !/^[0-9]+$/.test(digits)) return { refusal: PARALLEL_REFUSAL };
	const workers = Number(digits);
	return workers < 1 ? { refusal: PARALLEL_REFUSAL } : { parallel: workers };
}

/**
 * One line for a test step that ran long enough to be worth naming, or `undefined`.
 *
 * The subject is the duration the run actually took, never a prediction: a gate that guessed its own
 * selection size would be a gate whose advice depends on the change under test.
 */
export function hintFor(step: { command: Command; ms: number }): string | undefined {
	const [executable, subcommand] = step.command;
	if (executable !== process.execPath || subcommand !== "test") return undefined;
	if (step.command.some((argument) => argument === "--parallel" || argument.startsWith(PARALLEL_FLAG))) {
		return undefined;
	}
	if (step.ms < PARALLEL_HINT_MS) return undefined;
	const seconds = Math.round(step.ms / 1000);
	return `that step took ${seconds}s serially; \`bun run check --parallel=4\` runs the same gate in about a third of the time (test/README.md#what-a-change-costs)`;
}

const FORMAT: Command = [process.execPath, "run", "check:format"];
const TYPES: Command = [process.execPath, "run", "check:types"];

/**
 * `bun test` under the case budget, over the selection asked for.
 *
 * `whole` says the plan runs the entire tree — no selection at all, or a widening that ignores the
 * diff — because the worker count is a question about how large the run is, and the plan is what
 * knows that: the facts alone cannot tell a runner-file widening from a one-file edit.
 */
function tests(facts: Facts, whole: boolean, selection: readonly string[] = []): Command {
	return [process.execPath, "test", ...BUDGET, ...parallelFlag(facts, whole), ...selection];
}

/** The flag a plan carries, in the position the runner reads it: after the budget. */
function parallelFlag(facts: Facts, whole: boolean): readonly string[] {
	const workers = workersFor(facts, whole);
	return workers === 1 ? [] : [`${PARALLEL_FLAG}${workers}`];
}

/**
 * How many workers a plan should use.
 *
 * A caller's number is clamped rather than refused — `--parallel=8` on a sixteen-core box runs four and
 * the printed chain says so, which is the difference between a cap and a lie. Nobody's number is
 * answered from the machine alone: a run of fewer than `WORKER_MIN_FILES` files takes one worker,
 * because the whole change is under a second and four processes would only start up.
 */
export function workersFor(facts: Facts, whole = facts.all === true): number {
	if (facts.parallel !== undefined) return clampWorkers(facts.parallel);
	const large = whole || (facts.changed?.length ?? 0) >= WORKER_MIN_FILES;
	if (!large) return 1;
	return Math.max(1, Math.min(WORKER_CAP, (facts.cores ?? availableParallelism()) - 1));
}

/** One worker count, inside the cap. */
function clampWorkers(asked: number): number {
	return Math.max(1, Math.min(WORKER_CAP, asked));
}

/** One plan's commands, split into the lane that can run beside the tests and the lane that is them. */
export interface Lanes {
	/** Format and types: the half a landing owes whether or not a test runs. */
	readonly static: readonly Command[];
	/** The `bun test` commands, in plan order. */
	readonly tests: readonly Command[];
}

/**
 * The two lanes of a chain.
 *
 * The split is by what a command *is* — a `bun test` invocation or not — rather than by position, so a
 * plan that gains or loses a step cannot silently land in the wrong lane. Order inside each lane is
 * the plan's own.
 */
export function lanesOf(commands: readonly Command[]): Lanes {
	const isTest = (command: Command): boolean => command[0] === process.execPath && command[1] === "test";
	return { static: commands.filter((command) => !isTest(command)), tests: commands.filter(isTest) };
}

/**
 * The files a change to which changes the *runner*: the invocation, its preload, the compiler's
 * options, the lockfile, and the law registry.
 *
 * The registry is logic rather than selection: a law row added to it is run by
 * `test/gates/laws.test.ts`, and a law that never ran is worse than a slow sweep — so a registry
 * edit keeps the full sweep (`#1439`'s condition on this split).
 */
export const RUNNER_LOGIC: readonly string[] = [
	"package.json",
	"tsconfig.json",
	"bun.lock",
	"bunfig.toml",
	"test/helpers/preload.ts",
	"test/gates/registry.ts",
	// The gate's own file: a change to the chain is a change to the runner.
	"scripts/check.ts",
];

/**
 * The one list whose rows are *data*: the browser layer's declaration.
 *
 * A row added for a suite the branch's own diff names costs the gate nothing — `--changed=main`
 * already runs that suite — while a removed or moved row changes coverage and plans the layer it
 * declares, whole. The gate reads these rows rather than treating the list as behaviour.
 */
export const SELECTION_FILES: readonly string[] = ["test/helpers/browser-suites.ts"];

/** The runner's paths, the selection list included, for a caller that only asks "is this the runner". */
export const RUNNER_FILES: readonly string[] = [...RUNNER_LOGIC, ...SELECTION_FILES];

/** What the gate knows before it starts. */
export interface Facts {
	/** `--all` was asked for: `check:all`'s full sweep, whatever the branch says. */
	all?: boolean;
	/** `git diff --name-only main`, or `undefined` when that read could not be made. */
	changed?: readonly string[];
	/**
	 * The worker count a caller asked for with `--parallel=<n>`, or `undefined`.
	 *
	 * A caller's number wins over the machine's, clamped to `WORKER_CAP`: the flag exists so a person
	 * can ask for fewer, and a count the plan chose for itself is never printed as if it were asked for.
	 */
	parallel?: number;
	/**
	 * The machine's cores, or `undefined` for the one this process is on.
	 *
	 * Injected so a plan is a function of its facts: how many workers a plan chooses must not depend
	 * on the box a case happens to run on, which is why the suite hands it one.
	 */
	cores?: number;
	/**
	 * Whether the selection list's own diff removed a row.
	 *
	 * `changed` carries names, so it cannot say this: an addition costs nothing the branch does not
	 * already pay, and a removal changes what the layer covers. Asked only when a selection file is in
	 * the diff; absent reads as "nothing was removed", the narrow answer.
	 */
	selectionRemoved?: boolean;
}

/** The chain to run, and the line that says why it has that shape (`undefined` for the ordinary one). */
export interface Plan {
	commands: readonly Command[];
	why?: string;
}

/**
 * The chain one `check` makes.
 *
 * Six answers, and every widened one says why: a gate that got bigger silently is as confusing as
 * one that got smaller. The last two are the narrow ones, and the selection list's answer is the one
 * that reads a diff's content rather than its names.
 */
export function planFor(facts: Facts): Plan {
	const full = (why: string): Plan => ({ commands: [FORMAT, TYPES, tests(facts, true)], why });
	if (facts.all === true) return full("check:all — the full sweep, asked for");
	// A failed read is not "nothing changed": a shallow clone, a detached HEAD, or a repository whose
	// default branch is elsewhere has no `main`, and guessing narrow there would skip the very suites
	// the change touches. Widen, and say so.
	if (facts.changed === undefined) return full("the branch diff could not be read, so the full sweep runs");
	// No branch to compare with: the same tree a person gates before a release, where everything is owed.
	if (facts.changed.length === 0) return full("there is no branch to narrow against, so the full sweep runs");
	// Any runner-logic file wins over a selection list, in either order the diff hands them over: a
	// branch that adds a suite row and edits the runner must run everything.
	const logic = facts.changed.find((path) => RUNNER_LOGIC.includes(path));
	if (logic !== undefined) return full(`\`${logic}\` is the runner, so the full sweep runs`);
	const selection = facts.changed.find((path) => SELECTION_FILES.includes(path));
	if (selection !== undefined) {
		if (facts.selectionRemoved !== true) {
			return {
				commands: [FORMAT, TYPES, tests(facts, false, ["--changed=main"]), tests(facts, false, ["test/"])],
				why: `\`${selection}\` only adds rows, and this branch's own suites are in the diff`,
			};
		}
		return {
			commands: [
				FORMAT,
				TYPES,
				tests(facts, false, ["--changed=main"]),
				tests(facts, false, [...BROWSER_SUITES].sort()),
				tests(facts, false, ["test/"]),
			],
			why: `\`${selection}\` lost a row, so the browser layer it declares runs whole`,
		};
	}
	return {
		commands: [FORMAT, TYPES, tests(facts, false, ["--changed=main"]), tests(facts, false, ["test/"])],
	};
}

/**
 * One command as the gate prints it: `bun` for the running interpreter, then its arguments.
 *
 * The transcript is the argv, because the argv is what runs: an argument this line collapsed into a
 * token could stop matching the thing it described, which is what a gate's own transcript must never
 * do.
 */
export function display(command: Command): string {
	const parts: string[] = [command[0] === process.execPath ? "bun" : (command[0] ?? "")];
	for (const argument of command.slice(1)) parts.push(argument);
	return parts.join(" ");
}

/**
 * Whether the layer's declaration lost a row, by reading its own diff.
 *
 * `--name-only` cannot say: an addition and a removal are the same path. A rename shows as a
 * removal, which is the safe side — the layer running whole can cost time, never coverage — and a
 * read that fails answers the same way, for the same reason.
 */
function declarationLostRow(cwd: string): boolean {
	const read = spawnSync("git", ["diff", "-U0", "main", "--", ...SELECTION_FILES], { cwd, encoding: "utf8" });
	if (read.error !== undefined || read.status !== 0) return true;
	return read.stdout.split("\n").some((line) => line.startsWith("-") && !line.startsWith("---"));
}

/** `git diff --name-only main`, or `undefined` when git cannot answer. */
function changedSince(cwd: string): readonly string[] | undefined {
	const read = spawnSync("git", ["diff", "--name-only", "main"], { cwd, encoding: "utf8" });
	if (read.error !== undefined || read.status !== 0) return undefined;
	return read.stdout
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line !== "");
}

/**
 * Run the plan, holding the gate's lock, and leave with the first failure's code.
 *
 * The static lane is started here and joined after the test lane, so the two overlap and a landing
 * pays the slower lane rather than the sum. Its output is collected and printed once it is done —
 * the chain itself is printed before either lane starts, so a transcript still names every command.
 *
 * Before the chain it reclaims the machine's stale browser profiles (`sweep-profiles.ts`): the gate
 * is what leaves them, so the gate is what collects them, and a day of debris no longer waits on
 * somebody remembering a command. The rule is the sweep's own — a name and an age — and a quiet run
 * prints nothing, so the only new line a transcript carries is the one that reclaimed something.
 *
 * `process.exit` is deliberately outside the `try`: it ends the process without unwinding, so a
 * failing gate would leave its lock behind for the next pane to reclaim.
 *
 * `now` is the clock a step is timed with, injected so a case can drive the advice line without
 * waiting for a slow suite: the same seam `createReviewPage`'s `schedule` replaced a fixed sleep with.
 */
export async function run(plan: Plan, now: () => number = (): number => performance.now()): Promise<never> {
	if (plan.why !== undefined) console.error(`check: ${plan.why}`);
	const lock = acquireGate();
	let code = 0;
	try {
		// Inside the lock, so two panes cannot sweep at once; the wall clock is the sweep's, not the
		// step timer's. A reclaim that throws would be the sweep's own bug, and it has none to throw:
		// every read there swallows a directory that went, and the wrapper only prints.
		const reclaimed = reclaimLine(sweep({ root: tmpdir(), now: Date.now(), apply: true }));
		if (reclaimed !== undefined) console.error(`check: ${reclaimed}`);
		const lanes = lanesOf(plan.commands);
		for (const command of plan.commands) console.error(`check: ${display(command)}`);
		const statics = startLane(lanes.static);
		for (const command of lanes.tests) {
			const [executable, ...args] = command;
			const started = now();
			const step = spawnSync(executable ?? "", args, { stdio: "inherit" });
			const hint = hintFor({ command, ms: now() - started });
			if (hint !== undefined) console.error(`check: ${hint}`);
			if (step.status !== 0) {
				code = step.status ?? 1;
				break;
			}
		}
		const lane = await statics;
		if (lane.output !== "") process.stdout.write(lane.output);
		if (code === 0) code = lane.code;
	} finally {
		lock?.release();
	}
	process.exit(code);
}

/**
 * Start a lane's commands, one after another, with their output collected.
 *
 * A pipe nobody reads fills at 64 KB, so the collection is a `data` listener rather than a pipe left
 * to buffer: a failing `tsc` prints past that, and a child blocked on a full pipe is a lane that
 * never finishes. The listener cannot run while the test lane sits inside `spawnSync`, so a very
 * loud failure waits for the tests to end — the output is kept, only its arrival is late.
 */
function startLane(commands: readonly Command[]): Promise<{ code: number; output: string }> {
	let output = "";
	let code = 0;
	const step = (index: number): Promise<{ code: number; output: string }> => {
		const command = commands[index];
		if (command === undefined || code !== 0) return Promise.resolve({ code, output });
		const [executable, ...args] = command;
		return new Promise((settle) => {
			const child = spawn(executable ?? "", args, { stdio: ["ignore", "pipe", "pipe"] });
			const collect = (chunk: Buffer): void => {
				output += chunk.toString();
			};
			child.stdout?.on("data", collect);
			child.stderr?.on("data", collect);
			child.on("error", () => {
				code = 1;
				settle({ code, output });
			});
			child.on("close", (status) => {
				if (status !== 0) code = status ?? 1;
				void step(index + 1).then(settle);
			});
		});
	};
	return step(0);
}

// The import this file's own suite makes must not start a gate: `planFor` is what a case asks, and a
// module that exited on import would take the suite with it.
const asked = parseParallel(process.argv);
if (import.meta.main && asked.refusal !== undefined) {
	console.error(`check: ${asked.refusal}`);
	process.exit(2);
}
const changed = changedSince(process.cwd());
const plan = planFor({
	all: process.argv.includes("--all"),
	changed,
	parallel: asked.parallel,
	// One `git diff` for the one file whose diff says more than its name — and only when that file is
	// in the branch's own list.
	...(changed?.some((path) => SELECTION_FILES.includes(path)) === true
		? { selectionRemoved: declarationLostRow(process.cwd()) }
		: {}),
});
if (import.meta.main) void run(plan);
