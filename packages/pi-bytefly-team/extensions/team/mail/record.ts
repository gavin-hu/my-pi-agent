/**
 * The session's record: one file, one writer.
 *
 * A record is one JSON document that the heartbeat, both turn edges, a join, a rename, a label
 * settle and the mail cursor all change. Each of them used to write it itself, and
 * `writeJsonAtomic` orders files rather than writes: a writer that serialized an older snapshot
 * could rename after a newer one and put a stale `seenMail`, `turnAt` or `lastSeen` back. This
 * module is the record's only writer, so every change follows one chain and the flush reads the
 * record when it runs — a change is never overwritten by a snapshot of the state before it.
 *
 * The two fields it owns were modules of their own: the cursor (the mail this session has been
 * told about) and the turn (whether it is inside a run). Neither had a reason to write the file,
 * and one chain is the whole of both.
 *
 * `close()` is the other half of the same rule: the row is removed on the way out, and a write
 * still queued at that moment would re-create it — an atomic write even makes the directory. So
 * both doors that end a membership drain first, and a membership is one writer: a join after a
 * leave makes another rather than re-opening a chain that was closed. A peer's prune is the same
 * fact seen from outside the chain: every write here replaces a row the bus holds and never creates
 * one, so a beat that was in flight cannot put back a membership the prune ended.
 */

