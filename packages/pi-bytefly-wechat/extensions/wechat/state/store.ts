/**
 * The one store for `<agent-dir>/wechat/state.json`: it owns the in-memory snapshot,
 * reloads it for a connection, and persists it atomically at explicit flush points.
 *
 * The store does not hide durability: callers mutate through `update` and call
 * `flush` before acknowledging a batch or advancing the poll cursor, so a crash
 * inside a hand-off leaves the previous durable state rather than a torn write.
 */

import { emptyState, readState, statePath, writeState } from "./state.ts";
import type { WechatState } from "../types.ts";

/** Where the store reads and writes; production uses the state file, tests inject doubles. */
export interface StateStoreOptions {
	path?: string;
	load?: () => WechatState;
	save?: (state: WechatState) => void;
}

export interface StateStore {
	/** Reload the snapshot for a connection open and return it. */
	load(): WechatState;
	/** The current snapshot; helpers read and mutate it through the store. */
	current(): WechatState;
	/** Replace the snapshot (an account switch) and persist it atomically. */
	replace(state: WechatState): void;
	/** Mutate the current snapshot; durability happens at the next `flush`. */
	update(mutate: (state: WechatState) => void): void;
	/** Persist the current snapshot atomically. */
	flush(): void;
}

export function createStateStore(options: StateStoreOptions = {}): StateStore {
	const loadFrom =
		options.load ??
		(() => (options.path === undefined ? readState(statePath()) : readState(options.path)));
	const saveTo =
		options.save ?? ((state: WechatState) => writeState(options.path ?? statePath(), state));
	let state: WechatState = emptyState();
	return {
		load() {
			state = loadFrom();
			return state;
		},
		current() {
			return state;
		},
		replace(next) {
			state = next;
			saveTo(state);
		},
		update(mutate) {
			mutate(state);
		},
		flush() {
			saveTo(state);
		},
	};
}
