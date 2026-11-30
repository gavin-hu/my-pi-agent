/**
 * `/team join`'s standing, and the lead's two verbs over a retired label.
 *
 * The record is `lib/workflow/standing.ts`'s: one file per label in the board's store, holding the
 * holder, the grants it joined with and a retirement's reason and person. This file is the door —
 * what a join asks before it renames anything, what its line says afterwards, and the one notice a
 * displaced holder is owed. It is loaded from the handler rather than at registration, the way
 * `seat.ts` is, so a session that never joins pays nothing for it; that is also why a static import
 * of the record module is free here.
 *
 * The lead is the seat's holder (`lib/workflow/seat-lease.ts`), not a name in a document: #1040 made
 * the role a lease, and retiring a label is a decision about the team's names rather than about a
 * card. Nothing here writes a card or a path.
 */

import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { labelKey } from "../../lib/session-label.ts";
import type { RosterSession } from "../../lib/session-roster.ts";
import { rosterStateOf } from "../../lib/session-roster.ts";
import { type SeatHolder, readSeat, seatState } from "../../lib/workflow/seat-lease.ts";
import type { BoardSession } from "../../lib/workflow/session.ts";
import {
	type Standing,
	type StandingHolder,
	dropStanding,
	liftStanding,
	readStanding,
	readStandings,
	refusalOf,
	retireStanding,
	type StandingState,
	standingState,
	takeStanding,
} from "../../lib/workflow/standing.ts";

/** What one door answers: a line for the person, and how loudly. */
export interface StandingAnswer {
	text: string;
	level: "info" | "warning";
}

/** A session as the two holders a standing is read against. */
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

/** The holder a session takes a label as: its id, its label, and the process that holds it. */
export function holderOf(me: StandingActor): StandingHolder {
	return { ...(me.id === undefined ? {} : { id: me.id }), label: me.label, pid: process.pid };
}

/** The seat's holder, for the one question "is this session the lead". */
function seatHolderOf(me: StandingActor): SeatHolder {
	return me.id === undefined ? { label: me.label } : { id: me.id, label: me.label };
}

/**
 * Why a typed `/team join <label>` may not proceed, or nothing when it may.
 *
 * Asked before the bus renames anything: a join that renamed first and then found the slot retired
 * would leave the session under a name it cannot hold.
 */
export async function joinRefusal(input: {
	session: BoardSession;
	ctx: ExtensionCommandContext;
	me: StandingActor;
	label: string;
	take: boolean;
}): Promise<string | undefined> {
	const board = await boardOf(input.session, input.ctx.cwd);
	if (board === undefined) return undefined;
	const read = await readStanding(board.dir, input.label);
	if (read.kind === "unreadable") return read.why;
	if (read.kind === "none") return undefined;
	const roster = await input.session.roster(input.ctx.cwd).catch(() => undefined);
	return refusalOf(read.standing, roster, holderOf(input.me), input.session.now(), input.take);
}

/**
 * Record the join that just landed, and answer the clause its line carries.
 *
 * `freed` is the sweep's report: the holder the slot was released from because the roster calls them
 * gone. `displaced` is a `--take`, whose notice the caller sends.
 */
export async function recordJoin(input: {
	session: BoardSession;
	ctx: ExtensionCommandContext;
	me: StandingActor;
	label: string;
	take: boolean;
	teammates: readonly string[];
}): Promise<{ clause?: string; displaced?: Standing; level: "info" | "warning" }> {
	const board = await boardOf(input.session, input.ctx.cwd);
	if (board === undefined) {
		return { clause: "The label is not written down: this session has no board.", level: "warning" };
	}
	const roster = await input.session.roster(input.ctx.cwd).catch(() => undefined);
	const now = input.session.now();
	const written = await takeStanding({
		...board,
		now,
		label: input.label,
		holder: holderOf(input.me),
		roster,
		grants: [],
		take: input.take,
	});
	if (!written.ok) return { clause: `The label is not written down: ${written.error}`, level: "warning" };
	const free = freeNames(input.teammates, await readSlots(input.session, input.ctx.cwd), roster, now).filter(
		(name) => labelKey(name) !== labelKey(input.label),
	);
	const clause = standingLine(free, unreadMail(roster, input.me));
	return {
		clause: written.freed === undefined ? clause : `${clause} ${freedLine(written.freed)}`,
		...(written.displaced === undefined ? {} : { displaced: written.displaced }),
		level: "info",
	};
}

