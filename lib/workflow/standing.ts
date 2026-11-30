/**
 * A teammate's standing: the label a session holds, written down as a file.
 *
 * A label used to be a reservation on the session record — held for ten minutes past the last
 * heartbeat, whatever the process was doing — plus an append to `team.teammates` so the bar would
 * draw it. Nothing said who held a slot, nothing could refuse a label a person had decided against,
 * and a name a crashed session left behind was held by a window rather than by a record.
 *
 * So a slot is a file: `<board>/standings/<label key>.json`, beside the cards, the page's note and
 * the seat's lease. It carries the holder, the grants it joined with and — when a person retires it —
 * the reason and the person to ask. A free label is a missing file, so a slot nobody holds costs
 * nothing and one slot cannot be in two states.
 *
 * The rules are the seat's, because a role needs the same four (`seat-lease.ts`):
 *
 * - **One writer.** Every verb runs under the board's lock, writes a temp file and renames it, then
 *   reads the bytes back. A rival that renamed over the name — another pane, or a sync client
 *   delivering the other machine's copy — is refused rather than forced.
 * - **A take is one write.** The record is replaced whole, so no instant holds two holders, and a
 *   displaced holder's grants are gone with the record that carried them.
 * - **Fail closed.** A record this build cannot read is refused, not repaired: debris is a person's
 *   decision, and a take that cannot tell who holds a slot is a take that may displace a working
 *   session.
 *
 * The record itself — the file, its shape, the two reads and the join that turns one into a name — is
 * the floor's (`../session-slots.ts`). This module is what a slot may *become*: the verbs, the
 * liveness a refusal turns on, and the gates that read one, all of which a bus row has no business
 * loading to find out what a peer is called (#1089).
 *
 * What it deliberately is not: a heartbeat. Liveness is the roster's one rule (`rosterStateOf`), read
 * here from a roster the caller hands in — so this file states who holds a slot, the bus states
 * whether that session is running, and there is no second clock to disagree with the first.
 *
 * Value-only, and no state: one call answers one caller, the clock and the roster are handed in, and
 * the paths are the caller's own.
 */

import { randomBytes } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import type { EffectClass } from "../effects.ts";
import { messageOf } from "../errors.ts";
import { FILE_MODE, ensurePrivateDir } from "../json.ts";
import { labelKey } from "../session-address.ts";
import { type PeerRow, type RosterSession, type RosterState, rosterStateOf } from "../session-roster.ts";
import {
	STANDING_VERSION,
	type Standing,
	type StandingHolder,
	readSlots,
	readStanding,
	sameHolder,
	standingFile,
	standingsDir,
} from "../session-slots.ts";
import { type BoardLock, lockBoard } from "./lock.ts";
import { removeIfProven } from "./proven-remove.ts";
import { renameInto } from "./store.ts";

export type StandingState = "free" | "retired" | RosterState | "absent" | "unknown";

/** What a read found: a slot, no file at all, or a file this build cannot use. */
export type StandingRead =
	| { kind: "none" }
	| { kind: "standing"; standing: Standing }
	| { kind: "unreadable"; why: string };

/** What a write did, or why it wrote nothing. */
export type StandingWrite =
	| {
			ok: true;
			/** The record as it now stands; absent only when nothing was written at all. */
			standing?: Standing;
			/** The record this write replaced, when it took the slot from somebody. */
			displaced?: Standing;
			/** The record it released because that holder was gone — the sweep's one report. */
			freed?: Standing;
	  }
	| { ok: false; error: string };

/** What every verb needs: the board's directory, its lock's directory, and the clock. */
export interface StandingFile {
	/** The board's directory, where `standings/` lies. */
	dir: string;
	/** The board lock's directory: this machine's, never the store a sync client replicates. */
	lockDir: string;
	/** The moment the verb acts at, as epoch milliseconds. */
	now: number;
}

/**
 * The notice a displaced holder is owed when another session takes its name.
 *
 * Here rather than beside the join that first printed it, because the board's seat takes a name by
 * the same write (#1065): two sessions displacing a teammate must say so the same way.
 */
export function takenNotice(label: string, taker: string): string {
	return `${taker} took the label "${label}" — \`/team join ${label}\` takes it back.`;
}

