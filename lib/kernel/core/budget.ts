/**
 * One budget for a whole call: how long it has, the turn's abort, and the stage it lost to.
 *
 * A dependency that ignores abort cannot be cancelled — a DNS lookup that never answers, a
 * connect to a blackholed address, a body that stalls after its headers — so the only way to
 * end such a call is to stop waiting for it. This is that seam: the caller states one deadline
 * for the whole call, enters a stage per await, and races the work against it, so the call
 * settles even when nothing it waits on does. On expiry the error names the stage and the
 * stages behind it, which is the diagnosis a person can act on; a late settle from the
 * abandoned promise reaches nobody.
 *
 * The timer is `core/timer.ts`'s cancellable one, so a deadline never holds the process open
 * and a fast call clears it. The composed signal is the budget's own controller, aborted by
 * expiry *and* by the turn, which is what lets a transport stop reading promptly instead of
 * waiting to be raced. A caller with a single await uses `withDeadline` — the same body, kept
 * so it does not build a timeline it never reads.
 *
 * Value-only: each call's budget is a value the caller creates and disposes; no module state.
 */

import { defaultTimer } from "./timer.ts";

/** How a budget reports: how long the call has, what else can end it, and what to call the limit. */
export interface BudgetOptions {
	/** Milliseconds the whole call may take. */
	timeoutMs: number;
	/** The turn's abort; an abort always wins over expiry. */
	signal?: AbortSignal;
	/** The limit as a reader can act on it — a config key, and the value that set it. */
	limit?: string;
	/** Builds the expiry message from the stage that lost and the stages behind it. */
	message?: (stage: string, timeline: readonly string[]) => string;
}

/** A call that ran out of its budget. `stage` is where it lost, `timeline` how it got there. */
export class BudgetExpired extends Error {
	readonly stage: string;
	readonly timeline: readonly string[];

	constructor(message: string, stage: string, timeline: readonly string[]) {
		super(message);
		this.name = "BudgetExpired";
		this.stage = stage;
		this.timeline = timeline;
	}
}

/** One call's budget. Create it where the call starts, dispose it in `finally`. */
export interface Budget {
	/** The composed signal: aborted by expiry, or by the turn. */
	readonly signal: AbortSignal;
	/** Record the stage about to start; refuses to start one under a spent budget. */
	stage(name: string): void;
	/** Throw the budget's failure when it is spent, so a synchronous stage is refused too. */
	check(): void;
	/** Await `work` as the current stage; the budget's failure ends the wait. */
	race<T>(pending: Promise<T>): Promise<T>;
	/** The stages this call entered, in order. */
	timeline(): readonly string[];
	/** Cancel the deadline and release the turn's listener. Idempotent. */
	dispose(): void;
}

/** The stages before `stage`, as a clause a message can append. */
function behind(timeline: readonly string[]): string {
	const earlier = timeline.slice(0, -1);
	if (earlier.length === 0) return "";
	return ` (after ${earlier.join(" → ")})`;
}

/** Create one call's budget. */
export function createBudget(options: BudgetOptions): Budget {
	const { timeoutMs, signal, limit = "the call's limit", message } = options;
	const controller = new AbortController();
	const stages: string[] = [];
	let current = "";
	let spent: { error: unknown } | undefined;
	let rejectLost: ((error: unknown) => void) | undefined;

	// One observed promise: every race awaits it beside its work, so a spent budget ends a
	// wait that nothing else would end, and an unraced spend is not an unhandled rejection.
	const lost = new Promise<never>((_resolve, reject) => {
		rejectLost = reject;
	});
	lost.catch(() => undefined);

	const spend = (error: unknown): void => {
		if (spent) return;
		spent = { error };
		rejectLost?.(error);
		if (!controller.signal.aborted) controller.abort(error);
	};

	const cancelTimer = defaultTimer(timeoutMs, () => {
		const expiry = new BudgetExpired(
			message
				? message(current, stages.slice())
				: `Timed out after ${timeoutMs} ms (${limit}) at the "${current}" stage${behind(stages)}.`,
			current,
			stages.slice(),
		);
		spend(expiry);
	});

	let onAbort: (() => void) | undefined;
	if (signal) {
		onAbort = () => spend(signal.reason ?? new Error("aborted"));
		if (signal.aborted) onAbort();
		else signal.addEventListener("abort", onAbort, { once: true });
	}

	const fail = (error: unknown): never => {
		throw error;
	};

	return {
		signal: controller.signal,

		stage(name) {
			current = name;
			stages.push(name);
			if (spent) fail(spent.error);
		},

		check() {
			if (spent) fail(spent.error);
		},

		async race<T>(pending: Promise<T>): Promise<T> {
			// A settle after the budget is spent has nobody left to reach.
			pending.catch(() => undefined);
			return await Promise.race([pending, lost]);
		},

		timeline() {
			return stages.slice();
		},

		dispose() {
			cancelTimer();
			if (onAbort) signal?.removeEventListener("abort", onAbort);
		},
	};
}

/** How a single-stage deadline reports: how long it had, and the message it fails with. */
export interface DeadlineOptions {
	/** Milliseconds to wait before abandoning the work. */
	timeoutMs: number;
	/** The error message a timeout throws; the caller names its own limit. */
	timeoutMessage: string;
	/** The turn's abort signal; an abort wins over the deadline. */
	signal?: AbortSignal;
}

/**
 * Run `work` with a deadline. Resolves with its value, rethrows its error
 * unchanged, or rejects with `timeoutMessage` (or the caller's abort reason).
 *
 * The deadline is deliberately not passed into `work`: the caller's abort signal
 * is the only abort an extractor sees, so a timeout can never be reported as a
 * turn abort or the reverse.
 */
export async function withDeadline<T>(work: () => Promise<T>, options: DeadlineOptions): Promise<T> {
	const budget = createBudget({
		timeoutMs: options.timeoutMs,
		signal: options.signal,
		message: () => options.timeoutMessage,
	});
	try {
		budget.stage("work");
		return await budget.race(work());
	} finally {
		budget.dispose();
	}
}
