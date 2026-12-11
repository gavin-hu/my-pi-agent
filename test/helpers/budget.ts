/**
 * The run's clocks: one case budget, and the watchdog a spawned process gets out of it.
 *
 * A wall clock in this suite may only say "this did not finish" — it never makes a passing case
 * faster — so one number is tuned and everything else is derived from it. Two readers state it:
 * `./preload.ts` gives it to every case, and `bun run check` passes it as `--timeout`, which is also
 * the only form that reaches a suite's hooks — `bunfig.toml` has no key for it, so the command in
 * `package.json` carries the number and `test/wait-budget.test.ts` holds the two together. A bare
 * `bun test <path>` therefore budgets a case exactly as `bun run check` does; that disagreement is
 * what let a suite pass under the gate and fail on its own.
 *
 * The number is measured, not guessed. While eight busy loops ran on an eight-core box (load
 * 20-40) the card's two starvations were a `git init` settle at 20.15 s and the `job` exit trap's
 * shell at 25.6 s, both green once the machine was quiet; the worst of those doubled is where this sat.
 * It rose to 90 s on 2026-11-09, when a spawned `git` in `lib/host/git/read-command.test.ts` spent
 * 55.11 s — exactly the watchdog this budget derives — beside a second gate on one box, and a
 * loopback page in `extensions/codebase/transport/browse/root-move.test.ts` reached the case's own
 * deadline in another session; both were green alone and on the re-run, and neither reproduced
 * once the machine-wide gate lock was in place, which is why this is time rather than retries.
 * Raising it is one edit here rather than a third bump of one surface's constant.
 *
 * It came down to 60 s on 2026-12-06, and the reason is the lock rather than a faster case: the
 * 55.11 s spawn above happened beside a second gate, which `scripts/gate-lock.ts` now makes
 * impossible, and the worst case measured with the lock in place is 25.6 s. So 60 s is ~2.3x
 * headroom, and the bound that stops it climbing back is not this comment — `test/gates/rules/
 * case-budget.ts` refuses a budget above a minute or below the 30 s the browser layer's own hooks
 * already ask for.
 */
export const CASE_BUDGET_MS = 60_000;

/**
 * What a watchdog leaves its case: room to print the failure, land a trap's write, and tear down.
 * A watchdog that fires at the case's own budget has nothing left to say it in.
 */
export const REPORT_MARGIN_MS = 5_000;

/** The one clock for a spawned process — a shell, or a git call — so a red names itself first. */
export const SPAWN_WATCHDOG_MS = CASE_BUDGET_MS - REPORT_MARGIN_MS;

/**
 * How many times its quiet budget a wait may spend before it reds.
 *
 * `waitFor`'s budget is what a wait costs when the machine is quiet, and the deadline is the
 * bound a starved one fails at: a sweep is 569 files in one process, and the waits that starve
 * there are waiting on the host's own queue rather than on anything broken, so they finish —
 * later. Measured on 2026-12-03: `extensions/subagent/` is 205 pass in 1.4 s quiet and 1.4 s
 * beside a concurrent `tsc --noEmit` (load 3.9 on 8 cores), so the starved need is under this
 * factor; it is 4 rather than a measured multiple because the shape that starves the waits is
 * the whole-suite sweep, which does not reproduce on demand.
 */
export const WAIT_CEILING_FACTOR = 4;

/**
 * The deadline a wait's quiet budget is retried to, never past the watchdog its case is held to.
 *
 * The clamp is the point: a starved wait has to report itself inside the case budget the spawn
 * watchdog already derives, or the case is taken away before the wait can say what it waited on.
 *
 * `ceilingMs` is the caller's own bound, for a case that holds a deadline of its own — two waits
 * over one spawned shell, say, each handed what the other left. The factor is for a wait whose
 * caller has no bound to state; where there is one, it *is* the answer, because multiplying it back
 * up is how a pair of waits spends a 60 s case twice. A cap can only tighten: a caller cannot widen
 * the factor, and nothing can widen the watchdog.
 */
export function waitCeilingMs(askMs: number, ceilingMs: number = SPAWN_WATCHDOG_MS): number {
	return Math.min(askMs * WAIT_CEILING_FACTOR, ceilingMs, SPAWN_WATCHDOG_MS);
}