/** The roster row a holder is read as: the id when it has one, else the one label that matches. */
function recordOf(roster: readonly RosterSession[], holder: StandingHolder): RosterSession | undefined {
	if (holder.id !== undefined) {
		const byId = roster.find((row) => row.id === holder.id);
		if (byId !== undefined) return byId;
	}
	const matches = roster.filter((row) => labelKey(row.label) === labelKey(holder.label));
	return matches.length === 1 ? matches[0] : undefined;
}

/**
 * The slot a teammate's name names, when a slot holds it.
 *
 * The reader for a name typed at a `team` verb, since the bus addresses what a session *is* and a
 * teammate's name is the board's word for it (card #1059). A retired slot names nobody, and a name
 * no slot carries is `undefined` — the bus's own address resolution is what a caller falls back on.
 */
export function slotNamed(standings: readonly Standing[], name: string): Standing | undefined {
	const key = labelKey(name);
	return standings.find(
		(standing) => standing.kind === "teammate" && standing.holder !== undefined && labelKey(standing.label) === key,
	);
}

/** What a typed name reaches: one session, the ids a name two live records share, or nobody. */
export type NamedHolder =
	| { kind: "holder"; holder: StandingHolder }
	| { kind: "ambiguous"; ids: readonly string[] }
	| { kind: "none" };

/**
 * The session a typed name reaches: the slot's holder while the bus lists it, the live record that
 * carries the name when the bus does not, and nobody when neither answers.
 *
 * A slot is a claim on a name, and since #1077 a name is derived at every start rather than inherited
 * — so a session that renames leaves its old slot behind holding a holder that is nobody. Read alone,
 * that slot answers for the corpse: `team ask to: "my-pi-agent"` addressed an id dead ten hours while
 * the live seat carried the name. So the slot is read against the roster the caller already has: a
 * holder the roster calls `gone` answers nobody, the live record carrying the name answers instead,
 * and two live records that share it are `ambiguous` — #925's rule, refused by the caller naming both
 * ids rather than guessed between.
 *
 * The slot still settles a tie it is part of: a live holder that carries the name is the session that
 * took it, so it answers beside a second live record rather than being lost to it. Nothing here
 * writes — a slot outlived by its session is retired by the next take of the label, which is
 * `takeStanding`'s own `freed`, or by a person.
 *
 * A roster that cannot be read (`undefined`) is not evidence against the slot: the answer is the
 * slot's, and the bus's own resolution refuses an id nobody holds in its own words.
 */
export function holderNamed(
	standings: readonly Standing[],
	rows: readonly PeerRow[] | undefined,
	name: string,
): NamedHolder {
	const slot = slotNamed(standings, name);
	if (rows === undefined) {
		return slot?.holder === undefined ? { kind: "none" } : { kind: "holder", holder: slot.holder };
	}
	const key = labelKey(name);
	const live = rows.filter((row) => row.state !== "gone");
	const carriers = live.filter((row) => labelKey(row.label) === key);
	const heldId = slot?.holder?.id;
	const held = heldId === undefined ? undefined : live.find((row) => row.id === heldId);
	const one = (row: PeerRow): NamedHolder => ({
		kind: "holder",
		holder: { id: row.id, label: slot?.label ?? row.label },
	});
	if (carriers.length === 1) return one(carriers[0] as PeerRow);
	if (carriers.length === 0) return held === undefined ? { kind: "none" } : one(held);
	const settles = held === undefined ? undefined : carriers.find((row) => row.id === held.id);
	return settles === undefined ? { kind: "ambiguous", ids: carriers.map((row) => row.id) } : one(settles);
}

/**
 * What a slot is doing at one moment, from the roster the caller read.
 *
 * `retired` is a person's decision and outranks any holder; `free` is a file with nobody on it; the
 * rest is `rosterStateOf`'s own answer for the holder, so a dead pid reads `gone` here exactly as it
 * does on the board's page.
 */
export function standingState(
	standing: Standing | undefined,
	roster: readonly RosterSession[] | undefined,
	now: number,
): StandingState {
	if (standing === undefined) return "free";
	if (standing.kind === "retired") return "retired";
	if (standing.holder === undefined) return "free";
	if (roster === undefined) return "unknown";
	const record = recordOf(roster, standing.holder);
	return record === undefined ? "absent" : rosterStateOf(record, now);
}

/** How a state reads in a sentence, for a refusal. */
export function stateText(state: StandingState): string {
	return state === "unknown" ? "the bus cannot be read" : state;
}

