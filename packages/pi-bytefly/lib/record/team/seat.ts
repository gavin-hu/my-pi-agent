/**
 * The seat's record: who holds it, for how long, and every way a write may be refused.
 *
 * The lease is one file in the board's directory, and this module is the whole of it: the shape, the
 * one expiry test, the four verbs that write it under the board's lock, and the refusals they answer
 * with. No card is named here — the office is a session's, and what a *card* says about taking it is
 * the extension's (`lead.ts`).
 *
 * Here since #1553: the round asks who holds the seat, and `/team leave` refuses a seated session, so
 * two entries read it and neither may import the other.
 *
 * Value-only, and no state: one call answers one caller, the clock is handed in, and the paths are the
 * caller's own. It imports no roster and no session — the word for an id is handed in as a
 * {@link SeatNamer}, so this module states the record and the door states where names come from.
 */

import { randomBytes } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { hasErrorCode, messageOf } from "../../base/errors.ts";
import { ensurePrivateDir, FILE_MODE } from "../../host/files.ts";
import type { SeatStanding } from "../board/contract.ts";
import { type BoardLock, lockBoard } from "../board/lock.ts";
import { removeIfProven, renameInto } from "../board/write.ts";
import { sameWho } from "../session/who.ts";

export const SEAT_FILE = "seat.json";

/** The shape this build writes, so a reader can tell its own record from a later build's. */
export const SEAT_VERSION = 2;

/**
 * How long one acquisition lasts without a renewal: the seat's whole liveness rule.
 *
 * Ten minutes, not thirty (#1133): the office is required, so a lead that died is a board nobody can
 * sign or land on, and the term is how long that lasts. A live lead renews at a third of it left,
 * which is far more often than a turn takes.
 */
export const LEASE_MS = 10 * 60_000;

/** When a holder renews: two thirds spent, so a lead's long turn never lapses in the middle of it. */
export const RENEW_AFTER_MS = LEASE_MS / 3;

/**
 * The one sentence a host that reports no id is refused with.
 *
 * Exported rather than worded at three doors, because a seat nobody can address is not a seat and
 * the fact is the same whichever verb asked: `/lead` and `land` print this.
 */
export const NO_ID_REFUSAL =
	"the host reports no session id, so this session cannot hold the seat — restart Pi, which reports one.";

/** Who holds the seat: the session's id, and nothing a rename could leave stale. */
export interface SeatHolder {
	/** The session's id, which is the whole identity a lease records. */
	id: string;
}

/**
 * How a surface spells an id: the team's name the roster holds for it, else the id's tail.
 *
 * A function rather than an optional word, so a sentence cannot be printed without an answer: a
 * caller hands the one resolver its door already read, and a holder with no record reads as its id.
 */
export type SeatNamer = (id: string) => string;

/** The board-wide `team state` debt kinds that can justify a standby election. */
export const SEAT_DEBT_KINDS = ["requested", "approve", "review", "land", "untold"] as const;

/** One kind of seat debt a standby election recorded. */
export type SeatDebtKind = (typeof SEAT_DEBT_KINDS)[number];

/** How a standby election came to hold the seat, written into the lease it took. */
export interface SeatTakeover {
	/** The automatic election, never a tool verb or a `/lead` word. */
	by: "standby";
	/** When the election took the seat. */
	at: number;
	/** The board-wide debt kinds that made the seat worth filling. */
	debt: SeatDebtKind[];
	/** Where the seat stood before the election. */
	previous: { kind: "none" } | { kind: "lapsed"; holder: SeatHolder; leaseUntil: number };
	/** The ordered eligible candidate ids the election chose from. */
	candidates: string[];
}

/** The seat as the file carries it. */
export interface SeatLease {
	/** The record's shape, so a later build can refuse what it does not know. */
	v: typeof SEAT_VERSION;
	/** Who holds it. */
	holder: SeatHolder;
	/** When this holder first took it, which a renewal keeps. */
	acquiredAt: number;
	/** When it was last renewed. */
	renewedAt: number;
	/** When it falls free without a renewal. */
	leaseUntil: number;
	/** Present only when a standby election took the seat; ordinary takes and hands omit it. */
	takeover?: SeatTakeover;
}

/** What a read found: a lease, no record at all, or a file this build cannot use. */
export type SeatRead = { kind: "none" } | { kind: "lease"; lease: SeatLease } | { kind: "unreadable"; why: string };

