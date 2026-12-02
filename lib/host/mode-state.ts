/**
 * Plan mode as the branch carries it, and the tool set it hid.
 *
 * Plan mode persists `plan-mode`, and this reader is the only one: the `plan` extension writes the
 * entry, and every synchronous door replays it. It was two modes once — `lead` sat beside `plan`, a
 * branch entry standing in for the seat — and the seat is a lease in the store now, read live, so a
 * `/resume` cannot revive an office nobody holds (#1133). One mode, one entry, and the entry carries
 * the list of tools it hid, because a resume or a `/tree` hop still has to give them back.
 *
 * Value-only: one entry type, a pure replay over untrusted branch entries, and the transition a door
 * asks before switching.
 */

/** The modes a session can be in; `auto` is the absence of any mode. */
export type SessionMode = "auto" | "plan";

/** Every mode, in the order a refusal lists them. */
export const SESSION_MODES = ["auto", "plan"] as const;

/** Custom-entry type plan mode persists. */
export const PLAN_MODE_ENTRY_TYPE = "plan-mode";

/** The mode the branch is in, and the tools it hid for its owner to put back. */
export interface ModeState {
	/** The mode in force. */
	mode: SessionMode;
	/** Tools the mode hid, for its owner to put back when it leaves. */
	removed?: string[];
}

/** Whether `value` is one of {@link SESSION_MODES}. */
export function isSessionMode(value: unknown): value is SessionMode {
	return typeof value === "string" && (SESSION_MODES as readonly string[]).includes(value);
}

/** One replayed entry: its flag, and the tool set it hid. */
interface LastEntry {
	enabled: boolean;
	removed?: string[];
}

/** The last valid `plan-mode` entry, as the branch wrote it. */
function lastEntry(entries: readonly unknown[]): LastEntry | undefined {
	let found: LastEntry | undefined;
	for (const raw of entries) {
		if (!raw || typeof raw !== "object") continue;
		const entry = raw as { type?: unknown; customType?: unknown; data?: unknown };
		if (entry.type !== "custom" || entry.customType !== PLAN_MODE_ENTRY_TYPE) continue;
		if (!entry.data || typeof entry.data !== "object") continue;
		const data = entry.data as { enabled?: unknown; removed?: unknown };
		if (typeof data.enabled !== "boolean") continue;
		const removed = Array.isArray(data.removed)
			? data.removed.filter((name): name is string => typeof name === "string")
			: undefined;
		found = { enabled: data.enabled, ...(removed === undefined ? {} : { removed }) };
	}
	return found;
}

/**
 * The mode the branch is in, replayed from the last valid entry.
 *
 * Branch data is untrusted: an entry with the wrong type, a malformed `data`, or a non-boolean
 * `enabled` is skipped rather than read as off. The last valid entry wins, so a later disable turns
 * the mode off and a `/tree` restore follows the branch it lands on.
 */
export function lastModeState(entries: readonly unknown[]): ModeState {
	const found = lastEntry(entries);
	if (found?.enabled !== true) return { mode: "auto" };
	return { mode: "plan", ...(found.removed === undefined ? {} : { removed: found.removed }) };
}

/** The mode the branch is in. */
export function modeOf(entries: readonly unknown[]): SessionMode {
	return lastModeState(entries).mode;
}

/** Whether the branch is planning. */
export function isPlanModeEnabled(entries: readonly unknown[]): boolean {
	return modeOf(entries) === "plan";
}