/** Why this holder may not take the slot, or undefined when it may. */
export function refusalOf(
	standing: Standing | undefined,
	roster: readonly RosterSession[] | undefined,
	holder: StandingHolder,
	now: number,
	take: boolean,
): string | undefined {
	const state = standingState(standing, roster, now);
	if (state === "retired" && standing !== undefined) {
		const retired = standing.retired;
		return retired === undefined
			? `the label "${standing.label}" is retired, and the record does not say why.`
			: `the label "${standing.label}" is retired (${retired.why}) — ask ${retired.ask} to lift it.`;
	}
	if (standing === undefined || standing.holder === undefined) return undefined;
	if (sameHolder(standing.holder, holder)) return undefined;
	if (state !== "live" && state !== "quiet" && state !== "unknown") return undefined;
	if (take) return undefined;
	return `the label "${standing.label}" is held by ${standing.holder.label} (${stateText(state)}); \`--take\` replaces it, and ${standing.holder.label} is told.`;
}

/** The record one holder takes at `now`, keeping the acquisition time of a re-join. */
function nextStanding(
	label: string,
	holder: StandingHolder,
	now: number,
	previous: Standing | undefined,
	grants: readonly EffectClass[],
): Standing {
	const kept = previous?.holder !== undefined && sameHolder(previous.holder, holder);
	return {
		v: STANDING_VERSION,
		label,
		kind: "teammate",
		grants: [...grants],
		holder,
		since: kept && previous !== undefined ? previous.since : now,
		lastSeen: now,
	};
}

/**
 * Take one label for one holder, or say why not.
 *
 * `take` displaces a live or quiet holder; without it the slot is only free for a `gone` or `absent`
 * holder, a free label, or the same holder joining again.
 */
export async function takeStanding(
	file: StandingFile & {
		label: string;
		holder: StandingHolder;
		roster: readonly RosterSession[] | undefined;
		grants?: readonly EffectClass[];
		take?: boolean;
	},
): Promise<StandingWrite> {
	return underLock(file, async (read) => {
		if (read.kind === "unreadable") return { ok: false, error: unreadable(read.why) };
		const current = read.kind === "standing" ? read.standing : undefined;
		const refusal = refusalOf(current, file.roster, file.holder, file.now, file.take === true);
		if (refusal !== undefined) return { ok: false, error: refusal };
		const same = current?.holder !== undefined && sameHolder(current.holder, file.holder);
		const state = standingState(current, file.roster, file.now);
		const displaced = current?.holder === undefined || same ? undefined : current;
		const freed = state === "gone" || state === "absent" ? current : undefined;
		const standing = nextStanding(file.label, file.holder, file.now, current, file.grants ?? []);
		const failed = await write(file, standing);
		if (failed !== undefined) return { ok: false, error: failed };
		return {
			ok: true,
			standing,
			...(displaced === undefined ? {} : { displaced }),
			...(freed === undefined ? {} : { freed }),
		};
	});
}

/** Leave the label; a record this holder does not own is refused, not removed. */
export async function dropStanding(
	file: StandingFile & { label: string; holder: StandingHolder },
): Promise<StandingWrite> {
	return underLock(file, async (read) => {
		if (read.kind === "none") return { ok: true };
		if (read.kind === "unreadable") return { ok: false, error: unreadable(read.why) };
		const current = read.standing;
		if (current.holder === undefined || !sameHolder(current.holder, file.holder)) {
			return {
				ok: false,
				error: `this session does not hold "${current.label}": ${current.holder?.label ?? "a person retired it"} has it.`,
			};
		}
		return remove(file, current);
	});
}

/**
 * Release every slot `holder` holds except `keep`, so a session answers to one name.
 *
 * The other half of `slotNameOf`'s rule: a reader draws nothing for a holder with two records, because
 * a name picked from two is a guess, so a writer that renames a session has to put the old name down
 * rather than leave it beside the new one. Two doors rename a session — the seat's `takeName` and
 * `/team join`'s `recordJoin` — and both read this body instead of carrying a copy of the sweep.
 *
 * The order belongs to the caller: the seat releases before it takes, because it re-asserts its name
 * on every turn, while a join takes first, because a join that lost its old name to a refused take
 * would answer to nothing at all. Each release is its own locked write, so one that refuses — a slot a
 * rival moved in between — is reported rather than forced or thrown: the take that follows is the
 * write whose refusal the caller prints.
 */
