/**
 * The seat: a session holds the board's office, and the office is a lease in the store.
 *
 * `<board>/seat.json` (`lib/record/workflow/seat-text.ts`) is the whole record, read live by `who()` and by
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
 * the build it lands. What the seat still buys is `penRefusal`'s pen on a `pen.who: lead`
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
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import type { Membership } from "@gavin-hu/pi-bytefly/lib/record/session/membership.ts";
import { causeOf } from "./roster/join.ts";
import { type TeammateRow, wordFor } from "@gavin-hu/pi-bytefly/lib/record/team/teammate.ts";
import { lastModeState } from "@gavin-hu/pi-bytefly/lib/host/mode-state.ts";
import { defaultInterval, type RepeatTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { GLYPHS, setChip, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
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
	seatPlaceOf,
	type SeatRead,
	takeRefusedLine,
	takeSeat,
	tellDisplaced,
	termText,
} from "./card/seat-text.ts";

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
	/**
	 * How the chip's tick is armed, because a lease lapses with no write and a status is a string.
	 *
	 * The production default is `lib/host/timer.ts`'s ticker: cancelled on demand and unref'd,
	 * so a session that stops drawing leaves nothing pending. A suite hands in its own, because a
	 * lapse is one call there and fifteen seconds here.
	 */
	interval?: RepeatTimer;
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
	/**
	 * Stop drawing the chip: the session's shutdown calls it, and nothing it armed outlives the process.
	 *
	 * Synchronous on purpose — Pi awaits every `session_shutdown` handler with no timeout, so a handler
	 * that returned a promise could wedge `/reload` and `/resume` (`test/lifecycle.test.ts`).
	 */
	disarm(): void;
}

