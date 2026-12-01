/**
 * `/team`'s doors over a name: the join's line, and the lead's two verbs over a retired one.
 *
 * A name is the session's own since #1099 — it lives on the record as `details.team.name`, decided by
 * `lib/workflow/team-name.ts` and written by `register` — so this file is only what a door says: the
 * clause a join's line carries after the name, and the retirement verbs, which are the one thing about
 * a name that outlives a session and is therefore board state (`lib/workflow/team-retired.ts`).
 *
 * The lead is the seat's holder (`lib/workflow/seat-lease.ts`), not a name in a document: #1040 made
 * the role a lease, and retiring a label is a decision about the team's names rather than about a
 * card. Nothing here writes a card or a path.
 */

import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { labelKey } from "../../lib/session/address.ts";
import type { RosterSession } from "../../lib/session/roster.ts";
import { wornOf } from "../../lib/workflow/join.ts";
import { readSeat, type SeatHolder, seatState } from "../../lib/workflow/seat-lease.ts";
import type { BoardSession } from "../../lib/workflow/session.ts";
import { liftName, retireName } from "../../lib/workflow/team-retired.ts";

/** What one door answers: a line for the person, and how loudly. */
export interface StandingAnswer {
	text: string;
	level: "info" | "warning";
}

/** A session as the seat and the roster read it. */
export interface StandingActor {
	id?: string;
	label: string;
}

/** The board's two directories, from the session's store; nothing when the store will not open. */
export async function boardOf(
	session: BoardSession,
	cwd: string,
): Promise<{ dir: string; lockDir: string } | undefined> {
	const store = await session.store(cwd).catch(() => undefined);
	return store === undefined ? undefined : { dir: store.dir, lockDir: store.lockDir() };
}

/** The seat's holder, for the one question "is this session the lead". */
function seatHolderOf(me: StandingActor): SeatHolder {
	return me.id === undefined ? { label: me.label } : { id: me.id, label: me.label };
}

/**
 * The clause a join's line carries after the name: the names a bare join could still take, the mail
 * waiting, and the door out.
 *
 * Read after the record was written, so a name the join just took is not offered back to it — and read
 * through the same two bodies the draw uses, so a line cannot offer a name a take would refuse.
 */
export async function joinClause(input: {
	session: BoardSession;
	ctx: ExtensionCommandContext;
	me: StandingActor;
	taken: string | undefined;
}): Promise<string> {
	const { freeNames } = await import("../../lib/workflow/team-name.ts");
	const { namePool } = await import("../../lib/workflow/join.ts");
	const [pool, roster] = await Promise.all([
		namePool(input.session, input.ctx.cwd, undefined),
		input.session.roster(input.ctx.cwd).catch(() => undefined),
	]);
	const free = freeNames(pool).filter((name) => input.taken === undefined || labelKey(name) !== labelKey(input.taken));
	return standingLine(free, unreadMail(roster, input.me));
}

/** `/team retire <label> --because <why> --ask <who>`: a lead's decision, with its reason kept. */
export async function retireVerb(input: {
	session: BoardSession;
	ctx: ExtensionCommandContext;
	me: StandingActor;
	words: readonly string[];
}): Promise<StandingAnswer> {
	const { label, why, ask } = parseRetire(input.words);
	if (label === "")
		return { text: "team: not retired — `retire <label> --because <why> --ask <who>`.", level: "warning" };
	if (why === undefined) return { text: "team: not retired — say why: `--because <why>`.", level: "warning" };
	if (ask === undefined) return { text: "team: not retired — name who to ask: `--ask <label>`.", level: "warning" };
	const board = await boardOf(input.session, input.ctx.cwd);
	if (board === undefined)
		return { text: "team: not retired — this session has no board to write to.", level: "warning" };
	const refusal = await leadRefusal(input.session, board, input.me);
	if (refusal !== undefined) return { text: `team: not retired — ${refusal}`, level: "warning" };
	return finishRetire(input, board, label, why, ask);
}

