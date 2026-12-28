/**
 * The seat's contracts and wording: what its callers hand in, what its doors answer, and the
 * refusals two surfaces share. They live apart from the runtime so the chip and the lease doors
 * can name them without reading back through `runtime.ts`.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { RepeatTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import type { SeatHolder } from "../card/seat-text.ts";
import type { TeammateRow } from "../roster/name.ts";
import { causeOf } from "../roster/join.ts";
import type { Membership } from "../session/membership.ts";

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
export const UNREADABLE: Membership = { kind: "unknown", why: "unreadable" };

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
	 * that returned a promise could wedge `/reload` and `/resume`.
	 */
	disarm(): void;
}

/** How often the chip asks the record what it says: the term moves in minutes, so seconds are plenty. */
export const CHIP_TICK_MS = 15_000;