/** How often the chip asks the record what it says: the term moves in minutes, so seconds are plenty. */
export const CHIP_TICK_MS = 15_000;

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
	/** The chip as the footer last took it, so a tick that changed nothing writes nothing. */
	let chip: string | undefined;
	/** The context the tick draws into, and the ticker itself: armed by the first door, stopped at the end. */
	let chipCtx: ExtensionContext | undefined;
	let stopTick: (() => void) | undefined;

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
	 * The chip's word for where the record stands, or nothing when the chip is not this session's.
	 *
	 * The drawing only, and it is `seatPlaceOf`'s answer that decides it: `mine` is the office with a
	 * term left, `mine-lapsed` is an office this session is still the one that renews with a keystroke,
	 * and every other place is no chip at all — a live peer's seat and a record nobody can read are not
	 * this session's to wear. The term is `termText`'s, the same minute the page and `holderText` print.
	 * `effective` is the runtime's own seated state: a stale lease read cannot draw the chip after a
	 * membership stand-down or a refused verb has stood this session down.
	 */
	const chipOf = (
		effective: boolean,
		read: SeatRead,
		holder: SeatHolder | undefined,
		now: number,
	): string | undefined => {
		if (!effective || read.kind !== "lease") return undefined;
		const plan = seatPlaceOf(read, holder, now);
		const term = read.lease.leaseUntil - now;
		if (plan === "mine") return `${GLYPHS.lead} lead · ${termText(term)}`;
		if (plan === "mine-lapsed") return `${GLYPHS.lead} lead · lapsed ${termText(-term)}`;
		return undefined;
	};

	/**
	 * Draw the chip from a read the caller already made, and only when the word changed.
	 *
	 * A footer repaints from the string it was given, never from a file, so the write is the only way
	 * this surface can move; skipping an unchanged write keeps a fifteen-second tick out of the TUI.
	 * `effective` is passed with the read so the draw follows the seat the session really holds.
	 */
	const paint = (
		ctx: ExtensionContext,
		effective: boolean,
		read: SeatRead,
		holder: SeatHolder | undefined,
		now: number,
	): void => {
		// Every draw arms the tick that will draw the next one: a surface that drew once and then stopped
		// asking is exactly the chip this replaces, and the call is a no-op after the first.
		arm(ctx);
		const next = chipOf(effective, read, holder, now);
		if (next === chip) return;
		chip = next;
		setChip(ctx.ui, STATUS_KEYS.leadMode, next);
	};

	/**
	 * The chip from a read of its own: the tick's one question, and the seats that have no read in hand.
	 *
	 * A store that cannot be read draws nothing rather than writing `undefined` over a chip: the draw
	 * fails closed on its own state, and the next tick asks again — the gate is what a refusal is for.
	 */
	const paintNow = async (ctx: ExtensionContext): Promise<void> => {
		const found = await seatOr(ctx);
		if ("error" in found) return;
		paint(ctx, seated, found.seat.read, found.seat.holder, deps.now());
	};

	/**
	 * Draw the chip on a clock, because a lease lapses without a write and a status is a string.
	 *
	 * Armed by the first door — `session_start`'s reconcile — and stopped by `disarm` at shutdown, so
	 * the tick lives exactly as long as the session and nothing is left pending (#1407). The draws
	 * never write the lease: a heartbeat here would let an abandoned pane hold the office for ever and
	 * refuse every `/lead take`, which is the one thing the term exists to prevent.
	 */
	const arm = (ctx: ExtensionContext): void => {
		if (stopTick !== undefined) return;
		chipCtx = ctx;
		stopTick = (deps.interval ?? defaultInterval)(CHIP_TICK_MS, () => {
			const into = chipCtx;
			// The draw's promise leaves the tick unwaited — a timer has nobody to hand it to — and a suite's
			// own ticker takes it, so a case awaits one lapse instead of flushing a queue and hoping.
			return into === undefined ? undefined : paintNow(into);
		});
	};

	/** Stop drawing: the shutdown's one write, synchronous because the host awaits it with no timeout. */
	const disarm = (): void => {
		stopTick?.();
		stopTick = undefined;
		chipCtx = undefined;
	};

	/** The seat's boolean, and nothing drawn from it: the chip is the record's word, not this flag's. */
	const setSeat = (next: boolean): void => {
		seated = next;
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
				setSeat(false);
				paint(ctx, false, { kind: "none" }, undefined, deps.now());
				return { kind: "refused", text: `seat: the board could not be read (${found.error}).` };
			}
			const { board, holder, read } = found.seat;
			// A host that reports no id holds no seat: one sentence rather than a lease nobody can address.
			if (holder === undefined) {
				setSeat(false);
				paint(ctx, false, { kind: "none" }, undefined, deps.now());
				return { kind: "refused", text: `seat: ${NO_ID_REFUSAL}` };
			}
			const now = deps.now();
			// A lease this session still holds is renewed rather than taken: a door a person may send twice
			// must not mean the opposite of itself the second time, and a lead that keeps working past half
			// the term says so by asking again.
			if (read.kind === "lease" && sameSeat(read.lease.holder, holder)) {
				const again = await renewSeat({ ...board, now, holder });
				const namer = await namerOf(ctx);
				if (again.ok) return { kind: "renewed", text: seatLine(again.lease as SeatLease, namer, now) };
				// A renewal the store refused is no seat: stand down and clear the chip with it.
				setSeat(false);
				paint(ctx, false, read, holder, now);
				return { kind: "refused", text: `seat: ${refusalLine(again.refusal, namer, now)}.` };
			}
			// The seat is a role over a member, and the membership is its own door (#1133): `/lead` takes no
			// roster in and gives none back, so a session on no team is refused here rather than joined
			// behind its back. The cause is the answer's, so a `gone` record is not told it never joined.
			const roster = await deps.membership(ctx).catch(() => UNREADABLE);
			if (roster.kind !== "member") {
				setSeat(false);
				paint(ctx, false, read, holder, now);
				return { kind: "refused", text: `seat: not taken — ${noTeamRefusal(roster)}` };
			}
			// The record first, the chip after it: a take that is refused must not leave a session drawn
			// as the seat.
			const answer = await takeSeat({ ...board, now, holder, steal: options.steal === true });
			const namer = await namerOf(ctx);
			if (!answer.ok) {
				setSeat(false);
				// A refused take is no seat whatever the read says: the chip follows the effective state.
				paint(ctx, false, read, holder, now);
				return { kind: "refused", text: `seat: ${takeRefusedLine(answer.refusal, namer, now)}` };
			}
			setSeat(true);
			aside = undefined;
			// The lease this call wrote, not the one it read: a take's chip carries the new term.
			paint(ctx, true, { kind: "lease", lease: answer.lease as SeatLease }, holder, now);
			const told = await tell(ctx, answer.displaced, namer(holder.id), namer);
			// What the call did: the seat it wrote, and who it told.
			return { kind: "taken", text: `${seatLine(answer.lease as SeatLease, namer, now)}${told}` };
		},
		drop: async (ctx) => {
			const was = seated;
			const found = await seatOr(ctx);
			if ("error" in found) {
				setSeat(false);
				// No record could be read, so there is none to draw: the chip leaves rather than lying.
				paint(ctx, false, { kind: "none" }, undefined, deps.now());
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
			setSeat(false);
			// A drop that landed leaves no record to draw; one the store refused still leaves this session
			// unseated, so the chip follows the effective state and clears either way.
			paint(ctx, false, answer.ok ? { kind: "none" } : read, holder, deps.now());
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
				setSeat(false);
				// A branch that is planning is not a seat: the chip leaves with the mode, not with the record.
				paint(ctx, false, { kind: "none" }, undefined, deps.now());
				return;
			}
			const found = await seatOr(ctx);
			if ("error" in found) {
				aside = `the board could not be read (${found.error}), so no session holds the seat`;
				setSeat(false);
				paint(ctx, false, { kind: "none" }, undefined, deps.now());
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
			// The effective state first, then the chip it decides: a stand-down must clear a stale `lead`,
			// and `mine-lapsed` still says a lapse rather than an office while the seat is held. The draw
			// arms the tick.
			setSeat(next);
			paint(ctx, next, read, holder, now);
		},
		disarm,
	};
}
