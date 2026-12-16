/**
 * What the seat's session is told, once a turn, and the four lines it is told in.
 *
 * The block is `[LEAD MODE]`: the standing, `OWED:` the signatures nobody has given, `DECIDE:` the
 * cards parked on the pen, and `MORE:` the pool. It is paid every turn by the one session whose
 * work the withheld tool strands — it signs, reviews and lands — so every clause has a ceiling and
 * `lead-context.test.ts` measures the worst case of each, with `test/prompt-budget.test.ts`
 * holding the whole.
 *
 * The turn-start line is the other message, and it is `board-context.ts`: the two share `fitLine`
 * and nothing else, which is why they are two modules (#1285).
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { attempt } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { SESSION_TTL_MS } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { type Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { cardRef } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { reasonFor } from "./card/reason.ts";
import { buildRound } from "./board/round.ts";
import { readSeat, termText } from "./card/seat-text.ts";
import {
	type EscalationGates,
	type EscalationRecord,
	formatInterventions,
	readEscalations,
} from "@gavin-hu/pi-bytefly/lib/record/board/escalation.ts";
import { type BoardAuthority, effectiveAuthority } from "@gavin-hu/pi-bytefly/lib/record/board/settings.ts";
import type { BoardSession } from "./card/session.ts";
import { namedRows, wordFor } from "@gavin-hu/pi-bytefly/lib/record/team/teammate.ts";
import { fitLine } from "./board-context.ts";
import { dispatchFacts, readDispatchLedger } from "./dispatch/dispatch.ts";
import type { DispatchFact } from "./dispatch/dispatch-rules.ts";

/**
 * The marker the seat's block opens with, and its own ceilings.
 *
 * Four lines and their caps: the standing (~110), `OWED:` (190), `DECIDE:` (150) and `MORE:`
 * (~150), with three newlines. Every list is capped rather than cut, so those are the worst case
 * and the ceiling is their sum — measured by `lead-context.test.ts`'s full-board case, so a clause
 * that grows either fits the budget it was given or moves this number in the same commit.
 *
 * The ceiling is **measured, not added up**: {@link MAX_LEAD_CLAUSE_CHARS} is spent per group, so a
 * line of four groups may spend four times it and the caps above sum to 603 rather than
 * {@link MAX_LEAD_CHARS}. The full-board case is the arithmetic, and it is the number to read before
 * budgeting a new clause against this one.
 *
 * Four is the contract, not a count of what a turn happens to print: a fact the round grows next
 * joins a line or is counted on the fourth, and the shape is what makes an empty turn and a busy
 * one the same block to read.
 */
export const LEAD_CONTEXT_MARKER = "[LEAD MODE]";
export const MAX_LEAD_CHARS = 521;
export const MAX_LEAD_LINES = 4;
/**
 * What `OWED:` may spend. The exit is not shareable: a clause that ate the ceiling would cut the
 * line that says how to leave, so each list is capped at its own budget.
 */
export const MAX_LEAD_CLAUSE_CHARS = 190;
/**
 * How many ids one owed group names before it counts the rest.
 *
 * Two, because the seat's next move on any of them is the same keystroke and the count is the fact
 * the line could not otherwise carry: twelve pending approvals read as twelve, and the ids that fit
 * are the two nearest.
 */
export const MAX_OWED_IDS = 2;
/**
 * What the `DECIDE:` line spends: how many cards it names, and how much of each decision it keeps.
 *
 * A block's sentence is up to `MAX_BLOCKED` characters and says what a person owes the card; the
 * ids and the gist are what the seat acts on, and the card itself is one `card show <id>` away.
 */
export const MAX_BLOCKED_SHOWN = 2;
export const MAX_BLOCKED_WHY_CHARS = 60;
/** What the `DECIDE:` line may spend, its label and closing stop included. */
export const MAX_LEAD_BLOCKED_CHARS = 155;

/** A card parked on a decision: what it is, and the sentence it waits on. */
export interface BlockedFact {
	/** The card, as `#12`. */
	ref: string;
	/** The decision a person owes it, in the card face's own words. */
	why: string;
}

/**
 * The seat as the lease records it.
 *
 * `absent` and `unreadable` are told apart because this line is the one place a seat's authority is
 * stated: "nobody holds it" is an invitation to take it, and a record nobody can read is a thing to
 * report rather than a seat to fill. `mine` is absent when the record names no id to compare — an
 * older build's lease, or a host that reports none — because guessing an owner is how a line starts
 * claiming a seat the gates will not answer for.
 */
