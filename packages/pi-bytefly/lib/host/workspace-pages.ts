/**
 * Process-wide registry for workspace pages: one entry per workspace key, with an owner and a
 * lifetime that a replacement extension instance can adopt without holding the opener's closures.
 *
 * A workspace page is a page server a session may leave behind (a board, a tree). The entry is
 * the registry's own wrapper, so a stale reference to an entry that refresh or close has replaced
 * cannot remove or close the live one. Session subscriptions are keyed by workspace key and can be
 * dropped without ending the page; finishing the entry runs them once and closes the page once.
 *
 * Value-only: the only state is the process slot the caller names.
 */

import { processSlot } from "./process-state.ts";

/** A workspace page implementation, whose close is idempotent and does not touch the registry. */
export interface WorkspacePageValue {
	close: () => Promise<unknown> | unknown;
}

/** One registered page: a stable lifetime identity plus the current implementation. */
export interface WorkspacePageEntry<T extends WorkspacePageValue> {
	readonly key: string;
	readonly generation: number;
	readonly value: T;
}

/** A session cleanup run when a workspace page ends, or only unsubscribed when that session goes. */
export type WorkspacePageCleanup = (reason: string) => void | Promise<void>;

/** The registry's operations; every mutation is guarded by the exact entry it names. */
export interface WorkspacePages<T extends WorkspacePageValue> {
	get(key: string): WorkspacePageEntry<T> | undefined;
	list(): WorkspacePageEntry<T>[];
	/** Add an entry unless the key is already live; the new entry gets the next generation. */
	register(key: string, value: T): WorkspacePageEntry<T> | undefined;
	/** Replace a live entry's implementation, keeping its key and session subscriptions. */
	replace(entry: WorkspacePageEntry<T>, value: T): WorkspacePageEntry<T> | undefined;
	/** Drop an exact live entry without running its close or session cleanups (failure cleanup). */
	remove(entry: WorkspacePageEntry<T>): boolean;
	/** Register a session cleanup; unsubscribing is safe after refresh or close. */
	subscribe(entry: WorkspacePageEntry<T>, session: string, cleanup: WorkspacePageCleanup): () => void;
	/** Remove and close the exact entry once, running its session cleanups first. */
	finish(entry: WorkspacePageEntry<T>, reason?: string): Promise<boolean>;
	/** Finish every live entry, waiting for closes already in flight. */
	finishAll(reason?: string): Promise<void>;
	/** Test seam: empty the registry without waiting on page closes. */
	clear(): void;
}

interface RegistryState<T extends WorkspacePageValue> {
	entries: Map<string, WorkspacePageEntry<T>>;
	subscriptions: Map<string, Map<string, WorkspacePageCleanup>>;
	closing: Map<string, Promise<void>>;
	nextGeneration: number;
}

/**
 * The process-wide registry under `slotKey`.
 *
 * Every extension copy reaches the same registry through `processSlot`; a page implementation is
 * replaced in place by the session that adopts it, so no entry needs to keep the opener's module
 * closures once a replacement is installed.
 */
export function createWorkspacePages<T extends WorkspacePageValue>(slotKey: string): WorkspacePages<T> {
	const state = processSlot<RegistryState<T>>(slotKey, () => ({
		entries: new Map(),
		subscriptions: new Map(),
		closing: new Map(),
		nextGeneration: 1,
	}));

	const current = (entry: WorkspacePageEntry<T>): boolean => state.entries.get(entry.key) === entry;

	const finish = async (entry: WorkspacePageEntry<T>, reason = "stop"): Promise<boolean> => {
		const key = entry.key;
		for (;;) {
			const pending = state.closing.get(key);
			if (pending === undefined) break;
			await pending.catch(() => {});
		}
		if (!current(entry)) return false;
		const work = (async () => {
			state.entries.delete(key);
			const callbacks = [...(state.subscriptions.get(key)?.values() ?? [])];
			state.subscriptions.delete(key);
			for (const cleanup of callbacks) {
				try {
					await cleanup(reason);
				} catch {
					// One session's cleanup failing must not leave the page open for the next.
				}
			}
			await entry.value.close();
		})();
		state.closing.set(key, work);
		try {
			await work;
			return true;
		} finally {
			if (state.closing.get(key) === work) state.closing.delete(key);
		}
	};

	return {
		get(key) {
			return state.entries.get(key);
		},
		list() {
			return [...state.entries.values()];
		},
		register(key, value) {
			if (state.entries.has(key)) return undefined;
			const entry: WorkspacePageEntry<T> = { key, generation: state.nextGeneration++, value };
			state.entries.set(key, entry);
			return entry;
		},
		replace(entry, value) {
			if (!current(entry)) return undefined;
			const next: WorkspacePageEntry<T> = {
				key: entry.key,
				generation: state.nextGeneration++,
				value,
			};
			state.entries.set(entry.key, next);
			return next;
		},
		remove(entry) {
			if (!current(entry)) return false;
			state.entries.delete(entry.key);
			state.subscriptions.delete(entry.key);
			return true;
		},
		subscribe(entry, session, cleanup) {
			if (!current(entry)) return () => undefined;
			const existing = state.subscriptions.get(entry.key) ?? new Map<string, WorkspacePageCleanup>();
			existing.set(session, cleanup);
			state.subscriptions.set(entry.key, existing);
			return () => {
				const live = state.subscriptions.get(entry.key);
				if (live?.get(session) === cleanup) live.delete(session);
			};
		},
		finish,
		async finishAll(reason) {
			const entries = [...state.entries.values()];
			await Promise.all(entries.map((entry) => finish(entry, reason)));
		},
		clear() {
			state.entries.clear();
			state.subscriptions.clear();
			state.nextGeneration = 1;
		},
	};
}
