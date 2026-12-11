/**
 * Wait-load contract: a wait's budget is its quiet cost, and its deadline is retried to a ceiling.
 *
 * `waitFor`'s 2000 ms default was the moment a wait failed, so a machine busy with its own work
 * turned a green suite into a red gate — the failure the runner names itself, "a busy machine
 * starves a wait rather than breaking it". The repair is a second number rather than a bigger
 * first one: the ask stays the quiet cost a case states, and the deadline becomes
 * `waitCeilingMs(ask)`, so a slow machine costs a slow case and a real hang still reds.
 *
 * The contract has two halves, and this suite holds both. The ceiling is a factor of the ask — or the
 * caller's own bound where it holds one — clamped below the case budget so a starved wait reports
 * itself before the case is taken away; and the report says which of the two numbers it hit, on what
 * machine, so a red reads as a budget instead of a timeout. Every case here drives the wall clock,
 * because a case that waits the real four seconds is a case that asserts this machine was fast enough.
 */

import { describe, expect, test } from "bun:test";
import { CASE_BUDGET_MS, SPAWN_WATCHDOG_MS, WAIT_CEILING_FACTOR, waitCeilingMs } from "./helpers/budget.ts";
import { makeClock } from "./helpers/clock.ts";
import { waitFor } from "./helpers/process.ts";
import { CONTENTION_HINT, type WaitTimeout, waitTimeoutMessage } from "./helpers/wait-site.ts";

/** The quiet budget every case below states, so no number here is a literal a reader has to size. */
const QUIET_MS = 2000;

/** What one poll of a driven clock costs: the tick a thread would have been woken on, only coarser. */
const TICK_MS = 500;

/**
 * A clock the predicate's own polls drive, so a red at the ceiling costs no wall time.
 *
 * Each read moves the clock one `TICK_MS`, which is the whole seam: `waitFor` reads the same
 * function for its start and for its deadline, so a case can be `TICK_MS`-precise about when the
 * wait gives up without ever sleeping. `polls` is the count those reads have reached, which is
 * what a predicate states its condition in.
 */
function drivenClock(): { clock: () => number; polls: () => number } {
	let reads = 0;
	return {
		clock: () => {
			reads += 1;
			return reads * TICK_MS;
		},
		polls: () => reads,
	};
}

/** A timeout with everything a report reads except what one case is about. */
function expired(extra: Partial<WaitTimeout> = {}): WaitTimeout {
	return {
		budgetMs: QUIET_MS,
		elapsedMs: QUIET_MS + 4,
		predicate: "() => ready()",
		stack: "Error: waitFor timeout",
		...extra,
	};
}