/**
 * The four answers a caller acts on: none, mine, somebody else's, or one that has run out under somebody else.
 *
 * `expired` is only ever a peer's lapsed record: a term that ran out while the record still named this
 * holder is `mine`, because nobody took it and the next door this holder opens renews it (#1750).
 */
export type SeatState = "none" | "mine" | "live" | "expired";

/**
 * Where the seat stands, for a surface that draws it: the read, the id asking, and the clock.
 *
 * Separate from {@link SeatState} because the two answer different questions. A door asks *may this
 * holder act*, and a lapsed lease is the same `no` whoever held it; a surface that draws the office
 * asks *who holds it now*, and there `mine-lapsed` is not `lapsed` — the reader is the one session
 * that may renew it with a keystroke (`/lead take`), and a chip that said nothing would hide the
 * one fact it exists for. `unreadable` rides the same read for the page's sake: a record nobody can
 * use is no seat, and it is a different sentence from an empty one.
 */
export type SeatPlace = "none" | "unreadable" | "mine" | "mine-lapsed" | "live" | "lapsed";

/**
 * Why a verb wrote nothing, as one closed set of reasons.
 *
 * Data rather than a sentence: the fact is the module's, and the advice a reader needs after it —
 * which door displaces a holder, which replaces debris — belongs to the door that answered. The
 * two words that name a holder carry the lease they name, because the word is resolved at print.
 */
export type SeatRefusal =
	| { kind: "none" }
	| { kind: "live"; lease: SeatLease }
	| { kind: "expired"; lease: SeatLease }
	| { kind: "unreadable"; why: string }
	| { kind: "busy" }
	| { kind: "failed"; why: string };

/** What a write did, or why it wrote nothing. */
export type SeatWrite =
	| {
			ok: true;
			/** The lease as it now stands on disk; absent when a drop removed nothing. */
			lease?: SeatLease;
			/** The lease this write displaced, when it displaced one — the holder a notice is owed. */
			displaced?: SeatLease;
	  }
	| { ok: false; refusal: SeatRefusal };

/** What every verb needs: the board's directory, its lock's directory, and the clock. */
export interface SeatFile {
	/** The board's directory, where the record lies. */
	dir: string;
	/** The board lock's directory: this machine's, never the store a sync client replicates. */
	lockDir: string;
	/** The moment the verb acts at, as epoch milliseconds. */
	now: number;
	/**
	 * A suite's seam: runs after the record is renamed into place and before it is read back — and, for
	 * a drop, after the drop has read its copy and before that copy is taken aside.
	 *
	 * That instant is the one a local lock cannot order — the window a sync client delivers the
	 * other machine's copy in — so a case stands here and writes the rival it means to lose to.
	 * The product supplies nothing.
	 */
	afterWrite?: (path: string) => Promise<void>;
}

/** One debt kind, narrowed from untrusted JSON. */
function isDebtKind(value: unknown): value is SeatDebtKind {
	return typeof value === "string" && (SEAT_DEBT_KINDS as readonly string[]).includes(value);
}

/** One optional takeover, narrowed from untrusted JSON, or nothing when it is malformed. */
export function asSeatTakeover(value: unknown): SeatTakeover | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const record = value as Record<string, unknown>;
	if (record.by !== "standby") return undefined;
	if (typeof record.at !== "number" || !Number.isFinite(record.at)) return undefined;
	if (!Array.isArray(record.debt) || !record.debt.every(isDebtKind)) return undefined;
	if (!Array.isArray(record.candidates) || !record.candidates.every((id) => typeof id === "string")) return undefined;
	const previous = record.previous;
	if (typeof previous !== "object" || previous === null) return undefined;
	const before = previous as Record<string, unknown>;
	let previousSeat: SeatTakeover["previous"];
	if (before.kind === "none") previousSeat = { kind: "none" };
	else if (before.kind === "lapsed") {
		const holder = before.holder;
		if (typeof holder !== "object" || holder === null) return undefined;
		const named = holder as Record<string, unknown>;
		if (typeof named.id !== "string" || named.id === "") return undefined;
		if (typeof before.leaseUntil !== "number" || !Number.isFinite(before.leaseUntil)) return undefined;
		previousSeat = { kind: "lapsed", holder: { id: named.id }, leaseUntil: before.leaseUntil };
	} else return undefined;
	return {
		by: "standby",
		at: record.at,
		debt: [...record.debt] as SeatDebtKind[],
		previous: previousSeat,
		candidates: [...record.candidates] as string[],
	};
}