import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import type { RepeatTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import type { BusStore } from "./store/bus.ts";
import type { SessionRecord } from "./types.ts";

export interface RecordWriterOptions {
	store(): BusStore | undefined;
	record(): SessionRecord | undefined;
}

/** The record as its one writer: the cursor's fields, the turn, and the one write. */
export interface RecordWriter {
	/** The told ids, as the record holds them — what the watch asks before it queues anything. */
	ids(): readonly string[];
	/**
	 * Adopt the cursor the record on disk already carries.
	 *
	 * A record outlives the process that wrote it, and a session resumed on that id is the same
	 * session: its transcript still holds the notice, so adopting the cursor is what keeps its
	 * old mail out of the count instead of announcing it a second time.
	 */
	adopt(): Promise<void>;
	/** Record what an announcement carried, and write it for the peer that counts. */
	told(ids: readonly string[]): void;
	/** Drop the ids whose mail the inbox no longer holds, without writing: the caller saves. */
	trim(): Promise<void>;
	/**
	 * Write the record as it stands when the write runs, and say whether the bus still held the row.
	 *
	 * The answer is the whole chain, so a caller that awaits it has its own write on disk — the
	 * join and the prune both need the row before they read the bus again. `false` is the one answer
	 * a caller acts on: the row the write was about is gone, so the membership it described ended.
	 */
	save(): Promise<boolean>;
	/** A run began, or settled: the turn's two edges, one field. */
	writeTurn(at: number | undefined): Promise<void>;
	/**
	 * What the beat says: no argument is a tick that finished, an error is one that failed.
	 *
	 * One line when a streak of failures starts and one when it ends, never one per tick — a 10 s
	 * repeat would otherwise own the terminal. A write that fails here is the one silence a session
	 * on the bus must not have: peers read a record nobody writes as a quiet session.
	 */
	beat(error?: unknown): void;
	/**
	 * Run `body` on `interval` under the beat's report, and answer the stop function.
	 *
	 * The tick's ending is this module's rule, not the caller's: `flush` swallows a failed write, so a
	 * body that returns is not the same fact as a clean record. Recovery therefore waits for a whole
	 * tick whose writes all landed — a healthy write behind a failing inbox sweep is not recovery.
	 */
	startBeat(ms: number, interval: RepeatTimer, body: () => Promise<void>): () => void;
	/** Stop accepting writes and drain what is queued, before the row can be removed. */
	close(): Promise<void>;
}

/** Whether two id lists name the same set, so a write with nothing new is not a write. */
function sameIds(left: readonly string[] | undefined, right: readonly string[]): boolean {
	const current = left ?? [];
	return current.length === right.length && right.every((id) => current.includes(id));
}

export function createRecordWriter(
	options: RecordWriterOptions,
	/** Where the beat's two lines go. The default is the terminal's stderr. */
	sink?: (line: string) => void,
): RecordWriter {
	const { store, record } = options;
	let writing: Promise<boolean> = Promise.resolve(true);
	let accepting = true;
	const report = sink ?? ((line: string) => void process.stderr.write(line));
	let failing = false;
	/**
	 * Whether a write failed since the last tick ended.
	 *
	 * `flush` swallows its rejection, so the tick that contains a failed write still resolves: without
	 * this, its end would call a failing tick clean. One clean tick after it is what recovers.
	 */
	let failedWrite = false;
	/** Whether this membership's end — the row a peer's prune took — has been said. */
	let pruned = false;

	/**
	 * The beat's transition: a failure starts a streak, a finished tick ends it.
	 *
	 * Reported once each, because the state is the fact a reader needs and the tick count is not.
	 * `flush` reports its own failure — it swallows the rejection, so a caller that only watched the
	 * heartbeat's end would see a failed write as a tick that succeeded.
	 */
	function beat(error?: unknown): void {
		if (error === undefined) {
			if (failedWrite) {
				failedWrite = false;
				return;
			}
			if (!failing) return;
			failing = false;
			report("session-bus: heartbeat recovered\n");
			return;
		}
		if (failing) return;
		failing = true;
		report(`session-bus: heartbeat failed: ${messageOf(error)}\n`);
	}

	/**
	 * Queue one write of the record as it stands when the write runs, and answer whether the bus still
	 * held the row once it ran.
	 *
	 * Reading it late is the point: a mutation made after this call still lands, because the
	 * flush has serialized nothing yet. Two writes cannot land out of order for the same reason —
	 * the second is not issued until the first has finished. Nothing ever rejects: a write that
	 * fails costs the frame it describes, never the run or the membership it was written for — and
	 * answers `true`, because a write that did not happen lost no row.
	 */
	function flush(): Promise<boolean> {
		if (!accepting) return Promise.resolve(true);
		writing = writing
			.then(async () => {
				const bus = store();
				const target = record();
				if (bus === undefined || target === undefined) return true;
				const written = await bus.replaceSession(target);
				// The other silence a session on the bus must not have: the row this write was about is gone,
				// because a peer's prune took it with its claims. Said once per membership, like the beat's.
				if (!written && !pruned) {
					pruned = true;
					report("session-bus: a peer pruned this session's row; it is off the bus until /team join\n");
				}
				return written;
			})
			.catch((error: unknown) => {
				failedWrite = true;
				beat(error);
				return true;
			});
		return writing;
	}

	/** Set the field, and write only when it changed. */
	function set(target: SessionRecord, ids: readonly string[]): void {
		if (sameIds(target.seenMail, ids)) return;
		target.seenMail = ids.length === 0 ? undefined : [...ids];
		void flush();
	}

	return {
		ids: () => record()?.seenMail ?? [],

		async adopt() {
			const target = record();
			const bus = store();
			if (target === undefined || bus === undefined) return;
			const survived = await bus.session(target.id);
			if (survived?.seenMail !== undefined) target.seenMail = [...survived.seenMail];
		},

		told(ids) {
			const target = record();
			if (target !== undefined) set(target, ids);
		},

		async trim() {
			const target = record();
			const bus = store();
			if (target === undefined || bus === undefined) return;
			const { unread } = await bus.peek(target.id, { limit: 0 });
			const kept = (target.seenMail ?? []).filter((id) => unread.has(id));
			if (kept.length === (target.seenMail ?? []).length) return;
			target.seenMail = kept.length === 0 ? undefined : kept;
		},

		save: flush,

		beat,

		startBeat(ms, interval, body) {
			// The callback is the body's promise, not a call whose result is dropped: a seam that holds it can
			// then await the writes it makes, which is how a case knows a beat landed. `setInterval` ignores
			// what a callback returns, so a real host behaves exactly as it did (#1406).
			return interval(ms, () =>
				body().then(
					() => beat(),
					(error) => beat(error),
				),
			);
		},

		async writeTurn(at) {
			const target = record();
			if (target === undefined || store() === undefined) return;
			if (at === undefined) delete target.turnAt;
			else target.turnAt = at;
			await flush();
		},

		async close() {
			accepting = false;
			await writing;
		},
	};
}
