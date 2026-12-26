/**
 * Microtask settlement helpers for the wechat suite.
 *
 * The repo bans real timers and wall-clock reads in tests, so `settle` yields
 * microtask turns instead of `setTimeout` and `waitFor` polls a bounded number of
 * microtask rounds instead of racing a deadline. Every wechat double resolves through
 * promises and injected timer seams, so a microtask flush is all a continuation needs.
 */

/** Microtask hops one settlement gives a promise chain; current suites need far fewer. */
const SETTLE_TURNS = 50;
/** Polling rounds `waitFor` allows before naming its predicate. */
const WAIT_ROUNDS = 400;

/** Let pending promise continuations run, without a real timer. */
export async function settle(): Promise<void> {
	for (let index = 0; index < SETTLE_TURNS; index++) await Promise.resolve();
}

/** Wait until `predicate` holds over microtask rounds, or throw naming the predicate. */
export async function waitFor(
	predicate: () => boolean | Promise<boolean>,
	_budgetMs = 2000,
): Promise<void> {
	for (let round = 0; round < WAIT_ROUNDS; round++) {
		if (await predicate()) return;
		await settle();
	}
	throw new Error(`waitFor timed out after ${WAIT_ROUNDS} microtask rounds: ${String(predicate)}`);
}
