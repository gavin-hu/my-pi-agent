/**
 * A slot's record: the file under `standings/`, and the name it gives a session.
 *
 * The floor's peer of [`session-files.ts`](./session-files.ts), which reads `sessions/` under the same
 * rule: a value-only module over files a caller hands it a directory for, opening nothing else. A
 * *slot* is the file; a [`Standing`](./session-slots.ts) is what it says; the joins here answer "what
 * is this session called" from slots a caller already read, so a reader never has to import the
 * board's decisions to name a peer (#1089).
 *
 * What a slot *may become* — the take, the drop, the retirement, the liveness a refusal turns on — is
 * `./workflow/standing.ts`, above this module and free to import it. Nothing here reaches the domain:
 * that direction is what lets `extensions/session-bus` name a session without loading a workflow rule
 * (`test/layering.test.ts`).
 */

import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { EffectClass } from "./effects.ts";
import { EFFECT_CLASSES } from "./effects.ts";
import { hasErrorCode, messageOf } from "./errors.ts";
import { labelKey } from "./session-address.ts";
import type { RosterSession } from "./session-roster.ts";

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

/** What a read found: a slot, no file at all, or a file this build cannot use. */
export type StandingRead =
	| { kind: "none" }
	| { kind: "standing"; standing: Standing }
	| { kind: "unreadable"; why: string };

/**
 * A slot file this build could not read: its name, and why.
 *
 * Not the card reader's `Skip`, which also carries the id a file name spells — a slot is filed under
 * its label, so it has no id to match a refusal against, and a shape that named one would be a field
 * no reader could fill.
 */
export interface UnreadableSlot {
	/** The file name, as the directory lists it. */
	file: string;
	/** What is wrong, phrased for a reader. */
	why: string;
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

/** JSON, or nothing when the file is not JSON at all. */
function parseOrUndefined(text: string): unknown {
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return undefined;
	}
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

/** Every slot one board holds, in label order, with the files it could not use named. */
export async function readSlots(dir: string): Promise<{ slots: Standing[]; unreadable: UnreadableSlot[] }> {
	const names = await readdir(standingsDir(dir)).catch((error: unknown) => {
		if (hasErrorCode(error, "ENOENT")) return [];
		throw error;
	});
	const slots: Standing[] = [];
	const unreadable: UnreadableSlot[] = [];
	for (const name of names.filter((each) => each.endsWith(".json")).sort()) {
		const text = await readFile(join(standingsDir(dir), name), "utf-8").catch(() => undefined);
		const parsed = text === undefined ? undefined : parseOrUndefined(text);
		const standing = parsed === undefined ? undefined : asStanding(parsed);
		if (standing === undefined)
			unreadable.push({
				file: name,
				why: text === undefined ? "it could not be read" : "it is not a standing this build understands",
			});
		else slots.push(standing);
	}
	return { slots, unreadable };
}

/** Whether two holders are one: the ids when both sides have one, else the label without case. */
export function sameHolder(a: StandingHolder, b: StandingHolder): boolean {
	const both = a.id !== undefined && b.id !== undefined;
	return both ? a.id === b.id : labelKey(a.label) === labelKey(b.label);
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

/**
 * The name whose slot this session holds, from slots the caller already read.
 *
 * A slot names its holder by id when both sides have one, and answers nothing when more than one
 * could fit: a name drawn from two records is a guess, and a caller with no answer draws the address
 * it already has. A retired slot names nobody — it is a tombstone, not a holder.
 */
export function slotNameOf(slots: readonly Standing[], holder: { id?: string; label: string }): string | undefined {
	const mine = slots.filter(
		(standing) => standing.kind === "teammate" && standing.holder !== undefined && sameHolder(standing.holder, holder),
	);
	const byId = holder.id === undefined ? [] : mine.filter((standing) => standing.holder?.id === holder.id);
	const found = byId.length > 0 ? byId : mine;
	return found.length === 1 ? found[0]?.label : undefined;
}

/**
 * One bus record as the join hands it back: the record, and the team's word for it when a slot holds
 * one.
 *
 * The bus row is what the caller read; `name` is the slot's label, absent when no slot answers — the
 * ordinary answer for a caller that never read the board's directory, and the row then draws its
 * address.
 */
export type TeammateRow = RosterSession & { name?: string };

/**
 * The roster as a reader shows it: each session carrying the team's word for it when a slot holds one.
 *
 * One body for every surface that prints a session by name — the page's snapshot, `board list` and
 * `/team`'s round, and now `/sessions` — because a name resolved twice is a name that drifts, and
 * these read the same two things to answer it. A session no slot holds keeps the record exactly as
 * the bus wrote it: absent is the answer, never the address under another key.
 *
 * Pure, and takes slots the caller already read: `readSlots` is the board's own read, and a caller
 * that cannot read it passes nothing and gets the records it had.
 */
export function namedRows(roster: readonly RosterSession[], slots: readonly Standing[]): TeammateRow[] {
	return roster.map((session) => {
		const name = slotNameOf(slots, session);
		return name === undefined ? session : { ...session, name };
	});
}
