/**
 * The seat's lease: the one record that says who is the lead, for how long, and whether it may work.
 *
 * The seat used to be a property of the page — a branch entry reconciled against whether this
 * process serves one (`extensions/board/index.ts`) — so the role died with the browser tab and a
 * takeover cost a restart. Here it is a file: `<board>/seat.json`, beside the cards and the page's
 * own note, written by four verbs and read by every door that asks who the lead is.
 *
 * The rules are the ones a role needs and a mode cannot state:
 *
 * - **A lease, not a flag.** `leaseUntil` is the whole liveness rule. An active session renews when
 *   half the term is spent (`renewSeat`), and one that stopped stops renewing, so a dead process's
 *   seat falls free at {@link LEASE_MS} without anybody having to prove it dead. No pid is read:
 *   under a TTL a pid is a fact about one machine that nobody acts on.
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
 * - **One permission.** `work` is the one thing on the record that is not the role: it says the
 *   holder may hold a card (`setWorkSeat`, one write), an older build that does not know it keeps
 *   the seat coordination-only, and a hand starts the next holder without it — the seat changes
 *   hands, the permission is asked for again.
 * - **Fail closed.** A record this build cannot read is `unreadable`, which is *no seat* — the
 *   caller stands the mode down — and a take refuses to overwrite it without `steal`, so debris is
 *   a person's decision rather than a silent repair.
 *
 * The verbs answer why they wrote nothing as data — a {@link SeatRefusal} — and {@link refusalLine}
 * is the one body that words it. What a door adds after it is the door's own: that `team seat take
 * steal: true` displaces a live holder is a fact about the way out, not about the seat.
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
import { hasErrorCode, messageOf } from "../core/errors.ts";
import { ensurePrivateDir, FILE_MODE } from "../core/files.ts";
import { sameWho } from "../session/who.ts";
import { cardRef } from "../board/card.ts";
import { type BoardLock, lockBoard } from "../board/lock.ts";
import { removeIfProven, renameInto } from "../board/write.ts";
import { notToldLine } from "./lead.ts";

/** The record's file, beside the board's `cards/` directory and the page's `page.json`. */
export const SEAT_FILE = "seat.json";

/** The shape this build writes, so a reader can tell its own record from a later build's. */
export const SEAT_VERSION = 2;

/**
 * How long one acquisition lasts without a renewal: the seat's whole liveness rule.
 *
 * Ten minutes, not thirty (#1133): the office is required, so a lead that died is a board nobody can
 * sign or land on, and the term is how long that lasts. A working lead renews at a third of it left,
 * which is far more often than a turn takes.
 */
export const LEASE_MS = 10 * 60_000;

/** When a holder renews: two thirds spent, so a session that is working never lapses mid-turn. */
export const RENEW_AFTER_MS = LEASE_MS / 3;

/**
 * The one sentence a host that reports no id is refused with.
 *
 * Exported rather than worded at three doors, because a seat nobody can address is not a seat and
 * the fact is the same whichever verb asked: `/lead`, `team seat` and `land` all print this.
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
	/**
	 * Whether this holder may work a card, which the seat's coordination set otherwise refuses.
	 *
	 * A grant, not a mode: a lease without it is the seat the round knows, and the holder asks for it
	 * with a verb that writes this one field. It is deliberately not inherited by a `hand` — the seat
	 * changes hands, the permission does not.
	 */
	work?: true;
}

/** What a read found: a lease, no record at all, or a file this build cannot use. */
export type SeatRead = { kind: "none" } | { kind: "lease"; lease: SeatLease } | { kind: "unreadable"; why: string };

/** The four answers a caller acts on: none, mine, somebody else's, or one that has run out. */
export type SeatState = "none" | "mine" | "live" | "expired";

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
	 * A suite's seam: runs after the record is renamed into place and before it is read back.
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
		// Fail closed: a permission reads only as an explicit true, so a hand-edited word or a field a
		// later build does not understand leaves the seat coordination-only.
		...(record.work === true ? { work: true as const } : {}),
	};
}