/**
 * One record narrowed from untrusted JSON, or nothing when it is not one this build understands.
 *
 * Version 1 held a `label` beside the id; the label is dropped and the id kept, because the id is
 * the identity and the word is resolved where it is printed. A version-1 holder with no id answers
 * nothing at all: a seat nobody can be addressed at is debris, and the take's `steal` replaces it.
 */
export function asSeatLease(value: unknown): SeatLease | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	// The cast is the guarantee the checks below make: an object whose `v`, holder and three numbers
	// are read and validated one by one, so nothing past this line is a guess.
	const record = value as Record<string, unknown>;
	if (record.v !== 1 && record.v !== SEAT_VERSION) return undefined;
	const holder = record.holder;
	if (typeof holder !== "object" || holder === null) return undefined;
	const named = holder as Record<string, unknown>;
	if (typeof named.id !== "string" || named.id === "") return undefined;
	const numbers = [record.acquiredAt, record.renewedAt, record.leaseUntil];
	if (!numbers.every((each) => typeof each === "number" && Number.isFinite(each))) return undefined;
	// A malformed optional takeover is dropped rather than refusing the lease it rides on.
	const takeover = asSeatTakeover(record.takeover);
	return {
		v: SEAT_VERSION,
		holder: { id: named.id },
		acquiredAt: record.acquiredAt as number,
		renewedAt: record.renewedAt as number,
		leaseUntil: record.leaseUntil as number,
		...(takeover === undefined ? {} : { takeover }),
	};
}

/**
 * The holder this session is, or nothing when the host reports no id.
 *
 * One body for the two doors that mint a holder — `/lead` and `land` — so the shape
 * is written once and an id-less host is the same answer at each. The refusal is
 * {@link NO_ID_REFUSAL}: a session nobody can address cannot hold a seat.
 */
export function seatHolderOf(who: { id?: string }): SeatHolder | undefined {
	return who.id === undefined || who.id === "" ? undefined : { id: who.id };
}

/** Whether two holders are one: both are ids, so the id decides. */
export function sameSeat(a: SeatHolder, b: SeatHolder): boolean {
	return sameWho(a, b);
}

/**
 * The one expiry test: where the record stands at one moment, for the id asking or for nobody.
 *
 * A lease lapsing is the whole of the liveness rule (`leaseUntil`), and `holder` is optional because
 * a surface that draws the office is not a session: the page asks with nobody, the chip and `/lead`
 * ask with this session's id, and both get one answer from one clock. Every other seat question is
 * read from here — {@link seatState} derives the door's four words from it — so a second copy of
 * `now < leaseUntil` is the drift this function exists to prevent.
 */
export function seatPlaceOf(read: SeatRead, holder: SeatHolder | undefined, now: number): SeatPlace {
	if (read.kind === "unreadable") return "unreadable";
	if (read.kind === "none") return "none";
	const live = now < read.lease.leaseUntil;
	if (holder !== undefined && sameSeat(read.lease.holder, holder)) return live ? "mine" : "mine-lapsed";
	return live ? "live" : "lapsed";
}

/**
 * What the record says about one holder at one moment.
 *
 * A lapsed record is still its holder's own: nobody took it, so a lapse does not *create* a claim, it
 * preserves one, and the door that spends the office (the landing) renews it on the way through. That is
 * the rule {@link seatStanding} and {@link holdRefusal} already answer, and this is the fourth verb that
 * spends the office agreeing with them (#1750). `expired` is left for a record whose term ran out under
 * somebody else — a free take, and the word the door names with `/lead take`.
 */
export function seatState(lease: SeatLease | undefined, holder: SeatHolder, now: number): SeatState {
	if (lease === undefined) return "none";
	// The door's four words, read off the one expiry test: `mine-lapsed` is this holder's own record.
	const place = seatPlaceOf({ kind: "lease", lease }, holder, now);
	if (place === "mine" || place === "mine-lapsed") return "mine";
	return place === "live" ? "live" : "expired";
}

