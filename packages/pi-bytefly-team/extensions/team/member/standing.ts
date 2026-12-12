/**
 * `/team join`'s line, and the two words it leaves behind.
 *
 * A name is the session's own since #1099 — it lives on the record as `details.team.name`, decided by
 * `lib/record/workflow/team-name.ts` and written by `register` — so what is left here is what a *join* says:
 * the clause its line carries after the name, and the mail waiting for the session that just took it.
 *
 * The retirement verbs that used to live here are gone: a name is retired by a person in
 * `<board>/team.json` now, and `lib/record/workflow/team-retired.ts` still reads that record so a retirement
 * an older release wrote keeps its name barred. Nothing here writes a card or a path.
 */

import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { labelKey } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { namesOf } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { TeamWindow } from "./window.ts";

/** A session as the roster reads it. */
export interface StandingActor {
	id?: string;
	label: string;
}

/**
 * The clause a join's line carries after the name: the names a bare join could still take, the mail
 * waiting, and the door out.
 *
 * Read after the record was written, so a name the join just took is not offered back to it — and read
 * through the same two bodies the draw uses, so a line cannot offer a name a take would refuse.
 */
export async function joinClause(input: {
	session: TeamWindow;
	ctx: ExtensionCommandContext;
	me: StandingActor;
	taken: string | undefined;
	/**
	 * The two bodies this line reads, from the entry's record through the caller that has it (#1208).
	 *
	 * Taken rather than imported: `joinClause`'s only caller is `round/commands.ts`, and a second
	 * `import()` here would be a second deferred site for two modules the record already loads.
	 */
	namePool: typeof import("@gavin-hu/pi-bytefly/lib/record/team/join.ts").namePool;
	freeNames: typeof import("@gavin-hu/pi-bytefly/lib/record/team/name.ts").freeNames;
}): Promise<string> {
	const { freeNames, namePool } = input;
	// One read of this machine's roster for both halves of the line: the pool it draws from is
	// `namePool`'s, answered over rows a pid can be judged on, and the mail beside it comes from the same
	// rows — a line that counted mail from the other read would be reading two rosters for one sentence.
	const own = () => input.session.ownRoster(input.ctx.cwd).catch(() => undefined);
	const [pool, roster] = await Promise.all([namePool(input.session, input.ctx.cwd, undefined), own()]);
	const free = freeNames(pool).filter((name) => input.taken === undefined || labelKey(name) !== labelKey(input.taken));
	return standingLine(free, unreadMail(roster, input.me));
}

/** What the join line adds: the names a bare join could still take, and the mail. */
export function standingLine(free: readonly string[], mail: number): string {
	const pool = free.length === 0 ? "no free name" : `free: ${namesOf(free)}`;
	const waiting = mail === 1 ? "1 unread" : `${mail} unread`;
	return `teammate · ${pool} · ${waiting} · \`/team leave\` to leave.`;
}

/** The names as a clause a notification can carry: three, then the count of the rest. */
/**
 * The notice a displaced session is owed when another takes its name: `lib/record/workflow/team-name.ts`'s.
 */
export { takenNotice } from "@gavin-hu/pi-bytefly/lib/record/team/name.ts";

/** The unread mail this session's roster row reports. */
export function unreadMail(roster: readonly RosterSession[] | undefined, me: StandingActor): number {
	if (roster === undefined) return 0;
	const byId = me.id === undefined ? undefined : roster.find((row) => row.id === me.id);
	if (byId !== undefined) return byId.mail;
	const byLabel = roster.filter((row) => labelKey(row.label) === labelKey(me.label));
	return byLabel.length === 1 ? (byLabel[0] as RosterSession).mail : 0;
}
