/**
 * The session client's event delivery: announce each job's completion once, keep an outcome held
 * until a listener is registered, and let the session replace its listeners with one subscription.
 *
 * A settle frame and a reconnect's replay can both name the same job, so the seen set is what keeps
 * one completion from reaching the caller twice. A listener's failure is the caller's; it never
 * breaks the connection's bookkeeping.
 */

import type { JobListeners, JobRecord } from "./types.ts";

export interface Announcer {
	/** Deliver one job to the current listener, or hold it until one subscribes. */
	announce(job: JobRecord): void;
	/** Register the session's listeners, drain anything held, and return its unsubscribe. */
	subscribe(listeners: JobListeners): () => void;
	/** Forget seen ids and held outcomes for a new session load. */
	reset(): void;
}

export function createAnnouncer(): Announcer {
	let listeners: JobListeners | undefined;
	let held: JobRecord[] = [];
	const announced = new Set<string>();

	const safely = (run: () => void): void => {
		try {
			run();
		} catch {
			// A completion or wake listener is the caller's; its failure is not a lost frame.
		}
	};

	const deliver = (job: JobRecord): void => {
		safely(() => listeners?.onComplete?.(job));
		if (!job.wake) return;
		safely(() => listeners?.onFinish?.());
	};

	const announce = (job: JobRecord): void => {
		if (announced.has(job.id)) return;
		announced.add(job.id);
		if (listeners === undefined) {
			held.push(job);
			return;
		}
		deliver(job);
	};

	const subscribe = (next: JobListeners): (() => void) => {
		listeners = next;
		const pending = held;
		held = [];
		for (const job of pending) deliver(job);
		return () => {
			if (listeners === next) listeners = undefined;
		};
	};

	return {
		announce,
		subscribe,
		reset: () => {
			announced.clear();
			held = [];
		},
	};
}
