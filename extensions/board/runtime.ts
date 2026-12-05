/**
 * The seat: a session holds the board's office, and the office is a lease in the store.
 *
 * `<board>/seat.json` (`lib/shared/workflow/seat-lease.ts`) is the whole record, read live by `who()` and by
 * every door here — there is no session mode behind it and no branch entry beside it (#1133). That
 * is the difference from the mode this replaces: a `/resume` or a `/tree` cannot revive an office
 * nobody holds, because nothing on the branch can say who leads.
 *
 * - `acquire` takes the seat for a session the bus holds, or renews one it already holds, and the
 *   tools narrow with it. `drop` gives the seat back and touches nothing else: membership is
 *   `/team join`'s, and a drop that moved the roster was one door doing two jobs.
 * - `reconcile` is the door every turn, `/tree` and `/resume` come through: it reads the record,
 *   renews once two thirds of the term are spent — the heartbeat that keeps a busy lead seated and
 *   lets a dead one's seat fall free — and stands down for a lease somebody else holds, a record it
 *   cannot read, or a session the bus no longer holds.
 * - The tool set is membership's, not the seat's: `board`, `card`, `git` and `session` are offered
 *   while this session is on the team (`join.ts`'s `createMemberTools`), and nothing but plan mode
 *   ever moves the set. A card's lane is admission, not availability — the gate says why, in words
 *   (`write-gate.ts`).
 *
 * The seat is a licence and nothing more (#1173): it removes no tool and refuses no call. A lead is
 * not narrowed — the set is the session's, and only membership writes it — so a coordinator can run
 * the build it lands. What the seat still buys is `penRefusal`'s pen on a `board.authority: lead`
 * board (sign, stop, decide, and a close by declaration), the lease that says who leads, and the chip.
 *
 * Work and the seat stay exclusive on purpose, and the reason is four eyes rather than a missing
 * tool: `lead.ts`'s `seatTakes` refuses a session working a card, so the session that approves a
 * contract is not the one that builds it. A lead that wants a card gives the seat back.
 *
 * This is a guard rail, not a sandbox: the seat stops accidents and keeps the session's attention
 * on the round, and the card's own gates — a claim refuses a held path, `done` needs a merge — carry
 * the enforcement.
 *
 * The runtime is loaded with `import()` by the extension, so its modules stay outside the entry's
 * static graph; every door that asks the question pays one read of a file that is usually not there.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { messageOf } from "../../lib/kernel/core/errors.ts";
import type { Membership } from "../../lib/shared/session/membership.ts";
import { causeOf } from "./domain/join.ts";
import { type TeammateRow, wordFor } from "../../lib/shared/team/teammate.ts";
import { lastModeState } from "../../lib/kernel/host/mode-state.ts";
import { GLYPHS, STATUS_KEYS } from "../../lib/surface/tui/glyphs.ts";
import {
	dropSeat,
	holderText,
	NO_ID_REFUSAL,
	RENEW_AFTER_MS,
	readSeat,
	refusalLine,
	renewSeat,
	type SeatHolder,
	type SeatLease,
	type SeatNamer,
	sameSeat,
	seatLine,
	takeRefusedLine,
	takeSeat,
	tellDisplaced,
} from "./domain/seat-lease.ts";

/**
 * Why the seat needs a team, and a bus under it, in the words a model acts on (#1133, #1252).
 *
 * The seat is a role over a member, and the membership is its own door: a lead nobody can address
 * cannot be mailed, listed or handed a card, so `/lead` refuses an unjoined session instead of
 * joining it. One sentence, because the door it names is one word.
 *
 * Both are clauses rather than lines: the opening a surface prints (`lead: `, `seat: not taken — `)
 * belongs to that surface, and one owner per cause is what keeps two doors from wording one fact two
 * ways.
 */
export function noTeamRefusal(answer: Membership): string {
	return `\`/team join <label>\` first: the seat is a role over a member, and ${causeOf(answer)}.`;
}

/** The roster that would not read, as the answer a seat's two guards refuse on. */
const UNREADABLE: Membership = { kind: "unknown", why: "unreadable" };

