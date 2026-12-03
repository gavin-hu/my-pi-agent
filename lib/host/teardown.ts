/**
 * Teardown that hands the host nothing to wait on.
 *
 * Pi emits `session_shutdown` and awaits every handler with no timeout, so a handler that
 * returns a promise it never resolves wedges both `/reload` and `/resume` — the reload box
 * dismisses only once that emit settles, which is why the next `/resume` cannot even be typed.
 * The rule here is therefore a shape, not a discipline: a shutdown handler returns `void`, and
 * whatever it has to close is started behind this module.
 *
 * Three calls, in the order a session uses them. `start` wraps a deferred start in a handle
 * whose `abort()` is synchronous, so a shutdown never awaits a network login or a lock. `close`
 * runs a resource's close beside the host with one deadline: on expiry it aborts the signal the
 * work was handed and says one line, and the promise still settles, so a close that never ends
 * costs `TEARDOWN_MS` once rather than a frozen process. `reclaim` is the only await, and the
 * only one a start may make: it waits inside a bounded window for the key's previous close, and
 * two callers share one promise.
 *
 * A caller that must stay synchronous at shutdown calls `close` and ignores its promise; the
 * promise is returned so a command or a suite can await the same work.
 *
 * Value-only: the maps live in this call's closure, so `lib/` keeps no module-level state.
 */

import { messageOf } from "../core/errors.ts";
import { type ArmTimer, defaultTimer } from "../core/timer.ts";

/** The close deadline: a socket close or a git unlock measures 5–40 ms; past this is a defect. */
export const TEARDOWN_MS = 250;

/** A deferred start, and the one thing a shutdown does to it. */
export interface StartHandle {
	/** Settles when the start finished, successfully or not; a shutdown observes it with `.catch()`. */
	readonly done: Promise<void>;
	/** Stop the start at its next await. Synchronous, and safe to call twice. */
	abort(): void;
}

/** How one close reports a miss. */
export interface CloseOptions {
	/** A close's own deadline; `TEARDOWN_MS` unless the caller has a reason. */
	readonly ms?: number;
	/** The line a person sees when the close missed its deadline, or threw. */
	readonly notify?: (line: string) => void;
}

/** The seam one session's shutdown path uses. */
export interface Teardown {
	/** Wrap a start so a shutdown can abort it without waiting. */
	start(run: (signal: AbortSignal) => Promise<void> | void): StartHandle;
	/** Run a close behind the deadline. The returned promise settles even when the work does not. */
	close(name: string, run: (signal: AbortSignal) => Promise<void> | void, options?: CloseOptions): Promise<void>;
	/** Wait, bounded, for `name`'s close in flight; `false` when it did not settle in time. */
	reclaim(name: string, ms?: number): Promise<boolean>;
	/** Wait for every close this instance started; a suite's seam, not a shutdown path's. */
	settle(): Promise<void>;
}

/** The clock a close's deadline arms; a test injects one rather than waiting 250 ms. */
export interface TeardownOptions {
	readonly timer?: ArmTimer;
}

/** Create one session's teardown. State lives here, never at module scope. */
export function createTeardown(options: TeardownOptions = {}): Teardown {
	const timer = options.timer ?? defaultTimer;
	const closing = new Map<string, Promise<void>>();
	const reclaiming = new Map<string, Promise<boolean>>();

	const start = (run: (signal: AbortSignal) => Promise<void> | void): StartHandle => {
		const controller = new AbortController();
		const done = Promise.resolve()
			.then(() => run(controller.signal))
			.then(() => undefined);
		return { done, abort: () => controller.abort() };
	};

	const close = (
		name: string,
		run: (signal: AbortSignal) => Promise<void> | void,
		closeOptions: CloseOptions = {},
	): Promise<void> => {
		const held = closing.get(name);
		if (held !== undefined) return held;

		const ms = closeOptions.ms ?? TEARDOWN_MS;
		const controller = new AbortController();
		let cancel = (): void => {};
		const work = Promise.resolve()
			.then(() => run(controller.signal))
			.then(
				() => "done" as const,
				(error: unknown) => {
					closeOptions.notify?.(`${name} could not close (${messageOf(error)}); the next session reclaims it`);
					return "failed" as const;
				},
			);
		const deadline = new Promise<"late">((resolve) => {
			cancel = timer(ms, () => resolve("late"));
		});

		const settled = Promise.race([work, deadline]).then((outcome) => {
			cancel();
			if (outcome !== "late") return;
			controller.abort();
			closeOptions.notify?.(`${name} did not close in ${ms} ms; the next session reclaims it`);
		});
		const tracked = settled.finally(() => {
			closing.delete(name);
		});
		closing.set(name, tracked);
		return tracked;
	};

	const reclaim = (name: string, ms: number = TEARDOWN_MS): Promise<boolean> => {
		const held = closing.get(name);
		if (held === undefined) return Promise.resolve(true);
		const shared = reclaiming.get(name);
		if (shared !== undefined) return shared;

		let cancel = (): void => {};
		const deadline = new Promise<boolean>((resolve) => {
			cancel = timer(ms, () => resolve(false));
		});
		const settled = Promise.race([held.then(() => true), deadline]).finally(() => {
			cancel();
			reclaiming.delete(name);
		});
		reclaiming.set(name, settled);
		return settled;
	};

	const settle = async (): Promise<void> => {
		while (closing.size > 0) await Promise.all([...closing.values()]);
	};

	return { start, close, reclaim, settle };
}
