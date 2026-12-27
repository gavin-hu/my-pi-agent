/**
 * The team's key on a session: the details key it owns and the name it reads from that block.
 *
 * Since #1098 a record holds an opaque `details` block, one key per extension that owns a surface. The
 * team's key holds the only thing the team ever needed a session to remember: the name it answers to.
 * It lives *on the session* and not in a store of its own, so a name is born when a session registers
 * it and dies with the row — a session that stops cannot hold a word for ever, which is what a file of
 * one slot per label got wrong (#1099).
 *
 * The envelope is [`details.ts`](../session/details.ts)'s and the file is
 * [`files.ts`](../session/layout.ts)'s. This module is the one place that knows the key's name and its
 * payload, so `session-bus` can store the block without learning what a team is,
 * and a board page can read it without the bus loaded.
 *
 * Pure: no I/O and no state. The team extension's `roster/name.ts` holds the patch, the row projection
 * and the words an id reads as since #1825; this module keeps the shared seam other entries read.
 */

import type { SessionDetails } from "@gavin-hu/pi-bytefly/lib/record/session/details.ts";

/** The details key the team owns: one key per owner, so the payload can grow without a rename. */
export const TEAM_KEY = "team";

/** What the team writes on a session it has named. */
export interface Teammate {
	/** The name every surface prints for this session: the word its join took. */
	name: string;
}

/**
 * The team's word for one record, from the details block the caller read.
 *
 * Absent, and also not-this-build's: a key this build cannot read is answered with nothing rather than
 * a guess at a name, so a hand-edited record draws its id instead of a word nobody chose.
 */
export function teammateOf(details: SessionDetails | undefined): Teammate | undefined {
	const value = details?.[TEAM_KEY];
	if (typeof value !== "object" || value === null) return undefined;
	// The cast is only the lookup: `name` is read as `unknown` and checked here, so a payload of the
	// wrong shape answers nothing.
	const name = (value as Record<string, unknown>).name;
	return typeof name === "string" && name !== "" ? { name } : undefined;
}