/** Why this holder may not take the seat, or undefined when it may. */
export function takeRefusal(lease: SeatLease | undefined, holder: SeatHolder, now: number): SeatRefusal | undefined {
	if (lease === undefined || sameSeat(lease.holder, holder)) return undefined;
	return now >= lease.leaseUntil ? undefined : { kind: "live", lease };
}

/**
 * Why this holder may not act on the seat it means to hand, renew or drop, or undefined when it may.
 *
 * One question, because the three verbs differ in what they write and not in who may write it: the
 * reason names the seat rather than the verb, so a caller cannot be told "hand on" while it was
 * dropping.
 */
export function holdRefusal(lease: SeatLease | undefined, holder: SeatHolder, now: number): SeatRefusal | undefined {
	if (lease === undefined) return { kind: "none" };
	if (sameSeat(lease.holder, holder)) return undefined;
	return now >= lease.leaseUntil ? { kind: "expired", lease } : { kind: "live", lease };
}

/** The lease one holder takes at `now`, keeping what the holder it replaces had that is its own. */
function nextLease(
	holder: SeatHolder,
	now: number,
	previous: SeatLease | undefined,
	takeover?: SeatTakeover,
): SeatLease {
	// What a renewal keeps and a hand does not: the record this holder already had, and with it the
	// acquisition time, which is this holder's rather than the seat's.
	const kept = previous !== undefined && sameSeat(previous.holder, holder) ? previous : undefined;
	return {
		v: SEAT_VERSION,
		holder,
		acquiredAt: kept === undefined ? now : kept.acquiredAt,
		renewedAt: now,
		leaseUntil: now + LEASE_MS,
		...(takeover === undefined ? {} : { takeover }),
	};
}

