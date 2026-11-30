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
 * What it deliberately is not: a heartbeat. Liveness is the roster's one rule (`rosterStateOf`), read
 * here from a roster the caller hands in — so this file states who holds a slot, the bus states
 * whether that session is running, and there is no second clock to disagree with the first.
 *
 * Value-only, and no state: one call answers one caller, the clock and the roster are handed in, and
 * the paths are the caller's own.
 */

import { randomBytes } from "node:crypto";
import { readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { hasErrorCode, messageOf } from "../errors.ts";
import { FILE_MODE, ensurePrivateDir } from "../json.ts";
import { type EffectClass, EFFECT_CLASSES } from "../policy.ts";
import { labelKey } from "../session-address.ts";
import { type PeerRow, type RosterSession, type RosterState, rosterStateOf } from "../session-roster.ts";
import { type BoardLock, lockBoard } from "./lock.ts";
import { removeIfProven } from "./proven-remove.ts";
import { type Skip } from "./read.ts";
import { renameInto } from "./store.ts";
import type { TeammateRow } from "./teammates.ts";

/** The directory under a board that holds one file per label. */
export const STANDINGS_DIR_NAME = "standings";

/** The shape this build writes, so a reader can tell its own record from a later build's. */
export const STANDING_VERSION = 1;

/** Who holds a slot: the session's id when it has one, the name its cards are read against, its pid. */
export interface StandingHolder {
	/** The session's id, when the host reports one. */
	id?: string;
	/** The label another session addresses it by. */
	label: string;
	/** The process that took it, for the roster's own liveness rule. */
	pid?: number;
}

/** A role slot as the file carries it: a holder and its grants, or a person's retirement. */
export interface Standing {
	/** The record's shape. */
	v: typeof STANDING_VERSION;
	/** The label the slot is filed under. */
	label: string;
	/** Whether a session holds it, or a person has retired it. */
	kind: "teammate" | "retired";
	/** The effect classes the holder joined with. */
	grants: EffectClass[];
	/** Who holds it; absent on a retired slot. */
	holder?: StandingHolder;
	/** When this holder first took it, which a re-join keeps. */
	since: number;
	/** When the record last moved. */
	lastSeen: number;
	/** The retirement a person wrote, when it has one. */
	retired?: { why: string; ask: string; at: number };
}

/**
 * What a slot is doing: free, retired by a person, or the roster's own answer for its holder.
 *
 * `absent` is a holder the roster has no row for; `unknown` is no roster to ask. Both refuse a take,
 * because a take that cannot place the holder could displace a working session.
 */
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

/** The directory one board's standings live in. */
export function standingsDir(dir: string): string {
	return join(dir, STANDINGS_DIR_NAME);
}

/** The file one label's record lives in, keyed so two spellings cannot make two slots. */
export function standingFile(dir: string, label: string): string {
	return join(standingsDir(dir), `${labelKey(label)}.json`);
}

/** One record narrowed from untrusted JSON, or nothing when it is not one this build understands. */
export function asStanding(value: unknown): Standing | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	// The cast is the guarantee the checks below make: every field is read and validated one by one,
	// so nothing past this line is a guess.
	const record = value as Record<string, unknown>;
	if (record.v !== STANDING_VERSION) return undefined;
	if (typeof record.label !== "string" || record.label === "") return undefined;
	if (record.kind !== "teammate" && record.kind !== "retired") return undefined;
	const classes = Array.isArray(record.grants) ? record.grants : undefined;
	if (classes === undefined || !classes.every(isClass)) return undefined;
	if (typeof record.since !== "number" || typeof record.lastSeen !== "number") return undefined;
	const holder = asHolder(record.holder);
	if (record.holder !== undefined && holder === undefined) return undefined;
	const retired = asRetirement(record.retired);
	if (record.retired !== undefined && retired === undefined) return undefined;
	return {
		v: STANDING_VERSION,
		label: record.label,
		kind: record.kind,
		grants: classes,
		...(holder === undefined ? {} : { holder }),
		since: record.since,
		lastSeen: record.lastSeen,
		...(retired === undefined ? {} : { retired }),
	};
}

/** Whether a value is one of the effect classes the policy knows. */
function isClass(value: unknown): value is EffectClass {
	return typeof value === "string" && (EFFECT_CLASSES as readonly string[]).includes(value);
}

/** A holder narrowed from untrusted JSON. */
function asHolder(value: unknown): StandingHolder | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const holder = value as Record<string, unknown>;
	if (typeof holder.label !== "string" || holder.label === "") return undefined;
	if (holder.id !== undefined && typeof holder.id !== "string") return undefined;
	if (holder.pid !== undefined && typeof holder.pid !== "number") return undefined;
	return {
		...(holder.id === undefined ? {} : { id: holder.id }),
		label: holder.label,
		...(holder.pid === undefined ? {} : { pid: holder.pid }),
	};
}

