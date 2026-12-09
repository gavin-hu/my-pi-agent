/**
 * The seat's lease: the one record that says who is the lead, and for how long.
 *
 * The seat used to be a property of the page — a branch entry reconciled against whether this
 * process serves one (`extensions/board/index.ts`) — so the role died with the browser tab and a
 * takeover cost a restart. Here it is a file: `<board>/seat.json`, beside the cards and the page's
 * own note, written by four verbs and read by every door that asks who the lead is.
 *
 * The rules are the ones a role needs and a mode cannot state:
 *
 * - **A lease, not a flag.** `leaseUntil` is the whole liveness rule. An active session renews when
 *   two thirds of the term are spent (`renewSeat`), and one that stopped stops renewing, so a dead
 *   process's seat falls free at {@link LEASE_MS} without anybody having to prove it dead. No pid is
 *   read: under a TTL a pid is a fact about one machine that nobody acts on.
 * - **An id, not a word.** The record holds the holder's id and nothing else, so a rename cannot
 *   leave it wearing a word nobody answers to. Every sentence that prints the holder takes a
 *   {@link SeatNamer} and resolves the word where it is printed — from the roster, at that moment —
 *   which is what moves a renamed holder's word with no write and lets a session that stopped read
 *   as its id's tail. A version-1 record still reads: its holder's `label` is dropped, and one with
 *   no id is debris rather than a seat.
 * - **One writer.** Every verb runs under the board's own lock (`lock.ts`), writes a temp file and
 *   renames it, then reads the bytes back. A rival that renamed over the name — another pane, or a
 *   sync client delivering the other machine's copy — is refused rather than forced, which is the
 *   rule `store.mutate` already holds for a card.
 * - **A hand is one write.** `handSeat` replaces the holder; there is no instant in which both
 *   names are the seat, so the giver cannot sign after it and the taker can.
 * - **One role.** The record says who holds the seat and nothing else about what they may do: the
 *   grant that once let a holder keep a card is gone (#1133), because a seat that works the card it
 *   approved is exactly the four eyes that card's gate exists for.
 * - **Fail closed.** A record this build cannot read is `unreadable`, which is *no seat* — the
 *   caller stands the mode down — and a take refuses to overwrite it without `steal`, so debris is
 *   a person's decision rather than a silent repair.
 *
 * The verbs answer why they wrote nothing as data — a {@link SeatRefusal} — and {@link refusalLine}
 * is the one body that words it. What a door adds after it is the door's own: that `/lead steal`
 * displaces a live holder is a fact about the way out, not about the seat.
 *
 * What this deliberately is not: a permission system. The lease says who acts as the lead; what a
 * lead may call is the runtime's closed tool set, and what a lead may decide is the card's gates.
 * Nothing here reads a card or writes one.
 *
 * Value-only, and no state: one call answers one caller, the clock is handed in, and the paths are
 * the caller's own. It imports no roster and no session — the word for an id is handed in as a
 * {@link SeatNamer}, so this module states the record and the door states where names come from.
 */

import { randomBytes } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { hasErrorCode, messageOf } from "../../../lib/base/errors.ts";
import { ensurePrivateDir, FILE_MODE } from "../../../lib/host/files.ts";
import { sameWho } from "../../../lib/record/session/who.ts";
import { cardRef, holds } from "../../../lib/record/board/card.ts";
import type { Actor, SeatStanding } from "../../../lib/record/board/contract.ts";
import type { BoardAuthority } from "../../../lib/record/board/settings.ts";
import type { BoardStore } from "./door.ts";
import { type BoardLock, lockBoard } from "../../../lib/record/board/lock.ts";
import { removeIfProven, renameInto } from "../../../lib/record/board/write.ts";
import { notToldLine } from "./lead.ts";

/** The record's file, beside the board's `cards/` directory and the page's `page.json`. */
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
}

/** What a read found: a lease, no record at all, or a file this build cannot use. */
export type SeatRead = { kind: "none" } | { kind: "lease"; lease: SeatLease } | { kind: "unreadable"; why: string };