/** The write itself, after the words and the seat have answered. */
async function finishRetire(
	input: { session: BoardSession; ctx: ExtensionCommandContext },
	board: { dir: string; lockDir: string },
	label: string,
	why: string,
	ask: string,
): Promise<StandingAnswer> {
	const rows = await input.session.roster(input.ctx.cwd).catch(() => undefined);
	const worn = wornOf(rows, input.session.now()).map((wearer) => wearer.name);
	const retired = await retireName({
		...board,
		now: input.session.now(),
		label,
		why,
		ask,
		worn,
	});
	return retired.ok
		? { text: `team: retired ${label} — \`/team join ${label}\` refuses until a lead lifts it.`, level: "info" }
		: { text: `team: not retired — ${retired.error}`, level: "warning" };
}

/** `/team lift <label>`: free a retired label, which only the seat may do. */
export async function liftVerb(input: {
	session: BoardSession;
	ctx: ExtensionCommandContext;
	me: StandingActor;
	words: readonly string[];
}): Promise<StandingAnswer> {
	const label = input.words.join(" ").trim();
	if (label === "") return { text: "team: not lifted — `lift <label>`.", level: "warning" };
	const board = await boardOf(input.session, input.ctx.cwd);
	if (board === undefined)
		return { text: "team: not lifted — this session has no board to write to.", level: "warning" };
	const refusal = await leadRefusal(input.session, board, input.me);
	if (refusal !== undefined) return { text: `team: not lifted — ${refusal}`, level: "warning" };
	const lifted = await liftName({ ...board, now: input.session.now(), label });
	return lifted.ok
		? { text: `team: lifted ${label} — the label is joinable again.`, level: "info" }
		: { text: `team: not lifted — ${lifted.error}`, level: "warning" };
}

/** Why this session is not the lead, or nothing when it is. */
async function leadRefusal(
	session: BoardSession,
	board: { dir: string },
	me: StandingActor,
): Promise<string | undefined> {
	const read = await readSeat(board.dir);
	if (read.kind === "unreadable") return `the seat's record cannot be read (${read.why}).`;
	if (read.kind === "none") return "this session does not hold the seat — `/board` or `team seat take` first.";
	return seatState(read.lease, seatHolderOf(me), session.now()) === "mine"
		? undefined
		: "this session does not hold the seat, so it cannot decide a label.";
}

/** `retire <label> --because <why> --ask <who>`, the flags in any order after the label. */
function parseRetire(words: readonly string[]): { label: string; why?: string; ask?: string } {
	const label: string[] = [];
	let why: string | undefined;
	let ask: string | undefined;
	for (let index = 0; index < words.length; index += 1) {
		const word = words[index] as string;
		if (word === "--because" || word === "--ask") {
			const value = words[index + 1];
			if (word === "--because") why = value;
			else ask = value;
			index += 1;
			continue;
		}
		label.push(word);
	}
	return {
		label: label.join(" ").trim(),
		...(why === undefined ? {} : { why }),
		...(ask === undefined ? {} : { ask }),
	};
}

/** What the join line adds: the kind, the names a bare join could still take, and the mail. */
export function standingLine(free: readonly string[], mail: number): string {
	const pool = free.length === 0 ? "no free name" : `free: ${namesOf(free)}`;
	const waiting = mail === 1 ? "1 unread" : `${mail} unread`;
	return `teammate · ${pool} · ${waiting} · \`/team exit\` to leave.`;
}

/** The names as a clause a notification can carry: three, then the count of the rest. */
function namesOf(names: readonly string[]): string {
	const head = names.slice(0, 3).join(", ");
	return names.length > 3 ? `${head} +${names.length - 3}` : head;
}

/**
 * The notice a displaced session is owed when another takes its name: `lib/workflow/team-name.ts`'s.
 */
export { takenNotice } from "../../lib/workflow/team-name.ts";

/** The unread mail this session's roster row reports. */
export function unreadMail(roster: readonly RosterSession[] | undefined, me: StandingActor): number {
	if (roster === undefined) return 0;
	const byId = me.id === undefined ? undefined : roster.find((row) => row.id === me.id);
	if (byId !== undefined) return byId.mail;
	const byLabel = roster.filter((row) => labelKey(row.label) === labelKey(me.label));
	return byLabel.length === 1 ? (byLabel[0] as RosterSession).mail : 0;
}
