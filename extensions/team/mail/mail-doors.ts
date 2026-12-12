/**
 * The four mail doors: peek, discard, withdraw and read, as bodies over the seams a runtime hands in.
 *
 * They lived in `runtime.ts` when that module was one line past the bar. The accessor that loads them
 * is a fixed cost, so all four move together — and none of them reaches for the runtime's own state:
 * the store, the row, the page position and the watch arrive as getters, which is also what keeps a
 * door's guard ("session bus is not started.") where it was. `remove.ts` is handed in as a thunk,
 * because that module's one `import()` belongs to the entry that already defers it (#1211).
 */

import { rememberAsks, type ShownAsk } from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";
import type { RosterState } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import type { PaneFacts } from "./own-record.ts";
import { MAX_LIMIT, normalizeLimit, type ReadCursor, settleReadCursor } from "./protocol.ts";
import type { BusStore } from "./store.ts";
import type { DiscardResult, InboxPeek, SessionRecord } from "./types.ts";

/** What the doors read from the runtime that owns them: every one a getter, never a value. */
export interface MailDoorSeams {
	/** The store, or nothing until a start has made one. */
	store(): BusStore | undefined;
	/** This pane's row, or nothing while it is a reader. */
	record(): SessionRecord | undefined;
	/** Who this pane is, which is what a reader's inbox is filed under. */
	self(): PaneFacts | undefined;
	/** The row this pane serves, refusing a pane with none — the runtime's own membership rule. */
	member(): Promise<SessionRecord>;
	/** One record as its heartbeat and process read it, for the ask a withdraw ends. */
	stateOf(session: SessionRecord): RosterState;
	/** The position this session's own read put in front of the model. */
	pageFor(id: string): ReadCursor | undefined;
	/** Move that position, or clear it when the page showed no row. */
	remember(cursor: ReadCursor | undefined): void;
	/** The asks this session may answer beyond its inbox. */
	shownFor(id: string): ShownAsk[];
	/** Take the asks one page handed over as the ones this session may answer from. */
	rememberAsks(id: string, asks: ShownAsk[]): void;
	/** Read the inbox depth again, after a discard took a file a watch still counted. */
	refresh(): Promise<void>;
	/** Mark ids told, so the count a peer draws falls and the files stay. */
	markReported(ids: readonly string[]): void;
	/** `remove.ts`, whose one `import()` is the runtime's to write. */
	remove(): Promise<typeof import("./remove.ts")>;
}

/** The half of the session bus these four doors answer. */
export interface MailDoors {
	peek(): Promise<InboxPeek>;
	discard(ids: readonly string[]): Promise<DiscardResult>;
	withdraw(id: string): Promise<DiscardResult>;
	read(limit?: number, after?: string, before?: string): Promise<InboxPeek>;
}

/** A seam a door needs, or the sentence every door refuses with. */
function required<T>(read: () => T | undefined): T {
	const value = read();
	if (value === undefined) throw new Error("session bus is not started.");
	return value;
}

/** Create the four doors over the runtime's seams. `limit` is the page a peek and a watch read. */
export function createMailDoors(seams: MailDoorSeams, limit: number = MAX_LIMIT): MailDoors {
	return {
		async peek() {
			const store = required(seams.store);
			const self = required(seams.self);
			// The inbox is the id's, not the row's: a pane that is not a member still has the mail waiting
			// under the id it would join as, which is what a `/resume` reads before it rejoins.
			return store.peek(seams.record()?.id ?? self.id, { limit });
		},

		/** Discard mail by id: this session's inbox, and the copies no record holds. */
		async discard(ids) {
			const store = required(seams.store);
			const record = seams.record();
			// No record is a pane that only read the bus: the copies nobody holds are still its to end, and
			// the store's holder rule — not this condition — is what keeps a live peer's mail.
			const result = await store.discard({ ids, ...(record === undefined ? {} : { own: record.id }) });
			// A discarded file may be one this session's own watch still counts, so the depth it reports
			// is read again rather than left to the next poll.
			await seams.refresh();
			return result;
		},

		/** End an ask this session sent, on the copies no live record can read: `remove.ts` holds the rule. */
		async withdraw(id) {
			const store = required(seams.store);
			const self = required(seams.record);
			const { withdrawAskOf } = await seams.remove();
			return withdrawAskOf({ store, self, stateOf: seams.stateOf }, id);
		},

		/**
		 * Show the mail, count it told, and — when the section clears on read — end the notes it told.
		 *
		 * A read is a telling: the number a peer draws falls on it. The files stay unless `clearOnRead` is
		 * stated, and then only a `message` and an `event` go; an `ask` and a `handoff` outlive it.
		 */
		async read(pageLimit, after, before) {
			const me = await seams.member();
			const store = required(seams.store);
			const settled = settleReadCursor({ after, before });
			if ("error" in settled) throw new Error(settled.error);
			// The remembered position rescues a cursor that named nothing; a bare read is the newest page.
			const resume = after === undefined && before === undefined ? undefined : seams.pageFor(me.id);
			const page = await store.peek(me.id, {
				limit: normalizeLimit(pageLimit),
				...(settled.cursor === undefined ? {} : { cursor: settled.cursor }),
				...(resume === undefined ? {} : { resume }),
			});
			// The page is what this session may answer from: the asks are remembered before any file goes.
			seams.rememberAsks(me.id, rememberAsks(seams.shownFor(me.id), page.mail));
			const ids = page.mail.map((message) => message.id);
			seams.markReported(ids);
			const cleared = await store.clearTold({ ids, own: me.id });
			// The position is the last row still on disk, because only the formatter knows which row the byte
			// budget left the model with: a cursor into a file this call ended costs the one line a TTL-removed
			// id does, and a page with nothing left has no position to keep.
			const kept = cleared.length === 0 ? page.mail : page.mail.filter((message) => !cleared.includes(message.id));
			const row = kept.at(-1)?.id;
			seams.remember(
				row === undefined ? undefined : { field: page.direction === "newer" ? "after" : "before", id: row },
			);
			if (cleared.length > 0) await seams.refresh();
			return cleared.length === 0 ? page : { ...page, cleared };
		},
	};
}