/** A retirement narrowed from untrusted JSON: a person's decision needs the reason and the name. */
function asRetirement(value: unknown): Standing["retired"] {
	if (typeof value !== "object" || value === null) return undefined;
	const retired = value as Record<string, unknown>;
	if (typeof retired.why !== "string" || typeof retired.ask !== "string" || typeof retired.at !== "number") {
		return undefined;
	}
	return { why: retired.why, ask: retired.ask, at: retired.at };
}

/** Whether two holders are one: the ids when both sides have one, else the label without case. */
export function sameHolder(a: StandingHolder, b: StandingHolder): boolean {
	const both = a.id !== undefined && b.id !== undefined;
	return both ? a.id === b.id : labelKey(a.label) === labelKey(b.label);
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

/**
 * The holder a session takes a name as: its id, the address a notice reaches, and its process.
 *
 * The **address**, never the name: a standing names its holder the way the bus does, so a writer that
 * used the team's word wrote a slot nothing could find again — the free draw lost it, `/team exit`
 * could not drop it, and liveness read the holder absent. One body, so no writer can pick the wrong
 * half of `SessionName`.
 */
export function holderOf(me: { id?: string; label: string }): StandingHolder {
	return { ...(me.id === undefined ? {} : { id: me.id }), label: me.label, pid: process.pid };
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
 * The name whose slot this session holds, from standings the caller already read.
 *
 * A slot names its holder by id when both sides have one, and answers nothing when more than one
 * could fit: a name drawn from two records is a guess, and a caller with no answer draws the
 * address it already has. A retired slot names nobody — it is a tombstone, not a holder.
 */
export function slotNameOf(standings: readonly Standing[], holder: { id?: string; label: string }): string | undefined {
	const slots = standings.filter(
		(standing) => standing.kind === "teammate" && standing.holder !== undefined && sameHolder(standing.holder, holder),
	);
	const byId = holder.id === undefined ? [] : slots.filter((standing) => standing.holder?.id === holder.id);
	const found = byId.length > 0 ? byId : slots;
	return found.length === 1 ? found[0]?.label : undefined;
}

/**
 * The roster as a reader's rows: each session carrying the team's word for it when a slot holds one.
 *
 * One body for every surface that prints a session by name — the page's snapshot, `board list`, and
 * `/team`'s round — because a name resolved twice is a name that drifts, and these three read the same
 * two files to answer it. A session no slot holds keeps the record exactly as the bus wrote it: absent
 * is the answer, never the address under another key.
 *
 * Pure, and takes standings the caller already read: `readStandings` is the board's own read, and a
 * caller that cannot read it passes nothing and gets the records it had.
 */
export function namedRows(roster: readonly RosterSession[], standings: readonly Standing[]): TeammateRow[] {
	return roster.map((session) => {
		const name = slotNameOf(standings, session);
		return name === undefined ? session : { ...session, name };
	});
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

/** The record one label holds, or why it cannot be read. */
export async function readStanding(dir: string, label: string): Promise<StandingRead> {
	let text: string;
	try {
		text = await readFile(standingFile(dir, label), "utf-8");
	} catch (error) {
		// Nothing there is the ordinary answer; a file that cannot be read at all is not.
		return hasErrorCode(error, "ENOENT") ? { kind: "none" } : { kind: "unreadable", why: messageOf(error) };
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		return { kind: "unreadable", why: messageOf(error) };
	}
	const standing = asStanding(parsed);
	return standing === undefined
		? { kind: "unreadable", why: "it is not a standing this build understands" }
		: { kind: "standing", standing };
}

/** Every record one board holds, in label order, with the files it could not use named. */
export async function readStandings(dir: string): Promise<{ standings: Standing[]; unreadable: Skip[] }> {
	const names = await readdir(standingsDir(dir)).catch((error: unknown) => {
		if (hasErrorCode(error, "ENOENT")) return [];
		throw error;
	});
	const standings: Standing[] = [];
	const unreadable: Skip[] = [];
	for (const name of names.filter((each) => each.endsWith(".json")).sort()) {
		const text = await readFile(join(standingsDir(dir), name), "utf-8").catch(() => undefined);
		const parsed = text === undefined ? undefined : parseOrUndefined(text);
		const standing = parsed === undefined ? undefined : asStanding(parsed);
		if (standing === undefined)
			unreadable.push({
				file: name,
				why: text === undefined ? "it could not be read" : "it is not a standing this build understands",
			});
		else standings.push(standing);
	}
	return { standings, unreadable };
}

/** JSON, or nothing when the file is not JSON at all. */
function parseOrUndefined(text: string): unknown {
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return undefined;
	}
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
	const { standings } = await readStandings(file.dir);
	const released: string[] = [];
	const refused: string[] = [];
	for (const slot of standings) {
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