export async function releaseOtherSlots(
	file: StandingFile,
	holder: StandingHolder,
	keep: string | undefined,
): Promise<{ released: readonly string[]; refused: readonly string[] }> {
	const { slots } = await readSlots(file.dir);
	const released: string[] = [];
	const refused: string[] = [];
	for (const slot of slots) {
		if (slot.holder === undefined || !sameHolder(slot.holder, holder)) continue;
		if (keep !== undefined && labelKey(slot.label) === labelKey(keep)) continue;
		const dropped = await dropStanding({ ...file, label: slot.label, holder });
		if (dropped.ok) released.push(slot.label);
		else refused.push(slot.label);
	}
	return { released, refused };
}

/** Retire one label, with the reason a reader is owed and the person a session may ask. */
export async function retireStanding(
	file: StandingFile & { label: string; why: string; ask: string; roster: readonly RosterSession[] | undefined },
): Promise<StandingWrite> {
	return underLock(file, async (read) => {
		if (read.kind === "unreadable") return { ok: false, error: unreadable(read.why) };
		const current = read.kind === "standing" ? read.standing : undefined;
		if (current?.kind === "retired") return { ok: false, error: `"${current.label}" is already retired.` };
		if (current?.holder !== undefined) {
			const state = standingState(current, file.roster, file.now);
			if (state === "live" || state === "quiet") {
				return {
					ok: false,
					error: `"${current.label}" is held by ${current.holder.label} (${stateText(state)}); it has to exit first.`,
				};
			}
		}
		const standing: Standing = {
			v: STANDING_VERSION,
			label: current?.label ?? file.label,
			kind: "retired",
			grants: [],
			since: file.now,
			lastSeen: file.now,
			retired: { why: file.why, ask: file.ask, at: file.now },
		};
		const failed = await write(file, standing);
		return failed === undefined ? { ok: true, standing } : { ok: false, error: failed };
	});
}

/** Free a retired label: the slot goes, and the label is joinable again. */
export async function liftStanding(file: StandingFile & { label: string }): Promise<StandingWrite> {
	return underLock(file, async (read) => {
		if (read.kind === "none") return { ok: false, error: `there is no standing for "${file.label}".` };
		if (read.kind === "unreadable") return { ok: false, error: unreadable(read.why) };
		const current = read.standing;
		if (current.kind !== "retired") return { ok: false, error: `"${current.label}" is not retired.` };
		return remove(file, current);
	});
}

/** Run one write under the board's lock, handing it what the record says. */
async function underLock(
	file: StandingFile & { label: string },
	run: (current: StandingRead) => Promise<StandingWrite>,
): Promise<StandingWrite> {
	ensurePrivateDir(standingsDir(file.dir));
	let lock: BoardLock | undefined;
	try {
		lock = await lockBoard(file.lockDir);
	} catch (error) {
		return { ok: false, error: `the standings could not be locked (${messageOf(error)}).` };
	}
	if (lock === undefined) return { ok: false, error: "the standings are being written by another session; ask again." };
	try {
		return await run(await readStanding(file.dir, file.label));
	} finally {
		await lock.release();
	}
}

/** Publish one record, then prove it is the record that landed. */
async function write(file: StandingFile, standing: Standing): Promise<string | undefined> {
	const target = standingFile(file.dir, standing.label);
	const temp = `${target}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
	const text = `${JSON.stringify(standing, null, "\t")}\n`;
	try {
		await writeFile(temp, text, { mode: FILE_MODE });
		await renameInto(temp, target);
	} catch (error) {
		await rm(temp, { force: true });
		return `the standing could not be written (${messageOf(error)}).`;
	}
	const landed = await readFile(target, "utf-8").catch(() => undefined);
	if (landed === text) return undefined;
	return "another session wrote the standing in the same instant, so this write was refused rather than forced over it — read it again.";
}

/** Remove the record this pass read, and only that one. */
async function remove(file: StandingFile, standing: Standing): Promise<StandingWrite> {
	const text = `${JSON.stringify(standing, null, "\t")}\n`;
	const target = standingFile(file.dir, standing.label);
	await removeIfProven(target, async (moved) => (await readFile(moved, "utf-8").catch(() => undefined)) === text);
	return { ok: true, standing };
}

/** The sentence an unusable record answers: no slot, and no guess at one. */
function unreadable(why: string): string {
	return `the standing cannot be read (${why}), so this build holds nothing for that label.`;
}
