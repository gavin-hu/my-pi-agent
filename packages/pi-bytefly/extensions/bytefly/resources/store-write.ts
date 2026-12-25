/**
 * One write through Pi's `SettingsStore`, and the proof it landed.
 *
 * `flush()` never rejects — Pi records a failed write on `drainErrors()` — so the
 * only proof a write landed is that nothing comes back from it. The store is
 * re-read first, because a file it cannot read now would take the write in memory
 * and then drop it on the way to the file; and re-read after a failure, because a
 * setter changes the document before the queued write runs, so the store would
 * otherwise hand the next read a value the file never took.
 *
 * Both panel runtimes share this one sequence and each renders the reason in its
 * own words: the picker names the file when the store knows it, Settings throws
 * the failure for its own `Could not save …` wrapper.
 */

import type { SettingsFailure, SettingsStore } from "./types.ts";

/** Why a write through the store did not land. */
export type StoreWriteFailure =
	/** The store reported the read or the write as failed. */
	| { kind: "failure"; failure: SettingsFailure }
	/** The setter or the flush threw. */
	| { kind: "thrown"; error: unknown };

/** Run one write through `store`, or say why it did not land. */
export async function landStore(store: SettingsStore, write: () => void): Promise<StoreWriteFailure | undefined> {
	const unreadable = (await store.reload())[0];
	if (unreadable !== undefined) return { kind: "failure", failure: unreadable };
	try {
		write();
		await store.flush();
	} catch (error) {
		await store.reload();
		return { kind: "thrown", error };
	}
	const rejected = store.drainErrors()[0];
	if (rejected === undefined) return undefined;
	await store.reload();
	return { kind: "failure", failure: rejected };
}