/**
 * The cause above the member: no bus at all, so no team to join — and a solo board that still serves.
 *
 * A door reports this one first, because telling a session to join a team it cannot join is worse than
 * telling it the transport is off (#1252).
 */
export const NO_BUS_REFUSAL = "the session bus is off — there is no team to lead. `/board` still serves a solo board.";

/**
 * What the seat needs from the session around it.
 *
 * The runtime owns the role, not the board: where the lease lies and who this session is are the
 * session's facts, handed in so a suite drives the runtime without a repository.
 */
export interface LeadDeps {
	/** The board a call works on: its directory and its write lock's directory. */
	board(cwd: string): Promise<{ dir: string; lockDir: string }>;
	/**
	 * Who this session is on the seat: its id, and nothing a rename could leave stale.
	 *
	 * `undefined` is a host that reports no id, which is no seat at all: the doors print
	 * `NO_ID_REFUSAL` rather than recording a holder nobody can address.
	 */
	holder(ctx: ExtensionContext): Promise<SeatHolder | undefined>;
	/**
	 * The team's rows, for the word a sentence prints: one read per call that names a holder.
	 *
	 * A door hands rows rather than a resolver, because the read is the session's and the rule is
	 * `team/teammate.ts`'s: a lease records an id, so every surface resolves the word at print.
	 */
	rows(ctx: ExtensionContext): Promise<TeammateRow[]>;
	/**
	 * The one notice a displacement owes: a reason when it did not land, `undefined` when it did.
	 */
	notify(ctx: ExtensionContext, to: string, text: string): Promise<string | undefined>;
	/**
	 * What the roster answers about this session, causes and all.
	 *
	 * The seat is a role over a member (#1133), so this is the one question `acquire` and `reconcile`
	 * ask before seating anybody, and the same answer words the refusal: a boolean here would throw
	 * away the four causes the sentence below names. Membership is also what offers the coordination
	 * tools (`join.ts`) — never the seat, which removes nothing.
	 */
	membership(ctx: ExtensionContext): Promise<Membership>;
	/** The session's clock, so a suite owns the lease's term. */
	now(): number;
}

/** What giving the seat back answered: whether this session had it to give. */
export interface LeaveAnswer {
	/** Whether this session held the seat, so the door knows whether to draw a stand-down. */
	was: boolean;
}

/** What a take answered: which of the three things happened, and the seat's own line for a reader. */
export interface TakeAnswer {
	/** Taken, renewed, or refused with the sentence that says why. */
	kind: "taken" | "renewed" | "refused";
	/** The seat's line: who holds it, its term, and the word that gives it back. */
	text: string;
}

/** What the runtime exposes: the mode's state, its lease verbs, and its one sentence. */
export interface LeadRuntime {
	/** Whether the seat is held right now. */
	isEnabled(): boolean;
	/**
	 * Take the lease for a session the bus holds — or renew the one it has — and narrow the tool set
	 * with it. A lease the session already holds is renewed rather than taken, and another session's
	 * is refused unless the person typed `steal`: no model may displace a live lead (#1133).
	 */
	acquire(ctx: ExtensionContext, options?: { steal?: boolean }): Promise<TakeAnswer>;
	/**
	 * Give the seat back: the record first, then the tools. Nothing about the membership moves — that
	 * is `/team join`'s and `/team leave`'s, and a drop that did it was two jobs in one door.
	 */
	drop(ctx: ExtensionContext): Promise<LeaveAnswer>;
	/**
	 * Adopt what the store says: the door every turn, `/tree` and `/resume` ask, so the chip and the
	 * tool set can never outlive the lease. Nothing is written to the branch.
	 */
	reconcile(ctx: ExtensionContext): Promise<void>;
	/**
	 * The one clause this session does not own, when it does not: who holds the seat, why the record
	 * cannot be read, or why the seat's own team record did not land. `undefined` while it is held
	 * here, because the line says that instead.
	 */
	situation(): string | undefined;
}

/**
 * The seat's runtime: a lease, a chip, and the doors that write them.
 *
 * It refuses nothing and narrows nothing (#1173). Admission is the card's lane (`write-gate.ts`),
 * availability is membership's (`join.ts`), and authority is `penRefusal`'s on a board that grants
 * the lead the pen. What is left here is the one thing none of those own: who holds the office.
 */