export type LeadStanding =
	| { kind: "held"; holder: string; left: number; mine?: boolean; work?: true }
	| { kind: "absent" }
	| { kind: "unreadable" };

/** What the seat is owed, gathered once per turn. */
export interface LeadFacts {
	/** The lease, which is the line's first fact: who holds the seat and how long is left. */
	standing: LeadStanding;
	/**
	 * Who answers the pen, as `pen.who` says it: the line names the hand a parked card waits for,
	 * because an unattended board waits for nobody and a `person` board waits for a keyboard (#1133).
	 */
	authority: BoardAuthority;
	/** Contracts waiting for the seat's approval. */
	approve: readonly string[];
	/** Executions waiting for the seat's spot-check. */
	review: readonly string[];
	/**
	 * Signed executions nobody has landed: the seat's own move, and the one a worker cannot make.
	 *
	 * A spot-check says the work was read; the landing is the push that records it, and `card land`
	 * refuses the session holding the card (#1746, #1747). So this is the one group on the line whose
	 * remedy is the seat's rather than a signature's. It rides `OWED:` because the seat owes it, and
	 * the part it cannot name rides `MORE:`.
	 */
	land: readonly string[];
	/** Cards a session presented, which a person can sign now: the part of the two queues above. */
	requested: readonly string[];
	/**
	 * Signs the bus never took, and a handoff an older build wrote: the owner has not heard, so the
	 * only retry is the signer's own signature again.
	 */
	untold: readonly string[];
	/**
	 * Cards nobody has taken: the pool's work, ready or not — a shelved card is not work to pick up.
	 *
	 * Named `pool` rather than `unclaimed` because a ready card is unclaimed too: the word is the
	 * board's own, and the split below is inside it rather than beside it.
	 */
	pool: readonly string[];
	/**
	 * The part of {@link pool} a session may start tonight: a contract that is whole and approved, a
	 * plan file to execute against, and nothing open the card still waits on.
	 *
	 * The line counts it inside the pool rather than beside it, because both are unclaimed and the seat
	 * is reading how much is out there and how much of it could be taken — not two lists to add up.
	 */
	ready: readonly string[];
	/** Cards parked on a decision, and what each waits on. */
	blocked: readonly BlockedFact[];
	/** Messages in the seat's own inbox that nothing has told it about. */
	mail: number;
	/** The asks past the bound that nothing answered, worded where the roster reads its clock. `gone`
	 * is the part whose asker left: nobody can read an answer, so the line names it rather than owing it. */
	overdue?: { count: number; age: string; gone?: number };
	/** One line per live peer: its label, whether it is quiet, and its unread mail. */
	peers: readonly string[];
	/** Structural human gates, as counts only: the pen's own plan, review and land queues. */
	gates: EscalationGates;
	/** Agent escalations that asked the person, from the team ledger. */
	escalations: readonly EscalationRecord[];
	/** Where each active debt was dispatched, from the dispatch ledger. */
	dispatch?: readonly DispatchFact[];
}

/**
 * What a read of the seat's facts answers: the facts, or the step that raised and what it raised.
 *
 * `attempt`'s shape, one level up (`lib/errors.ts`): the failing half is a sentence a refusal can print,
 * so a caller branches instead of catching again. Which step it was is part of the answer, because the
 * data is exactly what the sentence this replaced blamed for a failure in one process's own read (#1079).
 */
export type LeadRead = { facts: LeadFacts } | { error: string };

/**
 * The round as the seat needs it: what it owes a signature, what a person owes a decision,
 * what nobody has taken, and who is listening — read from the same cards and roster the page
 * draws, so the line and the page cannot disagree. A board or a bus that cannot be read is no
 * line at all rather than a failed turn, and the answer names the read that raised.
 */
