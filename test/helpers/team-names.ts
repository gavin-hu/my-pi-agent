/**
 * The details block a join writes, and the name inside it — the two fixtures #1099 gave the suites.
 *
 * A session's name is a key on its own record now, so a case that wants a row to answer to a word writes
 * `named(...)` where it used to write a slot or a title. One body, because a dozen suites seed one.
 */

import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";

/** The details block that names a session, as a team door writes it. */
export function named(name: string): { team: { name: string } } {
	return { team: { name } };
}

/** The details block a bus test writes for the name its context carries. */
export function namedFrom(ctx: { sessionManager: { getSessionName(): string | undefined } }): {
	details: { team: { name: string } };
} {
	const name = ctx.sessionManager.getSessionName();
	return { details: { team: { name: name === undefined || name === "" ? "unnamed" : name } } };
}

/** One bus row wearing a name: the record a page or a verb reads, with one word on it. */
export function namedRow(id: string, label: string, lastSeen: number, mail: number, mode = "tui"): RosterSession {
	return { id, label, mode, lastSeen, mail, details: named(label) };
}

/** The name a details block carries, or nothing when it carries none this build can read. */
export function nameIn(details: Record<string, unknown> | undefined): string | undefined {
	const team = details?.team;
	if (typeof team !== "object" || team === null) return undefined;
	const name = (team as { name?: unknown }).name;
	return typeof name === "string" && name !== "" ? name : undefined;
}
