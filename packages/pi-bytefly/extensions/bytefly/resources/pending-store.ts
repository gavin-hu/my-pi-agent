/**
 * The pending list both panel runtimes keep: what landed in a file and waits for a
 * reload, the dirty flag over it, and the subscribers a repaint hangs on.
 *
 * One store per screen invocation, created by the runtime and read through its
 * surface; nothing lives at module scope. `record` takes a completed write through
 * `withPending`'s replace/cancel rules, `markApplied` empties the list when the
 * reload lands, and `notify` is for a change outside the list — a scope flip — so
 * every subscriber repaints from one place.
 */

import { type PendingWrite, withPending } from "./pending.ts";

/** The unapplied writes of one screen invocation, and the listeners watching them. */
export interface PendingStore {
	/** The writes waiting for a reload, oldest first. */
	pending(): readonly PendingWrite[];
	/** Whether any write waits for a reload. */
	isDirty(): boolean;
	/** Record one landed write, replacing or cancelling any earlier one for the same row. */
	record(write: PendingWrite): void;
	/** Forget every write: the reload applied them. */
	markApplied(): void;
	/** Tell every subscriber something changed outside the list, such as the write scope. */
	notify(): void;
	/** Subscribe to changes; returns the unsubscribe. */
	onChange(listener: () => void): () => void;
}

/** One store for one runtime invocation. */
export function createPendingStore(): PendingStore {
	let pending: PendingWrite[] = [];
	const listeners = new Set<() => void>();
	const emit = (): void => {
		for (const listener of listeners) listener();
	};
	return {
		pending: () => pending,
		isDirty: () => pending.length > 0,
		record: (write) => {
			pending = withPending(pending, write);
			emit();
		},
		markApplied: () => {
			pending = [];
			emit();
		},
		notify: emit,
		onChange: (listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
}
