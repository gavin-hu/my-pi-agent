/**
 * The name a session holds on the bus: who else has it, yielding it, and how a refusal names its
 * holder.
 *
 * One job, so the runtime keeps its lifecycle and this keeps the vocabulary: an address is a send
 * target and the name a record is read by, and settling a collision is the one thing that changes
 * it. No door chooses one (card #1059), so yield is the only edit here. The seams are the runtime's
 * own facts handed over at the start that built them — the record this process serves, the store it
 * was written to, and the clock and TTL a name's window is measured in.
 *
 * Loaded with `await import()` by the start that needs it, like `own-record.ts`: a session that
 * never joins pays nothing for the name it would not have settled, and `session-bus`'s entry stays
 * at its module budget.
 */

import { labelKey, MAX_LABEL } from "../../lib/session-address.ts";
import { shortId } from "./protocol.ts";
import type { BusStore } from "./store.ts";
import type { SessionRecord } from "./types.ts";

/** A label with this session's short id appended, inside the label budget. */
function suffixLabel(label: string, id: string): string {
	const suffix = `-${shortId(id)}`;
	return `${label.slice(0, MAX_LABEL - suffix.length)}${suffix}`;
}

/** What the start knows about the name it just took, and what it may write it to. */
export interface LabelSeams {
	/** The bus whose other records hold the names this one may not take. */
	store: BusStore;
	/** The record this process serves: the row a `/new` keeps. */
	record: SessionRecord;
	now: () => number;
	/** How long a name stays its taker's, the window `store.pruneRecords` keeps a record for. */
	sessionTtlMs: number;
}

/** The name this session holds, and the two ways it is read or yielded. */
export interface SessionLabels {
	/** The labels other sessions hold, and the record holding each. */
	taken(mine: string): Promise<Map<string, SessionRecord>>;
	/** Yield a name a rival already holds; answers whether it yielded, for the caller that saves. */
	settle(): Promise<boolean>;
}

export function createLabels(seams: LabelSeams): SessionLabels {
	const { store, record, now, sessionTtlMs } = seams;

	async function taken(mine: string): Promise<Map<string, SessionRecord>> {
		const sessions = await store.sessions();
		const taken = new Map<string, SessionRecord>();
		// Every record the bus is still keeping, not only a live one. An address is what a session is
		// reached by, so one stays its holder's while the bus remembers the session, which is the same
		// window `store.pruneRecords` keeps the record for: a session that crashed a minute ago holds
		// its address instead of leaving it to whoever joins next. The window is the pruner's own, so
		// a record past the TTL holds nothing — the next read deletes it, and a session that yielded to
		// one would spend its life suffixed by a row that no longer exists.
		const at = now();
		for (const session of sessions) {
			if (session.id !== mine && at - session.lastSeen <= sessionTtlMs) taken.set(labelKey(session.label), session);
		}
		return taken;
	}

	/**
	 * A collision is settled by yielding, never by comparing session ids: a session
	 * that keeps the label does not look again, and two of them can each decide that.
	 * Every writer that observes a rival yields, and the record written last always
	 * observes the other, so a collision ends with two distinct labels.
	 *
	 * Answers whether this call yielded, which is the only thing that can change a label
	 * after it is settled — the heartbeat tick is where that happens. The caller writes the
	 * record: this module settles the name, and `record.ts` is the document's one writer.
	 */
	async function settle(): Promise<boolean> {
		let yields = 0;
		while (yields < 3 && (await taken(record.id)).has(labelKey(record.label))) {
			record.label = suffixLabel(record.label, record.id);
			yields += 1;
		}
		return yields > 0;
	}

	return { taken, settle };
}
