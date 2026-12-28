/**
 * The seat's lease doors: reading the record, taking and renewing, dropping, and reconciling it
 * with the session's branch and membership. The runtime owns whether this session is seated and
 * which chip draws it; this module owns the four operations over a seat read.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { lastModeState } from "@gavin-hu/pi-bytefly/lib/host/mode-state.ts";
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
	type SeatRead,
	sameSeat,
	seatLine,
	takeRefusedLine,
	takeSeat,
	tellDisplaced,
} from "./card/seat-text.ts";
import type { LeadChip } from "./lead-chip.ts";
import {
	type LeadDeps,
	type LeaveAnswer,
	type TakeAnswer,
	UNREADABLE,
	noTeamRefusal,
} from "./lead-types.ts";
import { wordFor } from "./roster/name.ts";

/** The board, holder and record one seat read found. */
export interface SeatSnapshot {
	board: { dir: string; lockDir: string };
	holder: SeatHolder | undefined;
	read: SeatRead;
}

/** One read of the seat, with a board that cannot be opened answered rather than thrown. */
export type SeatLookup = { seat: SeatSnapshot } | { error: string };

/** What the lease doors read and write from the runtime's small state. */
export interface LeadSeatDeps {
	deps: LeadDeps;
	chip: LeadChip;
	seated(): boolean;
	setSeated(next: boolean): void;
	setAside(next: string | undefined): void;
}

/** The lease operations the runtime exposes, plus the read its chip asks for. */
export interface LeadSeat {
	seatOr(ctx: ExtensionContext): Promise<SeatLookup>;
	acquire(ctx: ExtensionContext, options?: { steal?: boolean }): Promise<TakeAnswer>;
	drop(ctx: ExtensionContext): Promise<LeaveAnswer>;
	reconcile(ctx: ExtensionContext): Promise<void>;
}

export function createLeadSeat(input: LeadSeatDeps): LeadSeat {
	const { deps, chip, seated, setSeated, setAside } = input;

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

	/** The store and the lease as it lies — one read for one door. */
	const seatNow = async (ctx: ExtensionContext): Promise<SeatSnapshot> => {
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
	const seatOr = async (ctx: ExtensionContext): Promise<SeatLookup> => {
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
		seatOr,
		acquire: async (ctx, options = {}) => {
			const found = await seatOr(ctx);
			if ("error" in found) {
				setSeated(false);
				chip.paint(ctx, false, { kind: "none" }, undefined, deps.now());
				return { kind: "refused", text: `seat: the board could not be read (${found.error}).` };
			}
			const { board, holder, read } = found.seat;
			// A host that reports no id holds no seat: one sentence rather than a lease nobody can address.
			if (holder === undefined) {
				setSeated(false);
				chip.paint(ctx, false, { kind: "none" }, undefined, deps.now());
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
				setSeated(false);
				chip.paint(ctx, false, read, holder, now);
				return { kind: "refused", text: `seat: ${refusalLine(again.refusal, namer, now)}.` };
			}
			// The seat is a role over a member, and the membership is its own door (#1133): `/lead` takes no
			// roster in and gives none back, so a session on no team is refused here rather than joined
			// behind its back. The cause is the answer's, so a `gone` record is not told it never joined.
			const roster = await deps.membership(ctx).catch(() => UNREADABLE);
			if (roster.kind !== "member") {
				setSeated(false);
				chip.paint(ctx, false, read, holder, now);
				return { kind: "refused", text: `seat: not taken — ${noTeamRefusal(roster)}` };
			}
			// The record first, the chip after it: a take that is refused must not leave a session drawn
			// as the seat.
			const answer = await takeSeat({ ...board, now, holder, steal: options.steal === true });
			const namer = await namerOf(ctx);
			if (!answer.ok) {
				setSeated(false);
				// A refused take is no seat whatever the read says: the chip follows the effective state.
				chip.paint(ctx, false, read, holder, now);
				return { kind: "refused", text: `seat: ${takeRefusedLine(answer.refusal, namer, now)}` };
			}
			setSeated(true);
			setAside(undefined);
			// The lease this call wrote, not the one it read: a take's chip carries the new term.
			chip.paint(ctx, true, { kind: "lease", lease: answer.lease as SeatLease }, holder, now);
			const told = await tell(ctx, answer.displaced, namer(holder.id), namer);
			// What the call did: the seat it wrote, and who it told.
			return { kind: "taken", text: `${seatLine(answer.lease as SeatLease, namer, now)}${told}` };
		},

		drop: async (ctx) => {
			const was = seated();
			const found = await seatOr(ctx);
			if ("error" in found) {
				setSeated(false);
				// No record could be read, so there is none to draw: the chip leaves rather than lying.
				chip.paint(ctx, false, { kind: "none" }, undefined, deps.now());
				return { was: false };
			}
			const { board, holder, read } = found.seat;
			// A session with no id holds nothing to drop: the record, if any, is somebody else's business.
			const mine = holder !== undefined && read.kind === "lease" && sameSeat(read.lease.holder, holder);
			const answer =
				holder === undefined ? { ok: true as const } : await dropSeat({ ...board, now: deps.now(), holder });
			// A refusal leaves the record where it is, but this session is still not the seat: the
			// mode follows this session, and the record is the next holder's business.
			setAside(
				read.kind === "lease" && !mine ? holderText(read.lease, await namerOf(ctx), deps.now()) : undefined,
			);
			setSeated(false);
			// A drop that landed leaves no record to draw; one the store refused still leaves this session
			// unseated, so the chip follows the effective state and clears either way.
			chip.paint(ctx, false, answer.ok ? { kind: "none" } : read, holder, deps.now());
			// The seat goes back and nothing else moves: membership is `/team join`'s and `/team leave`'s,
			// and a drop that changed it was one door doing two jobs (#1133).
			return { was: answer.ok && was };
		},

		reconcile: async (ctx) => {
			const branch = lastModeState(ctx.sessionManager.getBranch());
			// Plan mode's guarantee is the stronger one: a branch that is planning is not a seat, and
			// the lease waits — leaving plan re-arms the same record on the next turn.
			if (branch.mode === "plan") {
				setAside(undefined);
				setSeated(false);
				// A branch that is planning is not a seat: the chip leaves with the mode, not with the record.
				chip.paint(ctx, false, { kind: "none" }, undefined, deps.now());
				return;
			}
			const found = await seatOr(ctx);
			if ("error" in found) {
				setAside(`the board could not be read (${found.error}), so no session holds the seat`);
				setSeated(false);
				chip.paint(ctx, false, { kind: "none" }, undefined, deps.now());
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
			setAside(
				read.kind === "unreadable"
					? `the seat record cannot be read (${read.why}), so no session holds it`
					: lease !== undefined && !mine
						? holderText(lease, await namerOf(ctx), now)
						: undefined,
			);
			// A lead nobody can address is not a lead (#1067), and the record is now the session's own
			// business: a lease whose holder has left the team stands down here rather than holding an
			// office nobody can mail (#1133).
			const roster = await deps.membership(ctx).catch(() => UNREADABLE);
			if (next && roster.kind !== "member") {
				setAside(`this session is on no team, and the seat is a role over one — ${noTeamRefusal(roster)}`);
				next = false;
			}
			// The effective state first, then the chip it decides: a stand-down must clear a stale `lead`,
			// and `mine-lapsed` still says a lapse rather than an office while the seat is held. The draw
			// arms the tick.
			setSeated(next);
			chip.paint(ctx, next, read, holder, now);
		},
	};
}
