/**
 * One localised suite run, bounded by its own process group.
 *
 * `timeout N bun test …` bounds the wrong process: `timeout` signals the command it started, and
 * the `bun test` underneath it goes on holding the box a gate needs. Five such wrappers were found
 * expired 20 to 80 minutes earlier, each with a live `bun test` still under it, and one gate then
 * lost a 60 s case to their contention (#1726). The bound has to reach the group, so this door
 * starts `bun test` as a group leader (`spawnOptions` off Windows, `taskkill /T` on it) and signals
 * that group: SIGTERM at the deadline, SIGKILL once a grace has passed, and the same for a signal
 * this process catches — a harness that gives up on the call must not orphan the run into it.
 *
 * It refuses a run with no path, because the whole-tree door is `bun run check`: that one queues on
 * `check.lock` and selects its own suites, and a second door onto it would only double the load the
 * lock exists to keep down.
 *
 * What this cannot reach is the run it never saw: a wrapper killed with SIGKILL runs no handler, so
 * the group stands. `test/helpers/slots/lease.ts`'s `beginRun` is the other half — it announces a
 * live run past its lease instead of dropping it — and the two together are the card.
 *
 * The four decisions — what was asked for, what `bun test` becomes, how the group is signalled, and
 * what a caller reads back — are data through {@link parseArgs}, {@link testCommand} and
 * {@link runBound}'s seams, so a case drives a deadline without waiting on one.
 */

import { spawn } from "node:child_process";
import {
	defaultKillTree,
	type KillTreeFn,
	type NodeSpawnOptions,
	type SpawnedProcess,
	spawnOptions,
} from "@gavin-hu/pi-bytefly/lib/host/spawn.ts";
import { CASE_BUDGET_MS } from "../test/helpers/budget.ts";

/** What every line this door prints starts with, so one of them is greppable in a transcript. */
export const SUITE_PREFIX = "suite:";

/** The bound a localised run gets unless it asks for another: ten minutes, well past the slowest suite. */
export const DEFAULT_SECONDS = 600;

/** How long the group has to end on SIGTERM before SIGKILL, so a wedged child is still ended. */
export const GRACE_MS = 5_000;

/** The code `timeout` answers with, kept so a caller reads one number whichever door settled the run. */
export const TIMED_OUT = 124;

/** What a person asked for: the arguments `bun test` gets, and the bound they run under. */
export interface SuiteRequest {
	args: readonly string[];
	seconds: number;
}

/** What {@link parseArgs} answers: a run, or the reason there is none. */
export type Parsed = { ok: true; request: SuiteRequest } | { ok: false; message: string };

/** The flag a caller bounds the run with, as `--seconds 120` or `--seconds=120`. */
const SECONDS_FLAG = "--seconds";

/** The `--timeout` `bun test` already carries, so the door does not hand it a second one. */
const TIMEOUT_FLAG = "--timeout";

/**
 * The runner's flags whose value is the next argument, so a value is never read as a path.
 *
 * The list is the runner's rather than this door's: `--filter slots` names a case, not a suite, and
 * a door that read "slots" as one would forward a run of the whole tree while believing it was
 * localised.
 */
const VALUE_FLAGS: ReadonlySet<string> = new Set(["--filter", "-t", "--preload", "--rerun-each", TIMEOUT_FLAG]);

/** The number a flag's value states, or `undefined` when it states no whole number of seconds. */
function wholeSeconds(value: string | undefined): number | undefined {
	if (value === undefined || !/^\d+$/.test(value)) return undefined;
	const seconds = Number(value);
	return seconds > 0 ? seconds : undefined;
}

/** The refusal a caller meets when they named no suite, which is the one mistake this door answers. */
const NO_SUITE =
	"name the suite to run — a path or a directory — because a run of everything is `bun run check`, which queues on `check.lock` and selects its own suites";

/**
 * Read the arguments this door takes, and pass the rest through to `bun test`.
 *
 * `--seconds` is the only flag this door owns; everything else is the runner's, so `--filter`,
 * `--serial` and a bare path all arrive at `bun test` unchanged. A run with no path is the gate's,
 * and is refused rather than forwarded.
 */
