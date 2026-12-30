/**
 * The seat: a session holds the board's office, and the office is a lease in the store.
 *
 * `<board>/seat.json` (`extensions/team/card/seat-text.ts`) is the whole record, read live by `who()` and by
 * every door here — there is no session mode behind it and no branch entry beside it (#1133). That
 * is the difference from the mode this replaces: a `/resume` or a `/tree` cannot revive an office
 * nobody holds, because nothing on the branch can say who leads.
 *
 * - `acquire` takes the seat for a session the bus holds, or renews one it already holds.
 *   `drop` gives the seat back and touches nothing else: membership is `/team join`'s, and a drop
 *   that moved the roster was one door doing two jobs.
 * - `reconcile` is the door every turn, `/tree` and `/resume` come through: it reads the record,
 *   renews once two thirds of the term are spent — the heartbeat that keeps a busy lead seated and
 *   lets a dead one's seat fall free — and stands down for a lease somebody else holds, a record it
 *   cannot read, or a session the bus no longer holds.
 * - The tool set follows team mode and the repository, not the seat: `card` and `team` are offered
 *   only after `/team join` inside a git repository (`roster/join.ts`'s `createMemberTools`), and
 *   plan mode still gates additions. A card's lane is admission, not availability — the gate says
 *   why, in words (`card/write-gate.ts`).
 *
 * The seat is a licence and nothing more (#1173): it removes no tool and refuses no call. A lead is
 * not narrowed — the set is the session's, and only team mode, the repository and plan mode move it — so a
 * coordinator can run the build it lands. What the seat still buys is `penRefusal`'s pen on a
 * `pen.who: lead` board (sign, stop, decide, and a close by declaration), the lease that says who
 * leads, and the chip.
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
 * The contracts live in `lead/types.ts`, the footer chip in `lead/chip.ts`, and the lease doors in
 * `lead/doors.ts`; this module composes them around the session's seated and aside state.
 */

import type { LeadDeps, LeadRuntime } from "./types.ts";
import { createLeadChip } from "./chip.ts";
import { type LeadSeat, createLeadSeat } from "./doors.ts";

export { CHIP_TICK_MS, NO_BUS_REFUSAL, noTeamRefusal } from "./types.ts";
export type { LeadDeps, LeadRuntime, LeaveAnswer, TakeAnswer } from "./types.ts";

/**
 * The seat's runtime: a lease, a chip, and the doors that write them.
 *
 * It refuses nothing and narrows nothing (#1173). Admission is the card's lane (`card/write-gate.ts`),
 * availability is the repository's (`roster/join.ts`), and authority is `penRefusal`'s on a board that
 * grants the lead the pen. What is left here is the one thing none of those own: who holds the office.
 */
export function createLeadRuntime(deps: LeadDeps): LeadRuntime {
	/** Whether this session holds the seat, as the lease last said: the one fact every door reads. */
	let seated = false;
	/** The store's last word on a seat this session does not hold, for the turn line. */
	let aside: string | undefined;
	let seat: LeadSeat | undefined;
	const chip = createLeadChip({
		now: () => deps.now(),
		...(deps.interval === undefined ? {} : { interval: deps.interval }),
		seated: () => seated,
		read: async (ctx) => {
			const found = await seat?.seatOr(ctx);
			if (found === undefined || "error" in found) return undefined;
			return { read: found.seat.read, holder: found.seat.holder };
		},
	});
	const lead = createLeadSeat({
		deps,
		chip,
		seated: () => seated,
		setSeated: (next) => {
			seated = next;
		},
		setAside: (next) => {
			aside = next;
		},
	});
	seat = lead;
	return {
		isEnabled: () => seated,
		situation: () => aside,
		acquire: (ctx, options) => lead.acquire(ctx, options),
		drop: (ctx) => lead.drop(ctx),
		reconcile: (ctx) => lead.reconcile(ctx),
		disarm: () => chip.disarm(),
	};
}
