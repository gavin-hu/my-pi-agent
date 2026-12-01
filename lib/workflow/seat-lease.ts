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
 *   half the term is spent (`renewSeat`), and one that stopped stops renewing, so a dead process's
 *   seat falls free at {@link LEASE_MS} without anybody having to prove it dead. No pid is read:
 *   under a TTL a pid is a fact about one machine that nobody acts on.
 * - **One writer.** Every verb runs under the board's own lock (`lock.ts`), writes a temp file and
 *   renames it, then reads the bytes back. A rival that renamed over the name — another pane, or a
 *   sync client delivering the other machine's copy — is refused rather than forced, which is the
 *   rule `store.mutate` already holds for a card.
 * - **A hand is one write.** `handSeat` replaces the holder; there is no instant in which both
 *   names are the seat, so the giver cannot sign after it and the taker can.
 * - **Fail closed.** A record this build cannot read is `unreadable`, which is *no seat* — the
 *   caller stands the mode down — and a take refuses to overwrite it without `steal`, so debris is
 *   a person's decision rather than a silent repair.
 *
 * What this deliberately is not: a permission system. The lease says who acts as the lead; what a
 * lead may call is the runtime's closed tool set, and what a lead may decide is the card's gates.
 * Nothing here reads a card or writes one.
 *
 * Value-only, and no state: one call answers one caller, the clock is handed in, and the paths are
 * the caller's own.
 */

import { randomBytes } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { hasErrorCode, messageOf } from "../errors.ts";
import { FILE_MODE, ensurePrivateDir } from "../json.ts";
import { sameWho } from "../session/who.ts";
import { type BoardLock, lockBoard } from "../board/lock.ts";
import { removeIfProven, renameInto } from "../board/write.ts";
import { notToldLine } from "./lead.ts";

/**
 * The verbs a seat call takes: the lease's three, named by the tool that offers them.
 *
 * Here rather than in the surface, because a verb is what the lease can do — take it, hand it on, give
 * it back — and a second copy in the tool is how a verb the lease cannot answer gets offered.
 */
export const SEAT_VERBS = ["take", "hand", "drop"] as const;

/** One seat verb. */
export type SeatVerb = (typeof SEAT_VERBS)[number];

/** Whether a value is one of the seat's verbs, so an unknown one is a refusal and not a crash. */
export function isSeatVerb(value: unknown): value is SeatVerb {
	return typeof value === "string" && (SEAT_VERBS as readonly string[]).includes(value);
}

/** The record's file, beside the board's `cards/` directory and the page's `page.json`. */
export const SEAT_FILE = "seat.json";

/** The shape this build writes, so a reader can tell its own record from a later build's. */
export const SEAT_VERSION = 1;

/** How long one acquisition lasts without a renewal: the seat's whole liveness rule. */
export const LEASE_MS = 30 * 60_000;

/** When a holder renews: half the term, so a session that is working never lapses. */
export const RENEW_AFTER_MS = LEASE_MS / 2;

/** Who holds the seat: the session's id when it has one, and the name its cards are read against. */
export interface SeatHolder {
	/** The session's id, when the host reports one. */
	id?: string;
	/** The name another session addresses it by, and the name a sign records. */
	label: string;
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
}

/** What a read found: a lease, no record at all, or a file this build cannot use. */
export type SeatRead = { kind: "none" } | { kind: "lease"; lease: SeatLease } | { kind: "unreadable"; why: string };

/** The four answers a caller acts on: none, mine, somebody else's, or one that has run out. */
export type SeatState = "none" | "mine" | "live" | "expired";

/** What a write did, or why it wrote nothing. */
export type SeatWrite =
	| {
			ok: true;
			/** The lease as it now stands on disk; absent when a drop removed nothing. */
			lease?: SeatLease;
			/** The lease this write displaced, when it displaced one — the holder a notice is owed. */
			displaced?: SeatLease;
	  }
	| { ok: false; error: string };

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

