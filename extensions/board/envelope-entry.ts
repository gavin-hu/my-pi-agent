/**
 * The board's memory of a narrowing, and the reader that replays it.
 *
 * A narrowing lives in the host's closure, so a process that ends takes it with it: a `/reload`
 * restores the tool set the last turn declared — narrow, because the turn that narrowed it never
 * widened — and a fresh registry, holding no hide of its own, derives over that set and writes
 * nothing. The tools are then gone for the life of the process and every door reports the lane as
 * fine (#1156).
 *
 * The branch is the one store a process does not take with it, and plan mode already answers this
 * the same way: the names a mode hid ride a custom entry, and the next process adopts them. This is
 * the board's half — the list its envelope hid, written by the runtime that derived it.
 *
 * Value-only: one entry type, and a pure replay over untrusted branch entries.
 */

/** Custom-entry type the board's envelope persists. */
export const ENVELOPE_ENTRY_TYPE = "board-envelope";

/** The names the envelope hid, for the next process to adopt. */
export interface EnvelopeMemory {
	/** The tool names a process hid, and only those. */
	readonly hidden: readonly string[];
}

/**
 * The last valid entry's memory, as the branch wrote it.
 *
 * Branch data is untrusted, so an entry with the wrong type, a malformed `data`, or a `hidden` that
 * is not an array is skipped rather than read as nothing hidden. The last valid entry wins, so a
 * `/tree` restore follows the branch it lands on — and an entry that says `[]` is a real answer: the
 * envelope stood aside, and there is nothing to give back.
 */
export function readEnvelope(entries: readonly unknown[]): EnvelopeMemory | undefined {
	let found: EnvelopeMemory | undefined;
	for (const raw of entries) {
		if (!raw || typeof raw !== "object") continue;
		const entry = raw as { type?: unknown; customType?: unknown; data?: unknown };
		if (entry.type !== "custom" || entry.customType !== ENVELOPE_ENTRY_TYPE) continue;
		if (!entry.data || typeof entry.data !== "object") continue;
		const data = entry.data as { hidden?: unknown };
		if (!Array.isArray(data.hidden)) continue;
		found = { hidden: data.hidden.filter((name): name is string => typeof name === "string") };
	}
	return found;
}