export async function leadFacts(
	session: Pick<BoardSession, "store" | "roster" | "who" | "now">,
	ctx: ExtensionContext,
): Promise<LeadRead> {
	// Four reads, each answering for itself. One `catch` around all of them had a single sentence for
	// any of them, and it was about the board — the half the other three are proof is answering.
	const opened = await attempt(session.store(ctx.cwd));
	if ("error" in opened) return { error: `opening the store at ${ctx.cwd}: ${opened.error}` };
	const store = opened.value;
	const scanned = await attempt(store.scan());
	if ("error" in scanned) return { error: `reading the cards in ${store.dir}: ${scanned.error}` };
	const rosterRead = await attempt(session.roster(ctx.cwd));
	if ("error" in rosterRead) return { error: `reading the bus roster: ${rosterRead.error}` };
	const seatRead = await attempt(readSeat(store.dir));
	if ("error" in seatRead) return { error: `reading the seat's lease in ${store.dir}: ${seatRead.error}` };
	const { cards } = scanned.value;
	const escalations = await readEscalations(store.dir);
	const dispatchFile = await readDispatchLedger(store.dir);
	const round = buildRound(cards, session.now());
	const authority = store.config().authority;
	const personGates = (group: readonly Card[]): number =>
		group.filter((card) => effectiveAuthority(authority, card.contract) === "person").length;
	const roster = rosterRead.value ?? [];
	const now = session.now();
	// The served row's id, not the transcript id Pi reports: a `/new` keeps the row the lease names
	// (#915), so the raw id would miss the seat's own row, its mail and its place in the peer list.
	const selfRead = await attempt(session.who(ctx, ctx.cwd));
	if ("error" in selfRead) return { error: `reading this session's identity: ${selfRead.error}` };
	const self = selfRead.value.id;
	const seat = seatRead.value;
	const seatRow = roster.find((peer) => peer.id === self);
	const named = namedRows(roster);
	const dispatch = dispatchFacts(Object.values(dispatchFile.entries), (id) => wordFor(id, named));
	return {
		facts: {
			authority,
			standing:
				seat.kind === "none"
					? { kind: "absent" }
					: seat.kind === "unreadable"
						? { kind: "unreadable" }
						: {
								kind: "held",
								// The lease records the id; the word is the name the same roster read carries for it, so a rename
								// moves the standing with no write and a holder that stopped reads as its id's tail.
								holder: wordFor(seat.lease.holder.id, named),
								left: seat.lease.leaseUntil - now,
								...(self === undefined ? {} : { mine: seat.lease.holder.id === self }),
							},
			approve: round.unapproved.map((card) => cardRef(card.id)),
			review: round.unreviewed.map((card) => cardRef(card.id)),
			land: round.landable.map((card) => cardRef(card.id)),
			untold: round.untold.map((card) => cardRef(card.id)),
			requested: round.requested.map((card) => cardRef(card.id)),
			pool: [...round.ready, ...round.unassigned].map((card) => cardRef(card.id)),
			ready: round.ready.map((card) => cardRef(card.id)),
			blocked: round.blocked.map((card) => ({ ref: cardRef(card.id), why: blockedWhy(card) })),
			// The roster is the one reader of "written and not told", and the seat's own row is the
			// only place its inbox is counted: a seat that was never told reads zero, like a session
			// the bus holds no record of, which is the same silence either way.
			mail: seatRow?.mail ?? 0,
			...(seatRow?.overdue === undefined ? {} : { overdue: seatRow.overdue }),
			peers: roster
				.filter((peer) => peer.id !== self)
				.map((peer) => {
					const quiet = now - peer.lastSeen > SESSION_TTL_MS ? " (quiet)" : "";
					const mail = peer.mail > 0 ? ` ${peer.mail} unread` : "";
					return `${peer.label}${quiet}${mail}`;
				}),
			gates: {
				plan: personGates(round.unapproved),
				review: personGates(round.unreviewed),
				land: personGates(round.landable),
			},
			escalations,
			dispatch,
		},
	};
}

/**
 * What a blocked card waits on: `reasonFor`'s sentence, which is the card face's own.
 *
 * The recorded block names the errand and the decision; a card hand-edited into the lane, or one
 * parked by a build that recorded neither, is `blocked` and nothing more. The word is the type's
 * floor rather than a case this build makes.
 */
function blockedWhy(card: Card): string {
	return reasonFor(card, () => "now")?.text ?? "blocked";
}

/**
 * The seat's block: four lines, always, in one order.
 *
 * The standing, what only the seat can finish, what is parked on a person, and the counts of what
 * the first three could not show plus the two doors. The order is the mode's charter: who you are,
 * what you owe, what somebody else owes, and where the rest is. A fixed shape is what makes a busy
 * turn and an empty one the same line to read.
 *
 * Every list is capped rather than cut, so the worst case is bounded by the caps and the ceiling is
 * their sum: a group past its cap prints its count, which is the fact the line could not otherwise
 * carry. The exit rides the last line, because the refusal the model meets names it and this is the
 * line it reads before it acts.
 */