/** One record narrowed from untrusted JSON, or nothing when it is not one this build understands. */
export function asSeatLease(value: unknown): SeatLease | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	// The cast is the guarantee the three checks below make: an object whose `v`, holder and three
	// numbers are read and validated one by one, so nothing past this line is a guess.
	const record = value as Record<string, unknown>;
	if (record.v !== SEAT_VERSION) return undefined;
	const holder = record.holder;
	if (typeof holder !== "object" || holder === null) return undefined;
	const named = holder as Record<string, unknown>;
	if (typeof named.label !== "string" || named.label === "") return undefined;
	if (named.id !== undefined && typeof named.id !== "string") return undefined;
	const numbers = [record.acquiredAt, record.renewedAt, record.leaseUntil];
	if (!numbers.every((each) => typeof each === "number" && Number.isFinite(each))) return undefined;
	return {
		v: SEAT_VERSION,
		holder: { ...(named.id === undefined ? {} : { id: named.id as string }), label: named.label },
		acquiredAt: record.acquiredAt as number,
		renewedAt: record.renewedAt as number,
		leaseUntil: record.leaseUntil as number,
	};
}

/** Whether two holders are one: the ids when both sides have one, else the label without case. */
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
 * How the record reads in a sentence: `gavin holds it, 14m left` or `gavin holds it, lapsed 2m ago`.
 *
 * The remaining term is what a reader decides on — a seat with four minutes left is one to renew
 * before a sign, and a lapsed one is a take — so it rides the same clause as the name.
 */
export function holderText(lease: SeatLease, now: number): string {
	const term = lease.leaseUntil - now;
	return term > 0
		? `${lease.holder.label} holds it, ${termText(term)} left`
		: `${lease.holder.label} held it, lapsed ${termText(-term)} ago`;
}

/** A term as a reader says it: `30m`, and nothing finer than a minute. */
export function termText(term: number): string {
	return `${Math.max(1, Math.round(term / 60_000))}m`;
}

/** The line a take answers with: who holds it, the term, and the word that gives it back. */
export function seatLine(lease: SeatLease, now: number): string {
	return `seat: ${lease.holder.label} · lease ${termText(lease.leaseUntil - now)} · writes refused until \`/lead drop\``;
}

