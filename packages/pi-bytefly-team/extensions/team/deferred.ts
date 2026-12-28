/**
 * The round's deferred module record, as a leaf every consumer can name.
 *
 * The record's fields are lazy module loads; each consumer names the module it loads through
 * {@link moduleOf}, so this type reaches no extension module and cannot close a cycle with them.
 */

import type { Lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";

/** The round's one record of deferred modules, behind a field per module. */
export interface BoardDeferred {
	archive: Lazy<unknown>;
	boardContext: Lazy<unknown>;
	claims: Lazy<unknown>;
	dispatch: Lazy<unknown>;
	ended: Lazy<unknown>;
	join: Lazy<unknown>;
	landing: Lazy<unknown>;
	leadContext: Lazy<unknown>;
	listing: Lazy<unknown>;
	modeState: Lazy<unknown>;
	notice: Lazy<unknown>;
	notices: Lazy<unknown>;
	policy: Lazy<unknown>;
	proof: Lazy<unknown>;
	repoState: Lazy<unknown>;
	runtime: Lazy<unknown>;
	seatLease: Lazy<unknown>;
	self: Lazy<unknown>;
	staleNote: Lazy<unknown>;
	stateRead: Lazy<unknown>;
	storePaths: Lazy<unknown>;
	teammate: Lazy<unknown>;
	worktreeGate: Lazy<unknown>;
	writeGate: Lazy<unknown>;
	writes: Lazy<unknown>;
}

/** One deferred module, as the consumer that named it reads it. */
export async function moduleOf<T>(lazy: { get(): Promise<unknown> }): Promise<T> {
	return (await lazy.get()) as T;
}