export function buildLeadContext(facts: LeadFacts): string {
	return [
		standingLine(facts.standing, facts.authority),
		owedLine(facts),
		decideLine(facts.blocked, facts.authority),
		moreLine(facts),
	].join("\n");
}

/**
 * The first line: who holds the seat, how long is left, what the mode may do, and its charter.
 *
 * The grants are the mode's own constant rather than a fact read from the board: they are what the
 * seat is, and a line that took them from a record could advertise a surface the policy does not
 * hold. Nothing about the tool set rides here any more (#1173): the seat narrows nothing, so the
 * line says who holds the office and what the pen may do, and the gate says the rest. The charter
 * rides here because it is stated nowhere else.
 */
function standingLine(standing: LeadStanding, authority: BoardAuthority): string {
	// No seat is the one standing a reader must act on, and the pen's authority decides what the vacancy
	// costs: on a person board the keyboard still signs and lands, while on a lead board a vacant seat
	// stops sign, land and stop until somebody takes it (#1133).
	if (standing.kind !== "held") {
		const why = standing.kind === "absent" ? "nobody holds it" : "the record cannot be read, so nobody holds it";
		const vacancy =
			authority === "person"
				? "pen: a person (`/board sign <id>`, `/board land <id>`); `/lead take` holds the seat."
				: "pen: the seat's, vacant — nobody can sign, land or stop; `/lead take` takes it.";
		return `${LEAD_CONTEXT_MARKER} lead: none — ${why}. ${vacancy}`;
	}
	const seat =
		standing.mine === false
			? `lead: ${standing.holder} holds it, ${term(standing.left)}`
			: `lead: ${standing.holder} · ${term(standing.left)}`;
	// The pen's hand is the setting's own word, and it is the one fact a reader acts on: the seat's grant
	// list is what `/lead drop` and a refusal already say, so it pays for the clause (#1133).
	const pen = authority === "lead" ? "pen: the lead" : "pen: a person";
	return `${LEAD_CONTEXT_MARKER} ${seat} · ${pen} · present, dispatch, ticket; code is a card.`;
}

/** A lease term as a reader says it: the time left, or how long ago it lapsed. */
function term(left: number): string {
	return left > 0 ? `${termText(left)} left` : `lapsed ${termText(-left)} ago`;
}

/**
 * The same four sections, unfitted: the door line 4 names.
 *
 * Every id, every parked card with its whole decision, every peer with its mail, and the pool — the
 * line's caps are what this undoes. It is printed only when asked for, so a turn pays the short line
 * and a reader who needs the rest pays for the detail: that is the invariant the two together keep,
 * that nothing on the line is unobtainable, so a clipped line is an inconvenience and not a gap.
 */
export function leadState(facts: LeadFacts): string {
	const owed: string[] = [];
	if (facts.mail > 0) owed.push(`${facts.mail} unread`);
	if (facts.requested.length > 0) owed.push(`${facts.requested.length} presented: ${facts.requested.join(", ")}`);
	for (const [name, ids] of [
		["approve", facts.approve],
		["review", facts.review],
		// The debt a signature creates: the seat signed the work, so the push is the seat's move — and
		// the one a worker is refused at (#1746, #1747).
		["land", facts.land],
		["untold", facts.untold],
	] as const) {
		if (ids.length > 0) owed.push(`${name} ${ids.join(", ")}`);
	}
	const sections = [
		standingLine(facts.standing, facts.authority),
		`OWED: ${owed.length === 0 ? "nothing to sign" : owed.join(" · ")}.`,
		decideHeading(facts.blocked, facts.authority),
		[
			`MORE: peers ${facts.peers.length === 0 ? "none" : facts.peers.join(" · ")}`,
			`pool ${facts.pool.length === 0 ? "none" : facts.pool.join(", ")}`,
			// The line counts the ready half inside the pool; the door names it, because an id the count
			// left implicit is the one thing this section exists to hand over whole.
			`ready ${facts.ready.length === 0 ? "none" : facts.ready.join(", ")}`,
			"`/lead drop` gives it back.",
		].join(" · "),
	];
	return [...sections, formatInterventions(facts.gates, facts.escalations), dispatchSection(facts.dispatch ?? [])].join(
		"\n",
	);
}