describe("a starved wait", () => {
	test("a ceiling is a factor of its budget, and never past the case's watchdog", () => {
		expect(waitCeilingMs(QUIET_MS)).toBe(QUIET_MS * WAIT_CEILING_FACTOR);
		// The clamp is the point: the case budget is 60 s and a wait that reds at 360 s has nothing
		// left to report in, because the case around it is already gone.
		expect(waitCeilingMs(SPAWN_WATCHDOG_MS)).toBe(SPAWN_WATCHDOG_MS);
		expect(waitCeilingMs(CASE_BUDGET_MS)).toBe(SPAWN_WATCHDOG_MS);
		// Derived, so the ceiling can only sit under the case while this holds.
		expect(SPAWN_WATCHDOG_MS).toBeLessThan(CASE_BUDGET_MS);
	});

	test("a ceiling the caller states is honoured, and can only tighten", () => {
		// A caller holding a deadline of its own states the number: it is the deadline, not a seed for
		// the factor. The job suite's second wait asks its last 35 s and is answered with 35 s.
		expect(waitCeilingMs(QUIET_MS, QUIET_MS)).toBe(QUIET_MS);
		expect(waitCeilingMs(QUIET_MS, 35_000)).toBe(35_000);
		// And tightening is all it can do: the ask's factor and the watchdog still bound the result.
		expect(waitCeilingMs(1, CASE_BUDGET_MS)).toBe(WAIT_CEILING_FACTOR);
		expect(waitCeilingMs(QUIET_MS, CASE_BUDGET_MS * 10)).toBe(QUIET_MS * WAIT_CEILING_FACTOR);
	});

	test("a wait with a ceiling of its own reds there rather than at the factor", async () => {
		const clock = drivenClock();
		// Well under the factor's 8000: the cap is what this wait may spend.
		const ceilingMs = TICK_MS * 2;
		const message = await waitFor(() => false, QUIET_MS, { clock: clock.clock, ceilingMs }).then(
			() => "the wait resolved",
			(error: unknown) => (error instanceof Error ? error.message : String(error)),
		);
		expect(message).toContain(`retried to ${ceilingMs}ms`);
		expect(message).not.toContain(`retried to ${QUIET_MS * WAIT_CEILING_FACTOR}ms`);
	});

	test("two waits on one deadline spend it once: the second is capped by what the first left", async () => {
		// Nothing sleeps: each predicate moves the clock, so the pair's spend is exact.
		const clock = makeClock();
		const deadline = clock.now() + QUIET_MS;
		const waitLeft = (predicate: () => boolean): Promise<void> => {
			const remaining = Math.max(1, deadline - clock.now());
			return waitFor(predicate, remaining, { clock: clock.now, ceilingMs: remaining });
		};
		// The first wait holds after a fifth of the deadline, which is what it spends of it.
		await waitLeft(() => {
			clock.advance(QUIET_MS / 5);
			return clock.now() >= QUIET_MS / 5;
		});
		expect(clock.now()).toBe(QUIET_MS / 5);
		// The second never holds: its judgement names what was left — four fifths — and not four times it.
		const message = await waitLeft(() => {
			clock.advance(TICK_MS);
			return false;
		}).then(
			() => "the wait resolved",
			(error: unknown) => (error instanceof Error ? error.message : String(error)),
		);
		const remainder = QUIET_MS - QUIET_MS / 5;
		expect(message).toContain(`retried to ${remainder}ms`);
		expect(message).not.toContain(`retried to ${remainder * WAIT_CEILING_FACTOR}ms`);
		// The pair is bounded by the one deadline, which is the whole point of stating a ceiling.
		expect(clock.now()).toBeLessThan(deadline + TICK_MS);
	});

	test("a predicate that holds past its quiet budget resolves instead of reddening", async () => {
		const clock = drivenClock();
		// One tick past the ask, and well under the ceiling: the busy machine's own case.
		const holdsAt = QUIET_MS / TICK_MS + 1;
		await waitFor(() => clock.polls() >= holdsAt, QUIET_MS, { clock: clock.clock });
		// It really did hold past the budget the card used to fail at, and under the ceiling.
		expect(clock.polls() * TICK_MS).toBeGreaterThan(QUIET_MS);
		expect(clock.polls() * TICK_MS).toBeLessThan(waitCeilingMs(QUIET_MS));
	});

	test("a predicate that never holds reds at the ceiling, and the report names it", async () => {
		const clock = drivenClock();
		const message = await waitFor(() => false, QUIET_MS, { clock: clock.clock }).then(
			() => "the wait resolved",
			(error: unknown) => (error instanceof Error ? error.message : String(error)),
		);
		const ceiling = waitCeilingMs(QUIET_MS);
		expect(message).toMatch(new RegExp(`after ${ceiling}ms of a ${QUIET_MS}ms budget, retried to ${ceiling}ms`));
		// The wait names itself, so a starved red is diagnosable from its log.
		expect(message).toContain(
			'"a starved wait > a predicate that never holds reds at the ceiling, and the report names it"',
		);
		expect(message.split("\n")).toHaveLength(1);
		expect(message).toContain(CONTENTION_HINT);
	});
});

describe("the report a starved wait throws", () => {
	test("reads as it always has when the wait names neither a ceiling nor a load", async () => {
		// The one guarantee the older fixtures rest on: a report with nothing new to say is unchanged.
		expect(await waitTimeoutMessage(expired())).toBe(
			`waitFor timed out after ${QUIET_MS + 4}ms of a ${QUIET_MS}ms budget — an unknown call site, predicate: () => ready() — ${CONTENTION_HINT}`,
		);
	});

	test("names the ceiling it retried to and the machine it retried on", async () => {
		const message = await waitTimeoutMessage(
			expired({ ceilingMs: waitCeilingMs(QUIET_MS), load: { load1: 3.41, cores: 8 } }),
		);
		expect(message).toContain(`retried to ${waitCeilingMs(QUIET_MS)}ms`);
		expect(message).toContain("on a host at load 3.41 across 8 cores");
	});

	test("drops the load clause where a host reports no load average", async () => {
		// Windows reports 0 rather than a number, and a false zero reads as a quiet machine.
		const message = await waitTimeoutMessage(
			expired({ ceilingMs: waitCeilingMs(QUIET_MS), load: { load1: 0, cores: 8 } }),
		);
		expect(message).not.toContain("load");
		expect(message).toContain(`retried to ${waitCeilingMs(QUIET_MS)}ms`);
	});
});
