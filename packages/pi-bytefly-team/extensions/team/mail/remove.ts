/**
 * Removing one record: the bus's rule for who may.
 *
 * A record is the evidence of who was here, so only its own `/team leave` or a person may end one,
 * and a person may end only what nobody owns — a session whose process is gone. That rule is one
 * body over a store and a clock, and it lives here rather than in `runtime.ts` because the runtime is
 * already at the line bar; the runtime reaches this with `import()`, so the registration graph does
 * not grow either.
 *
 * The state is read again at the write rather than taken from the screen that asked: a row drawn a
 * moment ago may name a peer that has since come back, and `gone` is the only state nobody owns. The
 * mail is left where it is — an inbox no record holds is what the Unaccounted scope draws, so
 * removing a row hands its mail to the door that already ends single messages.
 */

import type { RosterState } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import type { DiscardResult } from "./types.ts";
import type { BusStore } from "./store.ts";
import type { SessionRecord } from "./types.ts";

/** What the rule needs: the store, this session's own row, and the clock's reading of a record. */
export interface RemoveSeams {
	store: BusStore;
	/** This session's own record: the row `/team leave` owns, never this door's. */
	self: SessionRecord;
	/** One record as its heartbeat and process read it. */
	stateOf(session: SessionRecord): RosterState;
}

/**
 * End an ask this session sent, on the copies no live record can read.
 *
 * A reply is a file in the asker's inbox, so a copy held by a session the bus has pruned can never be
 * answered — the state the seat's line names `peer gone`. The liveness is read here, at the write, in
 * the same call that removes: a peer that came back holds its copy again, so this door and the debt
 * line cannot disagree. A copy a live record holds is left and named; an ask this session did not send
 * is refused on the file's own `from`, before anything is removed.
 */
export async function withdrawAskOf(seams: RemoveSeams, id: string): Promise<DiscardResult> {
	const records = await seams.store.sessions();
	const live = new Set(records.filter((session) => seams.stateOf(session) !== "gone").map((session) => session.id));
	return seams.store.withdrawAsk({ id, from: seams.self.id, live });
}

/** Remove the record `id` names, or refuse it with the sentence a person reads. */
export async function removeRecordOf(seams: RemoveSeams, id: string): Promise<{ label: string }> {
	if (id === seams.self.id) throw new Error("That is you: `/team leave` takes this session off the bus.");
	const target = (await seams.store.sessions()).find((session) => session.id === id);
	if (target === undefined) throw new Error("That record is not on the bus any more.");
	const state = seams.stateOf(target);
	if (state !== "gone") {
		throw new Error(`That record is ${state}: only a session whose process is gone is removed.`);
	}
	await seams.store.removeSession(id);
	return { label: target.label };
}