/**
 * The holder this session is, or nothing when the host reports no id.
 *
 * One body for the three doors that mint a holder — `/lead`, `team seat` and `land` — so the shape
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
 * What the record says about one holder at one moment.
 *
 * `expired` is nobody's, and that is the whole of the lapse rule: a run-out record is free to take,
 * and its former holder has to say so to anyone who asks by reading {@link holderText}.
 */
export function seatState(lease: SeatLease | undefined, holder: SeatHolder, now: number): SeatState {
	if (lease === undefined) return "none";
	if (now >= lease.leaseUntil) return "expired";
	return sameSeat(lease.holder, holder) ? "mine" : "live";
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

/** The line a take answers with: who holds it, the term, and what the seat may do. */
export function seatLine(lease: SeatLease, namer: SeatNamer, now: number): string {
	const word = namer(lease.holder.id);
	// The one clause that differs by the grant, because it is the one consequence a reader acts on:
	// the coordination seat refuses writes, and the working seat is gated by its card instead.
	const may = lease.work === true ? "one card, gated as a peer" : "writes refused until `/lead drop`";
	return `seat: ${word} · lease ${termText(lease.leaseUntil - now)} · ${may}`;
}

/** The line a grant answers with, and a withdrawal: the seat's own words for what it may now do. */
export function grantLine(lease: SeatLease, namer: SeatNamer, now: number, work: boolean): string {
	const word = namer(lease.holder.id);
	return work
		? `seat: \`work\` granted · ${word} · lease ${termText(lease.leaseUntil - now)} left · one card, gated as a peer`
		: `seat: \`work\` withdrawn · ${word} · lease ${termText(lease.leaseUntil - now)} left · writes refused until \`/lead drop\``;
}

/** The line a renewal answers with: the seat is still this session's, and for how long. */
export function renewedLine(lease: SeatLease, namer: SeatNamer, now: number): string {
	return `seat renewed · ${namer(lease.holder.id)} · ${termText(lease.leaseUntil - now)} left`;
}

/**
 * The one sentence a refusal is worded as: the fact, with no advice after it.
 *
 * The advice is the answering door's — `take steal: true` displaces a live holder at the two takes,
 * `team seat take` replaces debris at every door, and a landing adds what it was trying to do — so
 * a caller appends its own and the fact cannot drift between them.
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
 * The sentence a session holding an `execute` card is told when it reaches for the seat without the grant.
 *
 * The seat it would take narrows the tools that card needs, and the stand-down that would give them
 * back is the leave the card itself refuses (`leave.ts`) — so a take in that state strands the card,
 * and the grant is the door out. Two doors ask (the mode's `/lead` and the board's `take`), so the
 * words and the rule are one body here; which card is the caller's own read, because a card is the
 * store's, not the lease's.
 */
export function workingRefusal(working: { id: string } | undefined): string | undefined {
	if (working === undefined) return undefined;
	return `the seat cannot \`edit\`: ${cardRef(working.id)} execute is yours — \`board seat work\` holds the seat and that card, or \`card release ${working.id}\` frees it.`;
}

/**
 * The sentence a take answers a refusal with: the fact, then the one door that gets past it.
 *
 * A take is the only verb that can displace a live holder or replace debris, and every door that
 * takes the seat — `/lead`, the board's `take`, and the `work` grant that takes it too — says the
 * same thing after the fact, since `/lead` takes no flags by design (#1122). So the advice is one
 * body beside the fact it follows, with the door a parameter: a session already working a card can
 * only get past a live holder through `work`, so telling it `take` would name a door its own card
 * has just closed. Only the landing's verdict, which answers with its own frame, words its own.
 */
export function takeRefusedLine(refusal: SeatRefusal, namer: SeatNamer, now: number, door = "team seat take"): string {
	const fact = refusalLine(refusal, namer, now);
	if (refusal.kind === "live")
		return `${fact} — \`${door} steal: true\` takes it over, and ${namer(refusal.lease.holder.id)} is told.`;
	if (refusal.kind === "unreadable") return `${fact} — \`${door} steal: true\` replaces it.`;
	return `${fact}.`;
}

/** What a displaced holder is told, when another session takes the seat it had. */
export function displacedNotice(taker: string): string {
	return `${taker} has taken the board's seat — \`team seat take\` if you mean to hold it again.`;
}

/** What the peer a seat is handed to is told. */
export function handedNotice(from: string): string {
	return `${from} handed you the board's seat — present, dispatch, and \`team seat drop\` when you are done.`;
}

/**
 * The clause a displacement owes, or nothing when nobody was displaced.
 *
 * The send is the caller's: two surfaces answer a take — `/lead` and the round's `team seat` —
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
function nextLease(holder: SeatHolder, now: number, previous: SeatLease | undefined, work?: boolean): SeatLease {
	// What a renewal keeps and a hand does not: the record this holder already had. Two things ride
	// with it — the acquisition time, which is this holder's, and the work grant, which is this
	// holder's permission; `work` is the caller's own answer and wins when it is given.
	const kept = previous !== undefined && sameSeat(previous.holder, holder) ? previous : undefined;
	const grant = work ?? kept?.work === true;
	return {
		v: SEAT_VERSION,
		holder,
		acquiredAt: kept === undefined ? now : kept.acquiredAt,
		renewedAt: now,
		leaseUntil: now + LEASE_MS,
		...(grant ? { work: true as const } : {}),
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

/** Take the seat for one holder, or say who holds it. */
/** Take the seat for one holder, or say who holds it. `work` asks for the grant in the same write. */
export async function takeSeat(
	file: SeatFile & { holder: SeatHolder; steal?: boolean; work?: boolean },
): Promise<SeatWrite> {
	return underLock(file, async (current) => {
		const refusal = takeRefusal(current.kind === "lease" ? current.lease : undefined, file.holder, file.now);
		if (refusal !== undefined && file.steal !== true) return { ok: false, refusal };
		if (current.kind === "unreadable" && file.steal !== true) {
			return { ok: false, refusal: { kind: "unreadable", why: current.why } };
		}
		const previous = current.kind === "lease" ? current.lease : undefined;
		const lease = nextLease(file.holder, file.now, previous, file.work);
		const failed = await writeSeat(file, lease);
		if (failed !== undefined) return { ok: false, refusal: failed };
		const displaced = previous !== undefined && !sameSeat(previous.holder, file.holder) ? previous : undefined;
		return { ok: true, lease, ...(displaced === undefined ? {} : { displaced }) };
	});
}

/** Extend this holder's term, which a working session does once half of it is spent. */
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

/** Set this holder's work grant, in one write — the seat's permission to hold a card, or its withdrawal. */
export async function setWorkSeat(file: SeatFile & { holder: SeatHolder; work: boolean }): Promise<SeatWrite> {
	return underLock(file, async (current) => {
		if (current.kind === "unreadable") return { ok: false, refusal: { kind: "unreadable", why: current.why } };
		if (current.kind === "none") return { ok: false, refusal: { kind: "none" } };
		const lease = current.lease;
		const refusal = holdRefusal(lease, file.holder, file.now);
		if (refusal !== undefined) return { ok: false, refusal };
		// A grant is a permission rather than a renewal: a record that already says this is answered as it
		// stands, so asking twice costs no write and moves no term.
		if ((lease.work === true) === file.work) return { ok: true, lease };
		const next = nextLease(file.holder, file.now, lease, file.work);
		const failed = await writeSeat(file, next);
		return failed === undefined ? { ok: true, lease: next } : { ok: false, refusal: failed };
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
		await removeIfProven(join(file.dir, SEAT_FILE), async (moved) => {
			const found = await readFile(moved, "utf-8").catch(() => undefined);
			return found === text;
		});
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
