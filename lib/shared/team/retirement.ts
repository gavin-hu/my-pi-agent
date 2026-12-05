/**
 * The names a person retired, as a document: its shape, its parser, and its path.
 *
 * `<board>/team.json`, beside the cards and the seat's lease. A name is a session's own since #1099 —
 * it lives on the record and dies with the row — and the one thing that must outlive every session is
 * a *decision*: this label is barred, here is why, and here is who to ask. So a retirement is board
 * state, and the retired names are one set rather than a file per label, because a take reads all of
 * them at once.
 *
 * The shape and its parser sit here, below the board that holds the write: `name.ts` reads a
 * retirement to refuse a take, and reading it costs no lock. The write is
 * [`../workflow/team-retired.ts`](../workflow/team-retired.ts) — one locked rename, read back —
 * because a decision is not something two sessions may disagree about.
 *
 * Value-only: no I/O, and a record this build cannot read is `undefined` rather than a repair. Debris
 * is a person's decision, and a take that cannot tell what is retired would offer a name somebody
 * barred.
 */

import { join } from "node:path";

/** The record's file, beside the board's `cards/` directory and `seat.json`. */
export const TEAM_FILE = "team.json";

/** The shape this build writes, so a reader can tell its own record from a later build's. */
export const TEAM_VERSION = 1;

/** One retirement: why the name was barred, and the person a session may ask to lift it. */
export interface Retirement {
	/** What a person decided against it. */
	why: string;
	/** Who to ask, named as a person. */
	ask: string;
	/** When the decision was written. */
	at: number;
}

/** The record as the file carries it. */
export interface TeamNames {
	/** The record's shape. */
	v: typeof TEAM_VERSION;
	/** The retired names, keyed by `labelKey`. */
	retired: Readonly<Record<string, Retirement>>;
}

/** The record's path. */
export function teamFile(dir: string): string {
	return join(dir, TEAM_FILE);
}

/** One record narrowed from untrusted JSON, or nothing when it is not one this build understands. */
export function asTeamNames(value: unknown): TeamNames | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	// The cast is the guarantee the checks below make: `v` and every entry are read and validated one
	// by one, so nothing past this line is a guess.
	const record = value as Record<string, unknown>;
	if (record.v !== TEAM_VERSION) return undefined;
	if (typeof record.retired !== "object" || record.retired === null || Array.isArray(record.retired)) return undefined;
	const retired: Record<string, Retirement> = {};
	for (const [key, entry] of Object.entries(record.retired as Record<string, unknown>)) {
		const kept = asRetirement(entry);
		if (kept === undefined) return undefined;
		retired[key] = kept;
	}
	return { v: TEAM_VERSION, retired };
}

/** One entry narrowed: a decision needs all three of its fields, or it is not one. */
function asRetirement(value: unknown): Retirement | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const entry = value as Record<string, unknown>;
	if (typeof entry.why !== "string" || typeof entry.ask !== "string" || typeof entry.at !== "number") return undefined;
	return { why: entry.why, ask: entry.ask, at: entry.at };
}