/** The four answers a caller acts on: none, mine, somebody else's, or one that has run out. */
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
	return {
		v: SEAT_VERSION,
		holder: { id: named.id },
		acquiredAt: record.acquiredAt as number,
		renewedAt: record.renewedAt as number,
		leaseUntil: record.leaseUntil as number,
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
 * `expired` is nobody's, and that is the whole of the lapse rule: a run-out record is free to take,
 * and its former holder has to say so to anyone who asks by reading {@link holderText}.
 */
export function seatState(lease: SeatLease | undefined, holder: SeatHolder, now: number): SeatState {
	if (lease === undefined) return "none";
	// The door's four words, read off the one expiry test: a lapse is `expired` whether or not this
	// holder is its former one, because `/lead take` is the open word either way.
	const place = seatPlaceOf({ kind: "lease", lease }, holder, now);
	if (place === "mine") return "mine";
	return place === "live" ? "live" : "expired";
}

/**
 * How the record reads in a sentence: `gavin holds it, 14m left` or `gavin held it, lapsed 2m ago`.
 *
 * The remaining term is what a reader decides on — a seat with four minutes left is one to renew
 * before a sign, and a lapsed one is a take — so it rides the same clause as the word.
 */
export function holderText(lease: SeatLease, namer: SeatNamer, now: number): string {
	const term = lease.leaseUntil - now;
	const word = namer(lease.holder.id);
	return term > 0 ? `${word} holds it, ${termText(term)} left` : `${word} held it, lapsed ${termText(-term)} ago`;
}

/** A term as a reader says it: `30m`, and nothing finer than a minute. */
export function termText(term: number): string {
	return `${Math.max(1, Math.round(term / 60_000))}m`;
}

/**
 * The line a take answers with: who holds it, the term left, and the one word that gives it back.
 *
 * One line for a take and for a renewal, because they are the same news to the person who typed `take` —
 * the seat is theirs for another term. What differs, who was displaced and told, is a clause the caller
 * appends rather than a second vocabulary for the same office.
 */
export function seatLine(lease: SeatLease, namer: SeatNamer, now: number): string {
	return `seat: ${namer(lease.holder.id)} · ${termText(lease.leaseUntil - now)} left · \`/lead drop\` gives it back`;
}

/**
 * The one sentence a refusal is worded as: the fact, with no advice after it.
 *
 * The advice is the answering door's — a live holder is displaced by `/lead steal`, which only a
 * person can type, and a landing adds what it was trying to do — so a caller appends its own and the
 * fact cannot drift between them.
 */
export function refusalLine(refusal: SeatRefusal, namer: SeatNamer, now: number): string {
	switch (refusal.kind) {
		case "none":
			return "there is no seat on this board";
		case "live":
		case "expired":
			return holderText(refusal.lease, namer, now);
		case "unreadable":
			return `the seat record cannot be read (${refusal.why})`;
		case "busy":
			return "the seat is being written by another session; ask again";
		case "failed":
			return `the seat could not be written (${refusal.why}) — ask again`;
	}
}

/**
 * The sentence a take answers a refusal with: the fact, then the one door that gets past it.
 *
 * `steal` is a word only a person types (#1133), so the advice names `/lead steal` and not the
 * argument a tool used to carry: a model told to pass `steal: true` would be told to do what it may
 * not, and the refusal is where that rule is read. Only the landing's verdict, which answers with its
 * own frame, words its own.
 */
export function takeRefusedLine(refusal: SeatRefusal, namer: SeatNamer, now: number): string {
	const fact = refusalLine(refusal, namer, now);
	if (refusal.kind === "live")
		return `${fact} — \`/lead steal\` takes it over, and ${namer(refusal.lease.holder.id)} is told.`;
	if (refusal.kind === "unreadable") return `${fact} — \`/lead steal\` replaces it.`;
	return `${fact}.`;
}

/** What a displaced holder is told, when another session takes the seat it had. */
export function displacedNotice(taker: string): string {
	return `${taker} has taken the board's seat — \`/lead take\` if you mean to hold it again.`;
}

/** What the peer a seat is handed to is told. */
export function handedNotice(from: string): string {
	return `${from} handed you the board's seat — present, dispatch, and \`/lead drop\` when you are done.`;
}

/**
 * The clause a displacement owes, or nothing when nobody was displaced.
 *
 * The send is the caller's: a hand is written by `/lead hand`, and every line that displaces names the taker —
 * and each has its own bus seam, so they hand one in rather than this module reaching for a
 * transport it would have to keep. `was told` and `notToldLine` are the two facts `land`
 * reports, so a bus that refused reads the same way at every door.
 */
export async function tellDisplaced(
	send: (to: string, text: string) => Promise<string | undefined>,
	displaced: SeatLease | undefined,
	taker: string,
	namer: SeatNamer,
): Promise<string> {
	if (displaced === undefined) return "";
	const word = namer(displaced.holder.id);
	const reason = await send(displaced.holder.id, displacedNotice(taker)).catch(() => "the bus refused");
	return reason === undefined ? ` · ${word} was told` : ` · ${notToldLine(word, reason)}`;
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
function nextLease(holder: SeatHolder, now: number, previous: SeatLease | undefined): SeatLease {
	// What a renewal keeps and a hand does not: the record this holder already had, and with it the
	// acquisition time, which is this holder's rather than the seat's.
	const kept = previous !== undefined && sameSeat(previous.holder, holder) ? previous : undefined;
	return {
		v: SEAT_VERSION,
		holder,
		acquiredAt: kept === undefined ? now : kept.acquiredAt,
		renewedAt: now,
		leaseUntil: now + LEASE_MS,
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
export async function takeSeat(file: SeatFile & { holder: SeatHolder; steal?: boolean }): Promise<SeatWrite> {
	return underLock(file, async (current) => {
		const refusal = takeRefusal(current.kind === "lease" ? current.lease : undefined, file.holder, file.now);
		if (refusal !== undefined && file.steal !== true) return { ok: false, refusal };
		if (current.kind === "unreadable" && file.steal !== true) {
			return { ok: false, refusal: { kind: "unreadable", why: current.why } };
		}
		const previous = current.kind === "lease" ? current.lease : undefined;
		const lease = nextLease(file.holder, file.now, previous);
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
		const renewed = nextLease(file.holder, file.now, lease);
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

/**
 * Why this session may not take the seat it means to, or `undefined` when it may.
 *
 * The seat narrows the tool set to coordination and refuses `edit`, and the stand-down that would
 * give the tools back is the leave a card in `execute` refuses — so a session working a card cannot
 * hold the office as well, and the card is what it gives back first (#1133: four eyes, and the seat
 * is one pair of them). One door asks — `/lead` — so the card read is handed in and the sentence
 * lives here once.
 */
export async function seatTakeRefusal(input: { store: BoardStore; me: Actor }): Promise<string | undefined> {
	const working = (await input.store.list()).find((card) => card.lane === "execute" && holds(card, input.me));
	if (working === undefined) return undefined;
	return `the seat cannot \`edit\`, and ${cardRef(working.id)} execute is yours — \`card release ${working.id}\` frees it before taking the seat.`;
}

/**
 * Renew an unattended board's office before a call spends its pen.
 *
 * A turn is one stretch of work and the term is ten minutes, so a session that signs and lands at the
 * end of a long turn would otherwise be spending a lease that lapsed while it worked — and a lapsed
 * lease is one another `/lead` may take (`takeRefusal` lets an expired record go). The renewal is the
 * pen's own heartbeat, and it is only the unattended board's: on a `person` board the lead does not
 * act, so there is nothing to keep alive. Costless when the term is fresh — a read and no write.
 */
export async function renewForPen(
	file: SeatFile & { holder: SeatHolder | undefined; authority: BoardAuthority },
): Promise<void> {
	if (file.authority !== "lead" || file.holder === undefined) return;
	const read = await readSeat(file.dir).catch(() => undefined);
	if (read?.kind !== "lease" || !sameSeat(read.lease.holder, file.holder)) return;
	// The same threshold the turn's reconcile uses, so a call at the top of a term moves nothing.
	if (read.lease.leaseUntil - file.now >= RENEW_AFTER_MS) return;
	// A refusal is the store's answer and not this call's business: the gate has already decided
	// whether the pen may be spent, and a heartbeat that could refuse the call would be a second gate.
	await renewSeat({ dir: file.dir, lockDir: file.lockDir, now: file.now, holder: file.holder }).catch(() => undefined);
}