export function parseArgs(argv: readonly string[]): Parsed {
	let seconds = DEFAULT_SECONDS;
	const args: string[] = [];
	// What makes this a localised run rather than the gate: a name the runner resolves itself — a
	// path, a directory, or a filter over file names. A flag's value is not one.
	let namesWhatToRun = false;
	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index] ?? "";
		const inline = arg.startsWith(`${SECONDS_FLAG}=`) ? arg.slice(SECONDS_FLAG.length + 1) : undefined;
		if (arg === SECONDS_FLAG || inline !== undefined) {
			const named = inline ?? argv[index + 1];
			const value = wholeSeconds(named);
			if (value === undefined) {
				return {
					ok: false,
					message: `${SECONDS_FLAG} needs a whole number of seconds, and got ${named === undefined ? "nothing" : `\`${named}\``}`,
				};
			}
			seconds = value;
			if (inline === undefined) index += 1;
			continue;
		}
		args.push(arg);
		// A flag whose value sits beside it consumes that value, so the hunt above reads the run
		// the caller meant rather than the name they filtered by.
		if (VALUE_FLAGS.has(arg)) {
			const value = argv[index + 1];
			if (value !== undefined) {
				args.push(value);
				index += 1;
			}
			continue;
		}
		if (!arg.startsWith("-")) namesWhatToRun = true;
	}
	if (!namesWhatToRun) return { ok: false, message: NO_SUITE };
	return { ok: true, request: { args, seconds } };
}

/**
 * The command a request becomes: `bun test`, at the case budget this repository's gate states.
 *
 * That `--timeout` is the only form that reaches a suite's hooks — `bunfig.toml` has no key for it
 * and `setDefaultTimeout` does not — so passing it here is what makes a localised run budget a hook
 * exactly as `bun run check` does. A caller who named one keeps theirs.
 */
export function testCommand(request: SuiteRequest): { file: string; args: string[] } {
	const named = request.args.some((arg) => arg === TIMEOUT_FLAG || arg.startsWith(`${TIMEOUT_FLAG}=`));
	const budget = named ? [] : [TIMEOUT_FLAG, String(CASE_BUDGET_MS)];
	return { file: "bun", args: ["test", ...budget, ...request.args] };
}

/** How a run ended, as the caller reads it: the number to exit with, and what settled it. */
export interface RunEnd {
	code: number;
	reason: "ended" | "deadline" | "signal";
	/** The signal this door caught, when one did. */
	signal?: NodeJS.Signals;
}

/** What one bounded run is: the command, the bound, and the grace a wedged child gets. */
export interface BoundRun {
	command: { file: string; args: readonly string[] };
	seconds: number;
	/** Overrides {@link GRACE_MS}; the cases shorten it so a grace costs a case nothing. */
	graceMs?: number;
	/** Where the child is started; the caller's directory unless a case says otherwise. */
	cwd?: string;
}

/** The seams one bounded run is driven through, so no case waits on a real clock or a real group. */
export interface RunSeams {
	spawn: (file: string, args: readonly string[], options: NodeSpawnOptions) => SpawnedProcess;
	/** Signal a pid's whole tree — the group off Windows, `taskkill /T` on it. */
	kill: KillTreeFn;
	/** Arm a timer and answer the call that clears it. */
	alarm: (ms: number, fire: () => void) => () => void;
	/** Catch a signal for the life of the process, and answer the call that lets it go. */
	on: (signal: NodeJS.Signals, handler: () => void) => () => void;
	log: (line: string) => void;
}

/** The signals this door carries into the group: an interrupt, a shutdown, a closing terminal. */
const CARRIED: readonly NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];

/** The numbers a carried signal exits with, as a shell states them. */
const SIGNAL_NUMBER: Readonly<Record<string, number>> = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 };

/** The seams a real run takes: a real spawn, a real kill, real timers and the real signals. */
export const defaultSeams: RunSeams = {
	spawn: (file, args, options) => spawn(file, [...args], options),
	kill: defaultKillTree,
	alarm: (ms, fire) => {
		const timer = setTimeout(fire, ms);
		return () => clearTimeout(timer);
	},
	on: (signal, handler) => {
		process.on(signal, handler);
		return () => {
			process.off(signal, handler);
		};
	},
	log: (line) => console.error(line),
};

/** The line a run writes as it starts: what it runs, the group it leads, and the bound on it. */
export function startLine(command: { file: string; args: readonly string[] }, pid: number, seconds: number): string {
	return `${SUITE_PREFIX} ${command.file} ${command.args.join(" ")} in its own process group (pid ${pid}), bound at ${seconds}s`;
}

/** The line a deadline writes: what was signalled, and what happens to a group that ignores it. */
export function deadlineLine(pid: number, seconds: number, graceMs: number): string {
	return `${SUITE_PREFIX} reached its ${seconds}s bound — signalled the group (pid ${pid}) SIGTERM; SIGKILL follows in ${Math.round(graceMs / 1000)}s unless it ends`;
}

/** The line a group that outlived its grace writes. */
export function killLine(pid: number, graceMs: number): string {
	return `${SUITE_PREFIX} the group (pid ${pid}) outlived its ${Math.round(graceMs / 1000)}s grace — SIGKILL sent`;
}

/** The line a carried signal writes, naming the group it reached. */
export function carriedLine(signal: NodeJS.Signals, pid: number): string {
	return `${SUITE_PREFIX} caught ${signal} — signalled the group (pid ${pid}) with it`;
}

/**
 * Run one command in its own process group, and do not outlive it.
 *
 * The deadline and a carried signal are the same episode twice: signal the group, arm a grace, and
 * let the close that follows settle the answer — so a group that ends on SIGTERM is reported by
 * what ended it rather than by the timer that was still armed. A child that ends on its own is
 * never rewritten: its code is the answer.
 */
export async function runBound(run: BoundRun, seams: RunSeams = defaultSeams): Promise<RunEnd> {
	const graceMs = run.graceMs ?? GRACE_MS;
	const [file = "", ...args] = [run.command.file, ...run.command.args];
	const options = spawnOptions({ cwd: run.cwd ?? process.cwd(), shell: false, logFd: 1 });
	const child = seams.spawn(file, args, options);
	const pid = child.pid;
	let carried: NodeJS.Signals | undefined;
	let timedOut = false;
	let ended = false;
	let disarmDeadline = (): void => {};
	let disarmGrace = (): void => {};
	const released: Array<() => void> = [];

	/** Let go of everything one run armed, so a finished run leaves no handler on the caller. */
	const release = (): void => {
		ended = true;
		disarmDeadline();
		disarmGrace();
		for (const off of released) off();
	};

	/** Signal the group the child leads; a child with no pid is signalled directly. */
	const signalGroup = (signal: NodeJS.Signals): void => {
		if (pid === undefined) child.kill(signal);
		else seams.kill(pid, signal, signal === "SIGKILL");
	};

	/** End the episode once: the group has had its grace, so it is killed. */
	const killAfterGrace = (): void => {
		if (ended) return;
		signalGroup("SIGKILL");
		if (pid !== undefined) seams.log(killLine(pid, graceMs));
	};

	/** One episode: signal the group, and arm the grace that kills what is left. */
	const episode = (signal: NodeJS.Signals): void => {
		if (ended) return;
		signalGroup(signal);
		disarmGrace();
		disarmGrace = seams.alarm(graceMs, killAfterGrace);
	};

	return await new Promise<RunEnd>((settle) => {
		disarmDeadline = seams.alarm(run.seconds * 1000, () => {
			timedOut = true;
			if (pid !== undefined) seams.log(deadlineLine(pid, run.seconds, graceMs));
			episode("SIGTERM");
		});
		for (const signal of CARRIED) {
			released.push(
				seams.on(signal, () => {
					carried = signal;
					if (pid !== undefined) seams.log(carriedLine(signal, pid));
					episode(signal);
				}),
			);
		}
		child.on("error", (error: Error) => {
			release();
			seams.log(`${SUITE_PREFIX} could not start ${file}: ${error.message}`);
			settle({ code: 1, reason: "ended" });
		});
		child.on("close", (code: number | null) => {
			release();
			if (timedOut) return settle({ code: TIMED_OUT, reason: "deadline" });
			if (carried !== undefined) {
				return settle({ code: 128 + (SIGNAL_NUMBER[carried] ?? 0), reason: "signal", signal: carried });
			}
			settle({ code: code ?? 1, reason: "ended" });
		});
		if (pid !== undefined) seams.log(startLine(run.command, pid, run.seconds));
	});
}

/**
 * The door: parse what was asked for, run it bounded, and answer the code a caller exits with.
 *
 * A refusal is 2, the way `scripts/check.ts` answers one, so a caller can tell "nothing ran" from
 * "the suite failed".
 */
export async function main(argv: readonly string[], seams: RunSeams = defaultSeams): Promise<number> {
	const parsed = parseArgs(argv);
	if (!parsed.ok) {
		seams.log(`${SUITE_PREFIX} ${parsed.message}`);
		return 2;
	}
	const end = await runBound({ command: testCommand(parsed.request), seconds: parsed.request.seconds }, seams);
	return end.code;
}

// Importing this file must not start a run: `scripts/suite.test.ts` asks the four decisions above.
if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