/** The line a renewal answers with: the seat is still this session's, and for how long. */
export function renewedLine(lease: SeatLease, now: number): string {
	return `seat renewed · ${lease.holder.label} · ${termText(lease.leaseUntil - now)} left`;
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
 * The send is the caller's: two surfaces answer a take — `/board` and the round's `team seat` —
 * and each has its own bus seam, so they hand one in rather than this module reaching for a
 * transport it would have to keep. `was told` and `notToldLine` are the two facts `land`
 * reports, so a bus that refused reads the same way at every door.
 */
export async function tellDisplaced(
	send: (to: string, text: string) => Promise<string | undefined>,
	displaced: SeatLease | undefined,
	taker: string,
): Promise<string> {
	if (displaced === undefined) return "";
	const reason = await send(displaced.holder.label, displacedNotice(taker)).catch(() => "the bus refused");
	return reason === undefined
		? ` · ${displaced.holder.label} was told`
		: ` · ${notToldLine(displaced.holder.label, reason)}`;
}

/** Why this holder may not take the seat, or undefined when it may. */
export function mayTake(lease: SeatLease | undefined, holder: SeatHolder, now: number): string | undefined {
	if (lease === undefined || seatState(lease, holder, now) !== "live") return undefined;
	return `${holderText(lease, now)} — \`take steal: true\` takes it over, and ${lease.holder.label} is told.`;
}

/**
 * Why this holder may not act on the seat it means to hand, renew or drop, or undefined when it may.
 *
 * One question, because the three verbs differ in what they write and not in who may write it: the
 * sentence names the seat rather than the verb, so a caller cannot be told "hand on" while it was
 * dropping.
 */
export function mayHold(lease: SeatLease | undefined, holder: SeatHolder, now: number): string | undefined {
	if (lease === undefined) return "there is no seat on this board — `take` first.";
	if (sameSeat(lease.holder, holder)) return undefined;
	return `this session does not hold the seat: ${holderText(lease, now)}.`;
}

/** The lease one holder takes at `now`, keeping the acquisition time of the holder it replaces. */
function nextLease(holder: SeatHolder, now: number, previous: SeatLease | undefined): SeatLease {
	const kept = previous !== undefined && sameSeat(previous.holder, holder);
	return {
		v: SEAT_VERSION,
		holder,
		acquiredAt: kept ? previous.acquiredAt : now,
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

/** Take the seat for one holder, or say who holds it. */
export async function takeSeat(file: SeatFile & { holder: SeatHolder; steal?: boolean }): Promise<SeatWrite> {
	return underLock(file, async (current) => {
		const refusal = mayTake(current.kind === "lease" ? current.lease : undefined, file.holder, file.now);
		if (refusal !== undefined && file.steal !== true) return { ok: false, error: refusal };
		if (current.kind === "unreadable" && file.steal !== true) {
			return { ok: false, error: `${unreadable(current.why)} \`take steal: true\` replaces it.` };
		}
		const previous = current.kind === "lease" ? current.lease : undefined;
		const lease = nextLease(file.holder, file.now, previous);
		const failed = await writeSeat(file, lease);
		if (failed !== undefined) return { ok: false, error: failed };
		const displaced = previous !== undefined && !sameSeat(previous.holder, file.holder) ? previous : undefined;
		return { ok: true, lease, ...(displaced === undefined ? {} : { displaced }) };
	});
}

/** Extend this holder's term, which a working session does once half of it is spent. */
export async function renewSeat(file: SeatFile & { holder: SeatHolder }): Promise<SeatWrite> {
	return underLock(file, async (current) => {
		if (current.kind === "unreadable") return { ok: false, error: unreadable(current.why) };
		const refusal = mayHold(current.kind === "lease" ? current.lease : undefined, file.holder, file.now);
		if (refusal !== undefined) return { ok: false, error: refusal };
		// `mayHold` has answered for both the empty record and somebody else's, so this is the mine case.
		const lease = nextLease(file.holder, file.now, current.kind === "lease" ? current.lease : undefined);
		const failed = await writeSeat(file, lease);
		return failed === undefined ? { ok: true, lease } : { ok: false, error: failed };
	});
}

/** Give the seat to another holder, in one write. */
export async function handSeat(file: SeatFile & { holder: SeatHolder; to: SeatHolder }): Promise<SeatWrite> {
	return underLock(file, async (current) => {
		if (current.kind === "unreadable") return { ok: false, error: unreadable(current.why) };
		const refusal = mayHold(current.kind === "lease" ? current.lease : undefined, file.holder, file.now);
		if (refusal !== undefined) return { ok: false, error: refusal };
		const lease = nextLease(file.to, file.now, undefined);
		const failed = await writeSeat(file, lease);
		if (failed !== undefined) return { ok: false, error: failed };
		return { ok: true, lease, ...(current.kind === "lease" ? { displaced: current.lease } : {}) };
	});
}

/** Leave the seat; a record this holder does not own is left for its owner. */
export async function dropSeat(file: SeatFile & { holder: SeatHolder }): Promise<SeatWrite> {
	return underLock(file, async (current) => {
		if (current.kind === "none") return { ok: true };
		if (current.kind === "unreadable") return { ok: false, error: unreadable(current.why) };
		const refusal = mayHold(current.lease, file.holder, file.now);
		if (refusal !== undefined) return { ok: false, error: refusal };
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
 * released in time is no answer rather than a failure — the caller's next call reads again.
 */
async function underLock(file: SeatFile, run: (current: SeatRead) => Promise<SeatWrite>): Promise<SeatWrite> {
	ensurePrivateDir(file.dir);
	let lock: BoardLock | undefined;
	try {
		lock = await lockBoard(file.lockDir);
	} catch (error) {
		return { ok: false, error: `the seat could not be locked (${messageOf(error)}).` };
	}
	if (lock === undefined) return { ok: false, error: "the seat is being written by another session; ask again." };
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
 * answer is a refusal rather than a lease nobody holds.
 */
async function writeSeat(file: SeatFile, lease: SeatLease): Promise<string | undefined> {
	const target = join(file.dir, SEAT_FILE);
	const temp = `${target}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
	const text = `${JSON.stringify(lease, null, "\t")}\n`;
	try {
		await writeFile(temp, text, { mode: FILE_MODE });
		await renameInto(temp, target);
	} catch (error) {
		await rm(temp, { force: true });
		return `the seat could not be written (${messageOf(error)}).`;
	}
	await file.afterWrite?.(target);
	const landed = await readFile(target, "utf-8").catch(() => undefined);
	if (landed === text) return undefined;
	return "another session wrote the seat in the same instant, so this write was refused rather than forced over it — read it again.";
}

/** The sentence an unusable record answers: no seat, and the door that replaces it. */
function unreadable(why: string): string {
	return `the seat record cannot be read (${why}), so no session holds the seat.`;
}