export function createLeadRuntime(deps: LeadDeps): LeadRuntime {
	/** Whether this session holds the seat, as the lease last said: the one fact every door reads. */
	let seated = false;
	/** The store's last word on a seat this session does not hold, for the turn line. */
	let aside: string | undefined;

	/**
	 * How a sentence spells a holder's id: the name the roster carries, else the id's tail.
	 *
	 * One read per call, and none for a call that names nobody — a take's success and a refusal that
	 * names another holder each pay it once, and a failure of the read is the id's tail rather than a
	 * turn that dies: a roster is another process's file, and a seat still reads without one.
	 */
	const namerOf = async (ctx: ExtensionContext): Promise<SeatNamer> => {
		const rows = await deps.rows(ctx).catch(() => []);
		return (id) => wordFor(id, rows);
	};

	/**
	 * Draw the chip for the seat as the record last answered.
	 *
	 * Nothing is written to the branch. The office is the lease on disk and `who()` reads it live, so
	 * a door that wants to know whether it may act asks the file — and a `/resume` onto a branch that
	 * once said `lead` cannot revive an office nobody holds (#1133).
	 */
	const setStatus = (ctx: ExtensionContext): void => {
		ctx.ui.setStatus(STATUS_KEYS.leadMode, seated ? `${GLYPHS.lead} lead` : undefined);
	};

	const setSeat = (next: boolean, ctx: ExtensionContext): void => {
		seated = next;
		setStatus(ctx);
	};

	/** The store and the lease as it lies — one read for one door. */
	const seatNow = async (
		ctx: ExtensionContext,
	): Promise<{
		board: { dir: string; lockDir: string };
		holder: SeatHolder | undefined;
		read: Awaited<ReturnType<typeof readSeat>>;
	}> => {
		const holder = await deps.holder(ctx);
		const board = await deps.board(ctx.cwd);
		return { board, holder, read: await readSeat(board.dir) };
	};

	/**
	 * The same read, with a board that cannot be opened answered rather than thrown.
	 *
	 * A store is git, a config file and a directory: each can fail, and a failure here is
	 * "no seat" rather than a turn that dies — the mode is a guard rail, and a guard rail that throws
	 * is worse than one that stands down.
	 */
	const seatOr = async (
		ctx: ExtensionContext,
	): Promise<{ seat: Awaited<ReturnType<typeof seatNow>> } | { error: string }> => {
		try {
			return { seat: await seatNow(ctx) };
		} catch (error) {
			return { error: messageOf(error) };
		}
	};

	/** The clause a displacement owes, sent through this extension's bus seam. */
	const tell = (
		ctx: ExtensionContext,
		displaced: SeatLease | undefined,
		taker: string,
		namer: SeatNamer,
	): Promise<string> => tellDisplaced((to, text) => deps.notify(ctx, to, text), displaced, taker, namer);

	return {
		isEnabled: () => seated,
		situation: () => aside,
		acquire: async (ctx, options = {}) => {
			const found = await seatOr(ctx);
			if ("error" in found) {
				return { kind: "refused", text: `seat: the board could not be read (${found.error}).` };
			}
			const { board, holder, read } = found.seat;
			// A host that reports no id holds no seat: one sentence rather than a lease nobody can address.
			if (holder === undefined) return { kind: "refused", text: `seat: ${NO_ID_REFUSAL}` };
			const now = deps.now();
			// A lease this session still holds is renewed rather than taken: a door a person may send twice
			// must not mean the opposite of itself the second time, and a lead that keeps working past half
			// the term says so by asking again.
			if (read.kind === "lease" && sameSeat(read.lease.holder, holder)) {
				const again = await renewSeat({ ...board, now, holder });
				const namer = await namerOf(ctx);
				return again.ok
					? { kind: "renewed", text: seatLine(again.lease as SeatLease, namer, now) }
					: { kind: "refused", text: `seat: ${refusalLine(again.refusal, namer, now)}.` };
			}
			// The seat is a role over a member, and the membership is its own door (#1133): `/lead` takes no
			// roster in and gives none back, so a session on no team is refused here rather than joined
			// behind its back. The cause is the answer's, so a `gone` record is not told it never joined.
			const roster = await deps.membership(ctx).catch(() => UNREADABLE);
			if (roster.kind !== "member") {
				return { kind: "refused", text: `seat: not taken — ${noTeamRefusal(roster)}` };
			}
			// The record first, the chip after it: a take that is refused must not leave a session drawn
			// as the seat.
			const answer = await takeSeat({ ...board, now, holder, steal: options.steal === true });
			const namer = await namerOf(ctx);
			if (!answer.ok) {
				setSeat(false, ctx);
				return { kind: "refused", text: `seat: ${takeRefusedLine(answer.refusal, namer, now)}` };
			}
			setSeat(true, ctx);
			aside = undefined;
			const told = await tell(ctx, answer.displaced, namer(holder.id), namer);
			// What the call did: the seat it wrote, and who it told.
			return { kind: "taken", text: `${seatLine(answer.lease as SeatLease, namer, now)}${told}` };
		},
		drop: async (ctx) => {
			const was = seated;
			const found = await seatOr(ctx);
			if ("error" in found) {
				setSeat(false, ctx);
				return { was: false };
			}
			const { board, holder, read } = found.seat;
			// A session with no id holds nothing to drop: the record, if any, is somebody else's business.
			const mine = holder !== undefined && read.kind === "lease" && sameSeat(read.lease.holder, holder);
			const answer =
				holder === undefined ? { ok: true as const } : await dropSeat({ ...board, now: deps.now(), holder });
			// A refusal leaves the record where it is, but this session is still not the seat: the
			// mode follows this session, and the record is the next holder's business.
			aside = read.kind === "lease" && !mine ? holderText(read.lease, await namerOf(ctx), deps.now()) : undefined;
			setSeat(false, ctx);
			// The seat goes back and nothing else moves: membership is `/team join`'s and `/team leave`'s,
			// and a drop that changed it was one door doing two jobs (#1133).
			return { was: answer.ok && was };
		},
		reconcile: async (ctx) => {
			const branch = lastModeState(ctx.sessionManager.getBranch());
			// Plan mode's guarantee is the stronger one: a branch that is planning is not a seat, and
			// the lease waits — leaving plan re-arms the same record on the next turn.
			if (branch.mode === "plan") {
				aside = undefined;
				setSeat(false, ctx);
				return;
			}
			const found = await seatOr(ctx);
			if ("error" in found) {
				aside = `the board could not be read (${found.error}), so no session holds the seat`;
				setSeat(false, ctx);
				return;
			}
			const { board, holder, read } = found.seat;
			const now = deps.now();
			const lease = read.kind === "lease" ? read.lease : undefined;
			const mine = lease !== undefined && holder !== undefined && sameSeat(lease.holder, holder);
			// A lease this session still owns is the seat, lapsed or not: nobody took it, and an idle
			// turn is the moment to say so by renewing rather than by standing down. Anyone else's is
			// not this session's seat, and a record nobody wrote is none.
			let next = mine;
			if (lease !== undefined && mine && holder !== undefined && lease.leaseUntil - now < RENEW_AFTER_MS) {
				const again = await renewSeat({ ...board, now, holder });
				// A renewal that failed is the store's answer, not this session's hope: it stands down.
				next = again.ok;
			}
			if (read.kind === "unreadable") next = false;
			aside =
				read.kind === "unreadable"
					? `the seat record cannot be read (${read.why}), so no session holds it`
					: lease !== undefined && !mine
						? holderText(lease, await namerOf(ctx), now)
						: undefined;
			// A lead nobody can address is not a lead (#1067), and the record is now the session's own
			// business: a lease whose holder has left the team stands down here rather than holding an
			// office nobody can mail (#1133).
			const roster = await deps.membership(ctx).catch(() => UNREADABLE);
			if (next && roster.kind !== "member") {
				aside = `this session is on no team, and the seat is a role over one — ${noTeamRefusal(roster)}`;
				next = false;
			}
			setSeat(next, ctx);
		},
	};
}