/** The dispatch ledger as the unfitted state prints it: one line per active debt. */
function dispatchSection(facts: readonly DispatchFact[]): string {
	if (facts.length === 0) return "DISPATCH: nothing waiting.";
	const lines = facts.map((fact) => {
		const where = fact.channel === "person" ? "person" : (fact.target ?? fact.channel);
		const via = fact.channel === "person" || fact.channel === "wake" ? "" : ` (${fact.channel})`;
		return `  ${fact.ref} ${fact.kind} \u2192 ${where}${via}`;
	});
	return ["DISPATCH:", ...lines].join("\n");
}

/**
 * The second line: what only the seat can finish, cheapest to unblock first.
 *
 * A presented card is one keystroke, an approval is a contract to read, a spot-check is a command to
 * run, a landing is the push a signature opened, and an untold notice is a sign to take again — so
 * that is the order. The mail count leads because it is news, until there is a debt, which is the one
 * thing here the seat can end. A group past its cap counts the rest: `+2` is a reader's reason to run
 * `team state`, and nothing is.
 *
 * The shape on a crowded board is a decision rather than an accident: **counts first, ids where the
 * seat acts now**. A signature group names the two nearest cards because the next move is one of them;
 * a landing debt names its card only when there is one, because a queue of signed cards is a number
 * the seat works through and its ids compete with the signatures that unblock it (#1749). Every id
 * either group hides is in `team state`, the door the fourth line names.
 */
function owedLine(facts: LeadFacts): string {
	const owed: string[] = [];
	const overdue = facts.overdue;
	if (overdue !== undefined) {
		// Two facts, one clause: what a live peer could still answer, and what nobody can. The second
		// is named beside the first rather than dropped, because a row that vanished without a word is
		// a pen wondering which of its asks it imagined (#1395).
		const owedMajor = overdue.count > 0 ? `${overdue.count} overdue (${overdue.age})` : "";
		const gone = (overdue.gone ?? 0) > 0 ? `${overdue.gone} peer gone` : "";
		owed.push([owedMajor, gone].filter((clause) => clause !== "").join(", "));
	} else if (facts.mail > 0) owed.push(`${facts.mail} unread`);
	if (facts.requested.length > 0) owed.push(`${facts.requested.length} presented`);
	/** One group's ids, fitted to the clause and counting what it could not name. */
	const named = (ids: readonly string[]): string =>
		countedList(ids, { most: MAX_OWED_IDS, room: MAX_LEAD_CLAUSE_CHARS, tail: (rest) => ` +${rest}` });
	for (const [name, ids] of [
		["approve", facts.approve],
		["review", facts.review],
	] as const) {
		if (ids.length === 0) continue;
		owed.push(`${name} ${named(ids)}`);
	}
	// The debt a signature creates, and the one clause whose shape follows its count: a single card is a
	// move the seat makes with one word, so the line names it — the id is what the seat types — while a
	// queue of them is a number, because the ids the seat needs most are the signatures above.
	if (facts.land.length === 1) owed.push(`land ${facts.land[0]}`);
	else if (facts.land.length > 1) owed.push(`land ${facts.land.length}`);
	if (facts.untold.length > 0) owed.push(`untold ${named(facts.untold)}`);
	return `OWED: ${owed.length === 0 ? "nothing to sign" : owed.join(" · ")}.`;
}

/**
 * The third line: each card parked on a person, with the decision it waits on.
 *
 * The block's `note` is the errand's own statement, and it is where a person is named when one is:
 * a block records what it waits for, not an assignee, so a note that names nobody prints nothing
 * rather than an owner this build guessed.
 */
function decideLine(blocked: readonly BlockedFact[], authority: BoardAuthority): string {
	if (blocked.length === 0) return `DECIDE: nothing is parked on ${handOf(authority)}.`;
	const cards = blocked.map((card) => `${card.ref} — ${fitLine(card.why, MAX_BLOCKED_WHY_CHARS)}`);
	const body = countedList(cards, {
		most: MAX_BLOCKED_SHOWN,
		// The label and the stop are the line's, so the list spends what is left of its budget.
		room: MAX_LEAD_BLOCKED_CHARS - "DECIDE: ".length - 1,
		separator: " · ",
		tail: (rest) => ` +${rest} more`,
	});
	return `DECIDE: ${body}.`;
}

/**
 * Who a parked card waits for, in the words the line and the unfitted state print.
 *
 * A `person` board waits for a keyboard and a `lead` board for its own pen: naming the wrong one is how
 * an unattended lead sits waiting for somebody who is not there, which is the failure the setting exists
 * to end (#1133).
 */
function handOf(authority: BoardAuthority): string {
	return authority === "lead" ? "the pen" : "a person";
}