/** Drop the slot a leaving session held; a label it does not hold is reported, not forced. */
export async function forgetJoin(input: {
	session: BoardSession;
	ctx: ExtensionCommandContext;
	me: StandingActor;
}): Promise<string | undefined> {
	const board = await boardOf(input.session, input.ctx.cwd);
	if (board === undefined) return undefined;
	// The slot is found by its holder, not named by the caller: the address a record lands on is not
	// the name the slot is kept under, and a session that left must not leave a slot that bars the
	// next holder.
	const { readStandings, slotNameOf } = await import("../../lib/workflow/standing.ts");
	const { standings } = await readStandings(board.dir);
	const label = slotNameOf(standings, holderOf(input.me));
	if (label === undefined) return undefined;
	const dropped = await dropStanding({
		...board,
		now: input.session.now(),
		label,
		holder: holderOf(input.me),
	});
	return dropped.ok ? undefined : dropped.error;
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
	const roster = await input.session.roster(input.ctx.cwd).catch(() => undefined);
	const retired = await retireStanding({ ...board, now: input.session.now(), label, why, ask, roster });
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
	const lifted = await liftStanding({ ...board, now: input.session.now(), label });
	return lifted.ok
		? { text: `team: lifted ${label} — the label is joinable again.`, level: "info" }
		: { text: `team: not lifted — ${lifted.error}`, level: "warning" };
}

/** Every slot the board holds, for the pool a join prints. */
async function readSlots(session: BoardSession, cwd: string): Promise<Standing[]> {
	const board = await boardOf(session, cwd);
	if (board === undefined) return [];
	return (await readStandings(board.dir)).standings;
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

/** What a take owes the reader: the slot it released because that holder had gone. */
function freedLine(freed: Standing): string {
	return `Freed "${freed.label}" from ${freed.holder?.label ?? "a session"}, which is gone.`;
}

/** The notice a displaced holder is owed when another session takes its label. */
export function takenNotice(label: string, taker: string): string {
	return `${taker} took the label "${label}" — \`/team join ${label}\` takes it back.`;
}

/** The labels a bare join may still take: the project's list, less every name somebody holds. */
export function freeNames(
	teammates: readonly string[],
	standings: readonly Standing[],
	roster: readonly RosterSession[] | undefined,
	now: number,
): string[] {
	// Both halves of "who holds this name": the standing somebody joined with, and the bus record a
	// session holds whether or not it ever joined. A pool that read only one of them would offer a
	// name a join would then refuse.
	const held = new Set(
		standings
			.filter((standing) => isHeld(standingState(standing, roster, now)))
			.map((standing) => labelKey(standing.label)),
	);
	for (const row of roster ?? []) {
		if (isHeld(rosterStateOf(row, now))) held.add(labelKey(row.label));
	}
	return teammates.filter((name) => !held.has(labelKey(name)));
}

/** Whether a state is somebody still holding a name, which a pool must leave out. */
function isHeld(state: StandingState): boolean {
	return state === "live" || state === "quiet" || state === "unknown";
}

/** The unread mail this session's roster row reports. */
export function unreadMail(roster: readonly RosterSession[] | undefined, me: StandingActor): number {
	if (roster === undefined) return 0;
	const byId = me.id === undefined ? undefined : roster.find((row) => row.id === me.id);
	if (byId !== undefined) return byId.mail;
	const byLabel = roster.filter((row) => labelKey(row.label) === labelKey(me.label));
	return byLabel.length === 1 ? (byLabel[0] as RosterSession).mail : 0;
}