/** The record a board directory holds, or why it cannot be read. */
export async function readSeat(dir: string): Promise<SeatRead> {
	let text: string;
	try {
		text = await readFile(join(dir, SEAT_FILE), "utf-8");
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
	const lease = asSeatLease(parsed);
	return lease === undefined
		? { kind: "unreadable", why: "it is not a seat record this build understands" }
		: { kind: "lease", lease };
}

/** Take the seat for one holder, or say who holds it; `steal` displaces a live one. */
export async function takeSeat(
	file: SeatFile & { holder: SeatHolder; steal?: boolean; takeover?: SeatTakeover },
): Promise<SeatWrite> {
	return underLock(file, async (current) => {
		const refusal = takeRefusal(current.kind === "lease" ? current.lease : undefined, file.holder, file.now);
		if (refusal !== undefined && file.steal !== true) return { ok: false, refusal };
		if (current.kind === "unreadable" && file.steal !== true) {
			return { ok: false, refusal: { kind: "unreadable", why: current.why } };
		}
		const previous = current.kind === "lease" ? current.lease : undefined;
		const lease = nextLease(file.holder, file.now, previous, file.takeover);
		const failed = await writeSeat(file, lease);
		if (failed !== undefined) return { ok: false, refusal: failed };
		const displaced = previous !== undefined && !sameSeat(previous.holder, file.holder) ? previous : undefined;
		return { ok: true, lease, ...(displaced === undefined ? {} : { displaced }) };
	});
}

/** Extend this holder's term, which a live session does once two thirds of it is spent. */
export async function renewSeat(file: SeatFile & { holder: SeatHolder }): Promise<SeatWrite> {
	return underLock(file, async (current) => {
		if (current.kind === "unreadable") return { ok: false, refusal: { kind: "unreadable", why: current.why } };
		const lease = current.kind === "lease" ? current.lease : undefined;
		const refusal = holdRefusal(lease, file.holder, file.now);
		if (refusal !== undefined) return { ok: false, refusal };
		// `holdRefusal` has answered for both the empty record and somebody else's, so this is the mine case.
		const renewed = nextLease(file.holder, file.now, lease, lease?.takeover);
		const failed = await writeSeat(file, renewed);
		return failed === undefined ? { ok: true, lease: renewed } : { ok: false, refusal: failed };
	});
}

/** Give the seat to another holder, in one write. */
export async function handSeat(file: SeatFile & { holder: SeatHolder; to: SeatHolder }): Promise<SeatWrite> {
	return underLock(file, async (current) => {
		if (current.kind === "unreadable") return { ok: false, refusal: { kind: "unreadable", why: current.why } };
		const refusal = holdRefusal(current.kind === "lease" ? current.lease : undefined, file.holder, file.now);
		if (refusal !== undefined) return { ok: false, refusal };
		const lease = nextLease(file.to, file.now, undefined);
		const failed = await writeSeat(file, lease);
		if (failed !== undefined) return { ok: false, refusal: failed };
		return { ok: true, lease, ...(current.kind === "lease" ? { displaced: current.lease } : {}) };
	});
}

/** Leave the seat; a record this holder does not own is left for its owner. */
export async function dropSeat(file: SeatFile & { holder: SeatHolder }): Promise<SeatWrite> {
	return underLock(file, async (current) => {
		if (current.kind === "none") return { ok: true };
		if (current.kind === "unreadable") return { ok: false, refusal: { kind: "unreadable", why: current.why } };
		const refusal = holdRefusal(current.lease, file.holder, file.now);
		if (refusal !== undefined) return { ok: false, refusal };
		// The copy this pass read is the one that goes: a rival's newer record is put back by the
		// proof, so a drop a sync client raced does not delete the other machine's lease.
		const text = `${JSON.stringify(current.lease, null, "\t")}\n`;
		await file.afterWrite?.(join(file.dir, SEAT_FILE));
		const removed = await removeIfProven(join(file.dir, SEAT_FILE), async (moved) => {
			const found = await readFile(moved, "utf-8").catch(() => undefined);
			return found === text;
		});
		// A drop the proof refused is not a drop: a renewal landed over the copy this pass read, so the
		// seat is still somebody's and the door says so rather than reporting a seat that is still on disk.
		if (!removed) return { ok: false, refusal: { kind: "busy" } };
		return { ok: true, lease: current.lease };
	});
}

/**
 * Run one write under the board's lock, handing it what the record says.
 *
 * The read is inside the lock because every verb decides against it: a take refuses a live holder
 * it read before the window, so an acquisition outside it would be two winners. A lock nobody
 * released in time is no answer rather than a failure — the caller's next call reads again — so it
 * answers `busy`, the same reason a rival's rename does.
 */
async function underLock(file: SeatFile, run: (current: SeatRead) => Promise<SeatWrite>): Promise<SeatWrite> {
	ensurePrivateDir(file.dir);
	let lock: BoardLock | undefined;
	try {
		lock = await lockBoard(file.lockDir);
	} catch (error) {
		return { ok: false, refusal: { kind: "failed", why: messageOf(error) } };
	}
	if (lock === undefined) return { ok: false, refusal: { kind: "busy" } };
	try {
		return await run(await readSeat(file.dir));
	} finally {
		await lock.release();
	}
}

/**
 * Publish one lease, then prove it is the record that landed.
 *
 * A rename is the write, and the read back is the proof: a rival that renamed after this one — the
 * other machine's sync client, or a second pane — leaves bytes this pass did not write, and the
 * answer is `busy` rather than a lease nobody holds.
 */
async function writeSeat(file: SeatFile, lease: SeatLease): Promise<SeatRefusal | undefined> {
	const target = join(file.dir, SEAT_FILE);
	const temp = `${target}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
	const text = `${JSON.stringify(lease, null, "\t")}\n`;
	try {
		await writeFile(temp, text, { mode: FILE_MODE });
		await renameInto(temp, target);
	} catch (error) {
		await rm(temp, { force: true });
		return { kind: "failed", why: messageOf(error) };
	}
	await file.afterWrite?.(target);
	const landed = await readFile(target, "utf-8").catch(() => undefined);
	return landed === text ? undefined : { kind: "busy" };
}

/**
 * Whether this holder is the seat, read from the record: the one fact `who()` dresses an actor with.
 *
 * A lapsed lease that still names the caller is the caller's own — nobody took it, and the next door
 * renews it — so this asks who the record names and not whether the term has run out. That is the
 * rule `reconcile` states, and reading it here is what makes the office a live file read rather than
 * a branch entry a `/resume` could revive (#1133).
 */
export async function seatStanding(dir: string, holder: SeatHolder | undefined): Promise<SeatStanding | undefined> {
	if (holder === undefined) return undefined;
	const read = await readSeat(dir);
	return read.kind === "lease" && sameSeat(read.lease.holder, holder) ? "held" : undefined;
}
