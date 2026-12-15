/**
 * Standby election: when the seat is vacant and the board owes work, one deterministic candidate takes it.
 *
 * The election is not a tool verb or a `/lead` word: explicit `/lead hand` and `/lead steal` keep
 * precedence, and every write goes through `takeSeat` under the board lock without `steal`, so a live
 * lease that appeared first refuses the election. It writes only the lease and the two notices — no
 * pen authority is granted beyond `team.pen.authority`.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { terminal } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import { type Card, holds } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { lastModeState } from "@gavin-hu/pi-bytefly/lib/host/mode-state.ts";
import type { Membership } from "@gavin-hu/pi-bytefly/lib/record/session/membership.ts";
import { rosterStateOf, type RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { readSeat, type SeatDebtKind, type SeatTakeover, takeSeat } from "@gavin-hu/pi-bytefly/lib/record/team/seat.ts";
import { namedRows, wordFor } from "@gavin-hu/pi-bytefly/lib/record/team/teammate.ts";
import type { BoardSession } from "../card/session.ts";
import { type LeadFacts, leadFacts } from "../lead-context.ts";

/** What the election reads from the session around it. */
export interface StandbyDeps {
	/** The board store, roster, identity and clock the board's own session answers. */
	session: Pick<BoardSession, "store" | "roster" | "now" | "who">;
	/** The turn's context: cwd, branch mode and identity. */
	ctx: ExtensionContext;
	/** Whether this session is on the team: a seat is a role over a member. */
	membership: () => Promise<Membership>;
	/** One bus event to the elected standby or the lapsed old holder. */
	notify: (to: string, text: string) => Promise<string | undefined>;
}

/** The board-wide `team state` debt kinds present, in the one fixed order. */
export function standbyDebtKinds(facts: LeadFacts): SeatDebtKind[] {
	const kinds: SeatDebtKind[] = [];
	if (facts.requested.length > 0) kinds.push("requested");
	if (facts.approve.length > 0) kinds.push("approve");
	if (facts.review.length > 0) kinds.push("review");
	if (facts.land.length > 0) kinds.push("land");
	if (facts.untold.length > 0) kinds.push("untold");
	return kinds;
}

/** When a candidate first registered: the tie-breaker before its id. */
function startOf(row: RosterSession): number {
	return row.startedAt ?? row.lastSeen;
}

/** Codepoint comparison, never the locale's. */
function byCodepoint(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The ordered eligible candidate ids: rows with an id, not `gone`, and holding no open card.
 *
 * Deterministic by construction: earliest `startedAt ?? lastSeen` first, then id by codepoint. The
 * first id is the winner; the whole list is recorded in the takeover so the choice can be audited.
 */
export function electStandby(rows: readonly RosterSession[], cards: readonly Card[], now: number): string[] {
	const open = cards.filter((card) => !terminal(card.lane));
	return rows
		.filter((row) => row.id !== "" && rosterStateOf(row, now) !== "gone")
		.filter((row) => !open.some((card) => holds(card, { id: row.id, label: row.label })))
		.sort((a, b) => startOf(a) - startOf(b) || byCodepoint(a.id, b.id))
		.map((row) => row.id);
}

/** What the elected standby is told when another session ran the election. */
export function standbyElectedNotice(): string {
	return "you were elected the board's standby and now hold its vacant seat — present, dispatch, and `/lead drop` when you are done.";
}

/** What a lapsed old holder is told when a standby takes the vacant seat. */
export function standbyTookNotice(taker: string): string {
	return `${taker} was elected the board's standby and took its vacant seat — \`/lead take\` if you mean to hold it again.`;
}

/**
 * Check the seat for a standby election, and answer whether this session is the elected standby.
 *
 * A live or unreadable seat, no board-wide debt, a plan-mode branch, no team membership or no
 * eligible candidate leaves the record untouched. A successful take records the takeover audit and
 * notifies the elected standby (unless it is the acting session) and any lapsed old holder.
 */
export async function checkStandby(deps: StandbyDeps): Promise<boolean> {
	const { session, ctx } = deps;
	try {
		if (lastModeState(ctx.sessionManager.getBranch()).mode === "plan") return false;
		const membership = await deps.membership().catch(() => undefined);
		if (membership?.kind !== "member") return false;
		const store = await session.store(ctx.cwd);
		const seat = await readSeat(store.dir);
		if (seat.kind === "unreadable") return false;
		const now = session.now();
		if (seat.kind === "lease" && now < seat.lease.leaseUntil) return false;
		const read = await leadFacts(session, ctx);
		if ("error" in read) return false;
		const debt = standbyDebtKinds(read.facts);
		if (debt.length === 0) return false;
		const scanned = await store.scan();
		const roster = (await session.roster(ctx.cwd)) ?? [];
		const candidates = electStandby(roster, scanned.cards, now);
		const winner = candidates[0];
		if (winner === undefined) return false;
		const previous: SeatTakeover["previous"] =
			seat.kind === "lease"
				? { kind: "lapsed", holder: seat.lease.holder, leaseUntil: seat.lease.leaseUntil }
				: { kind: "none" };
		const me = (await session.who(ctx, ctx.cwd)).id;
		const answer = await takeSeat({
			dir: store.dir,
			lockDir: store.lockDir(),
			now,
			holder: { id: winner },
			takeover: { by: "standby", at: now, debt, previous, candidates },
		});
		if (!answer.ok) return false;
		if (winner !== me) await deps.notify(winner, standbyElectedNotice()).catch(() => undefined);
		if (answer.displaced !== undefined) {
			const taker = wordFor(winner, namedRows(roster));
			await deps.notify(answer.displaced.holder.id, standbyTookNotice(taker)).catch(() => undefined);
		}
		return winner === me;
	} catch {
		return false;
	}
}