/**
 * The `DECIDE:` heading, fitted for the line and unfitted for `team state`.
 *
 * Two shapes because the two readers act differently: the turn's line is capped and clips a long
 * decision, while the state read prints the whole one. Both open with the same clause, so a reader who
 * saw the line knows what the state is for.
 */
function decideHeading(blocked: readonly BlockedFact[], authority: BoardAuthority): string {
	if (blocked.length === 0) return `DECIDE: nothing is parked on ${handOf(authority)}.`;
	const cards = blocked.map((card) => `  ${card.ref} \u2014 ${card.why}`);
	return ["DECIDE:", ...cards].join("\n");
}

/**
 * The fourth line: a count for everything the three above left out, and the two doors.
 *
 * Counts and no ids, because an id that did not fit the line above does not fit here either; the
 * door is named because this line is the one a reader follows when the line was not enough. The
 * pool rides here rather than in OWED: nobody has taken those cards, and taking one is not only the
 * seat's move.
 */
function moreLine(facts: LeadFacts): string {
	const hidden = (total: number, cap: number): number => Math.max(0, total - Math.min(total, cap));
	const parts: string[] = [];
	const oweApprove = hidden(facts.approve.length, MAX_OWED_IDS);
	if (oweApprove > 0) parts.push(`approve +${oweApprove}`);
	const oweReview = hidden(facts.review.length, MAX_OWED_IDS);
	if (oweReview > 0) parts.push(`review +${oweReview}`);
	// No landing count: the `OWED:` clause already spends it, as the one id a seat lands or as the
	// number of a queue, so nothing about a landing is hidden here (#1749).
	const oweUntold = hidden(facts.untold.length, MAX_OWED_IDS);
	if (oweUntold > 0) parts.push(`untold +${oweUntold}`);
	const parked = hidden(facts.blocked.length, MAX_BLOCKED_SHOWN);
	if (parked > 0) parts.push(`decide +${parked}`);
	const mail = facts.peers.filter((peer) => peer.includes(" unread")).length;
	parts.push(
		facts.peers.length === 0 ? "peers none" : `peers ${facts.peers.length}${mail > 0 ? ` (${mail} mail)` : ""}`,
	);
	parts.push(`pool ${facts.pool.length}${readyClause(facts)}`);
	return `MORE: ${parts.join(" · ")} · \`team state\` · \`/lead drop\` gives it back.`;
}

/**
 * The ready half of the pool, as a clause on the pool's count: ` (3 ready)`, or nothing.
 *
 * A board with nothing signed prints its pool exactly as it did before the count existed, and the part
 * that *may be started* is the only thing the line adds. Parked here rather than inline because the
 * door below prints the same half as its own clause, and one wording is what keeps them agreeing.
 */
function readyClause(facts: LeadFacts): string {
	return facts.ready.length === 0 ? "" : ` (${facts.ready.length} ready)`;
}

/**
 * A list fitted to its room, with the count of what it could not show.
 *
 * The tail is reserved before the ids are fitted, so it is never the part the ceiling takes: a
 * reader told three ids and a count goes looking, one told nothing goes nowhere. A group whose
 * first id does not fit still carries its count, because the count is the fact the line could not
 * otherwise say.
 */
export interface CountedList {
	/** A word before the ids — `pool ` — or nothing. */
	prefix?: string;
	/** The join between ids: `, ` for a run of refs, ` · ` for a list of sentences. */
	separator?: string;
	/** Most ids it may show, whatever the room; absent spends the room alone. */
	most?: number;
	/** The whole, tail included, in characters. */
	room: number;
	/** The tail for `rest` ids left out — ` +2 more` — so each list counts its own kind. */
	tail: (rest: number) => string;
}

/** One list, fitted; see {@link CountedList}. */
export function countedList(ids: readonly string[], options: CountedList): string {
	const prefix = options.prefix ?? "";
	const separator = options.separator ?? ", ";
	const most = Math.min(ids.length, options.most ?? ids.length);
	const text = (shown: number): string => {
		const rest = ids.length - shown;
		return `${prefix}${ids.slice(0, shown).join(separator)}${rest === 0 ? "" : options.tail(rest)}`;
	};
	for (let shown = most; shown >= 0; shown -= 1) {
		if (text(shown).length <= options.room) return text(shown);
	}
	// No id fits: the count alone is what is left, and it is the fact that says the board has more.
	// Trimmed, because the caller puts its own label before whatever this returns.
	return options.tail(ids.length).trimStart();
}
