/**
 * The gate ladder: why a call may move, sign, close or take back a card, and every sentence that says why not.
 *
 * `approve` and `review` are the board's one human judgement, so the signer is refused in two shapes — a
 * session with no pen (`signRefusal`), and a holder that would sign its own card (`holderRefusal`,
 * release it first) — and the words live in `SIGN_WORDS` so a gate and a lane requirement cannot drift
 * into four slightly different sentences. What a sign *is* belongs to `board/sign.ts`; this module is
 * what a signature unlocks, and it is also where `reclaim`'s three answers live: the holder may take its
 * own card back, the seat anybody's, and a peer only from a session the bus says has stopped.
 *
 * The refusals stay here because the ladder writes them: `mayMove`, `reviewGate` and `reclaim` each build the
 * sentence for the state they found, so a module of sentences would import the decisions it answers for.
 * Pure throughout: an id compare and a string, no clock and no file.
 */

import { sameWord } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import type { SessionPresence } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { type Card, holds, normalizeNote } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { cardRef } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import {
	isVerification,
	normalizeInstruction,
	SIGN_WORDS,
	type Verification,
} from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import type { Lane } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import { terminal } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import { contractRoute } from "./artifact.ts";
import { type Prepared, seatCannot } from "./answer.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import {
	effectiveAuthority,
	effectiveWaiver,
	type BoardAuthority,
	type BoardWaiver,
} from "@gavin-hu/pi-bytefly/lib/record/board/settings.ts";
import {
	isPerson,
	penHand,
	penMark,
	promiseEvidence,
	signedAs,
	type SignKind,
	speaks,
} from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import type { HolderFact } from "./answer.ts";
import { withoutRequest, owesAnnouncement, requestRefusal, signNote } from "./signs.ts";

/**
 * Why `actor` may not spend the pen, or `undefined` when it may.
 *
 * The pen is the board's one judgement — a sign, a stop, a decision, and the close by declaration — and two hands hold it:
 * the person at a keyboard, always, and the session that holds the seat when `pen.who` is
 * `lead`, which is the board that runs unattended (#1133). One function rather than four, because a
 * gate that answered differently at `sign` than at `land` would be four rules wearing one name.
 *
 * A peer never spends it, and neither does a lead on a `person` board: the sentence names the
 * setting and the keyboard, because the remedy is one of those two and the reader is a session that
 * cannot type. On a `lead` board the remedy is neither — it is the seat the reader does not hold —
 * so that sentence names the seat and says the setting already allows it (`penHand`, `board/sign.ts`).
 */
export function penRefusal(actor: Actor, authority: BoardAuthority): string | undefined {
	if (isPerson(actor)) return undefined;
	const hand = penHand(actor, authority);
	if (hand === "seat") return undefined;
	if (hand === "unheld") {
		return `the pen is the seat's on this board — \`team.pen.authority\` is already \`lead\` — and this session holds none: take it with \`/lead take\` at a keyboard, or \`/board sign <id>\`.`;
	}
	return leadAuthority(actor)
		? `the pen is the person's: \`team.pen.authority\` is \`person\`, so a lead may not sign, land, stop or decide for itself — that is \`/board sign <id>\` at the keyboard.`
		: `the pen is the person's, or the lead's on a board whose \`team.pen.authority\` is \`lead\`; this session is ${actor.label}.`;
}

/**
 * What a holder is told when it means to sign its own card.
 *
 * The card is the holder's and the pen is somebody else's: releasing is the whole remedy, and the
 * sentence is the card's own — a holder with a pen could still not sign it.
 */
export function holderRefusal(sign: SignKind): string {
	return SIGN_WORDS[sign].holder;
}

/**
 * Whether this actor holds the seat, the one fact the board's own doors read.
 *
 * A lease in the store decides it — `who()` composes the answer into {@link Actor.seat} from a live
 * read (#1133), so nothing here consults a branch entry and a `/resume` cannot revive an office
 * nobody holds. A lead that does not hold the card has exactly three powers: opening `execute` by
 * approving the contract ({@link mayMove}), taking a card back from a live peer ({@link mayTakeBack}),
 * and presenting a card the gate is owed for (`workflow/signs.ts`). A sign is not among them: that is
 * the person's act or a session's under a granted pen, because judgement is what the seat exists to
 * ask somebody else for.
 */
function leadAuthority(actor: Actor): boolean {
	return actor.seat !== undefined;
}

/**
 * Why the seat may not take a card, or `undefined` when there is nothing to stop.
 *
 * Four eyes are the point, and this is the only thing that says so now that the seat narrows
 * nothing (#1173): the session that approves a contract must not be the one that works it. A lead
 * that wants a card gives the seat back and takes one as a peer — the same answer #1133 gave, and the
 * work grant that once opened this (`SeatLease.work`) stays gone.
 */
export function seatTakes(actor: Actor): string | undefined {
	return leadAuthority(actor) ? seatCannot("claiming or taking one") : undefined;
}

/**
 * Why this actor may not move this card, or `undefined` when it may.
 *
 * The holder moves its own card. The lead moves one it does not hold twice: `plan → execute`, the lane its
 * approval opened, and `execute → done` where the bus says the holder left for good — a review is the
 * signature, so the close only records where a signed card went, and a vanished holder would leave it no
 * door. `holder` goes through {@link heldState}, so another session's fact is none and a quiet holder keeps its card.
 * "The lead" is {@link leadAuthority}, so a session holding the seat is one at both the door and the
 * sentence it is refused with — a seat-holder refused for `not approved yet` must hear that reason, not
 * "Only its owner can move it."
 *
 * Two rules are the brake's (#1133): the pen parks any card on a decision, whoever holds it, and a card
 * parked on one is resumed by the pen alone. That is what makes a stop stick — a worker that could lift
 * its own park would be stopped only until its next turn.
 */
export function mayMove(
	card: Card,
	actor: Actor,
	target: Lane,
	holder?: HolderFact,
	ownerLabel?: string,
	authority: BoardAuthority = "person",
): string | undefined {
	// The brake's two halves, ahead of the holder's own claim on the card: a park recorded by somebody
	// other than the holder is lifted by that somebody alone, and the pen may park what it does not hold.
	const pen = penRefusal(actor, effectiveAuthority(authority, card.contract)) === undefined;
	// A person's park first, because it is the one nobody but a person lifts: the sentence below is about
	// a session's brake, and a human is not a session (#1133). A person lifts it through `/board lift`.
	const parked = card.lane === "blocked" && target !== "blocked";
	if (parked && card.waiting?.person === true && !isPerson(actor)) return personBrake(card);
	if (card.lane === "blocked" && card.waiting?.by !== undefined && card.waiting.by !== actor.label && !pen) {
		return `${cardRef(card.id)} was parked by ${card.waiting.by}, and only that session or the person resumes it.`;
	}
	if (holds(card, actor)) return undefined;
	if (pen) {
		if (target === "blocked") return undefined;
		// The inverse of the park, and the only way out of a card the pen stopped.
		if (card.lane === "blocked") return undefined;
		// The sign is the gate, and the holder walks it: the pen opens no lane a card it does not hold
		// is waiting to enter (#1133). Its one close is a card whose holder the bus has lost.
		const state = heldState(card, holder);
		if (target === "done" && card.lane === "execute" && (state === "gone" || state === "absent")) return undefined;
	}
	return leadAuthority(actor)
		? `${heldBy(card, ownerLabel)} The seat opens \`execute\` by approving the contract; moving it stays the holder's.`
		: `${heldBy(card, ownerLabel)} Only its owner can move it.`;
}

/**
 * What a person's hold says to a session that tries to move, release or reclaim it.
 *
 * One sentence for every door, because the brake is one fact and the remedy is one keystroke: only a
 * person lifts it, and `/board lift <id>` is where that person stands.
 */
export function personBrake(card: Card): string {
	return `${cardRef(card.id)} was parked by a person, and only a person lifts that — \`/board lift ${card.id}\` at the keyboard.`;
}

/**
 * Who holds the card, as every refusal that is about a holder opens.
 *
 * `ownerLabel` is the name the bus shows for the owner's session id, when the caller could read it:
 * a record's label is the name a claim captured, and a session that was renamed since leaves the
 * record holding a name nobody answers to — the refusal it printed read like a lost holder while the
 * holder was alive. The record's label stays as the fallback for an id the bus has dropped, and when
 * even that is empty the id is printed rather than a phrase: "another session" is the answer for a
 * card nobody holds, and using it where the holder is known hides a fact a reader needs.
 */
export function heldBy(card: Card, ownerLabel?: string): string {
	const owner = card.owner;
	const named = ownerLabel ?? (owner === undefined ? undefined : owner.label !== "" ? owner.label : owner.id);
	return `${cardRef(card.id)} is held by ${named ?? "another session"}.`;
}

/** What a lane that needs a sign nobody gave says: the keyboard and the pen it lends. */
export function missingSign(card: Card, sign: SignKind): string {
	return SIGN_WORDS[sign].missing(card.id);
}

/**
 * What a `done` move is refused with when the contract named a command and the sign has no run.
 *
 * A card that names one is not spot-checked by a sentence any more, and the refusal is the place
 * that says so: it names the command, and both doors that would record it, because "review it
 * again" alone leaves a reader guessing which of the two they have.
 */
export function unverifiedSpotCheck(card: Card, cmd: string): string {
	return `${cardRef(card.id)}'s contract names \`${cmd}\`, and its spot-check carries no result: \`review\` or \`/board sign ${card.id}\` records one.`;
}

/**
 * What a `done` move is refused with when the contract names no command at all.
 *
 * Only a card written before the fourth line was required — or one hand-edited — has none, so the
 * refusal names the line, the route its lane takes to record it (`contractRoute`, because `contract`
 * is refused outside `plan`), and the approval that costs: this is the sentence that says so first.
 */
export function noVerifyCommand(card: Card): string {
	return `${cardRef(card.id)}'s contract names no \`verify\` command, so there is no run for its spot-check: its holder's route — ${contractRoute(card)} The approval that drops is signed again with \`approve\` or \`/board sign ${card.id}\`.`;
}

/**
 * What a `done` move is refused with when the run is older than the card it vouches for.
 *
 * A write that could change what the sign covered — a lane, a contract, a sign, an owner — moves the card
 * under the evidence, so the run is made again; a note, or an edit naming only `title`, `paths`, `priority`
 * or `dependsOn`, leaves it, and `stateAt` is what the write decided (card #1078).
 *
 * Both remedies are named, because for a card whose work the base already carries the first one has no
 * tree to run: re-entering `execute` drops the stale sign and keeps the contract and its approval, and
 * the close then names the merge by instruction (card #1076). Two lanes and a reason rather than a
 * re-signature of the agreement — and no second rule, because which stale sign a reopened card may keep
 * is a lane question this sentence is not the place to answer.
 */
export function staleSpotCheck(card: Card, cmd: string): string {
	return `${cardRef(card.id)} changed since its spot-check, so the run no longer speaks for it — run \`${cmd}\` and review again with \`review\` or \`/board sign ${card.id}\`. Where its work is already in the base there is no tree left to run: \`contract ${card.id}\` re-plans it and drops the old approval, and a new approval opens \`execute\` again.`;
}

/**
 * Why the card may not be closed for want of a spot-check, or `undefined` when its sign speaks for
 * it: the whole rule the `done` gate asks, in the module that owns signs.
 *
 * The order is the one a reader acts on — no sign for this execution says "record one", a contract
 * naming no command is the line to record, a sign with no run is the run — and only then is an
 * outgrown sign the same run made again, because "the run no longer speaks for this card" is not
 * "the card was never checked". `laneReview` answers the first question and `currentReview` the
 * last, so the gate and the reason line cannot tell a card two different stories about one sign.
 */
export function spotCheckRefusal(card: Card): string | undefined {
	const made = card.review;
	if (made === undefined) return missingSign(card, "review");
	// A close by instruction is nobody's spot-check and carries no run, so the run rule below cannot
	// speak for it: the merge proof is what vouches for a tree nobody looked at. One branch here, so
	// `card close` and `card land` — which asks `speaks` — cannot read one waiver two ways.
	if (made.byInstruction !== undefined) return speaks(card, "review") === undefined ? staleWaiver(card) : undefined;
	// The contract's command is the only run worth evidence, so a card that names none is refused a
	// sign rather than spot-checked by a sentence: only a card written before the line was required,
	// or one hand-edited, has none, and the refusal names the line and the approval recording it costs.
	const cmd = card.contract?.verify;
	if (cmd === undefined) return noVerifyCommand(card);
	if (made.verified === undefined) return unverifiedSpotCheck(card, cmd);
	return speaks(card, "review") === undefined ? staleSpotCheck(card, cmd) : undefined;
}

/**
 * What a `done` move is refused with when the card outgrew the waiver that was closing it.
 *
 * A waiver speaks by the same digest a sign does, so an edit to the promise — or a re-pointed plan —
 * ends it. The remedy is the waiver made again, which is one call and stays the pen's; a spot-check
 * is offered second because the card that changed may now be one somebody can run.
 */
export function staleWaiver(card: Card): string {
	return `${cardRef(card.id)} changed since it was waived, so the waiver no longer speaks for it — waive it again with \`card sign ${card.id}\` and \`waive\`, or record the run a spot-check keeps: \`card present ${card.id}\`, then \`/board sign ${card.id}\`.`;
}

/** Whether the record a card carries is a waiver rather than a signature somebody made. */
function waived(card: Card): boolean {
	return card.review?.byInstruction !== undefined;
}

/** What a `review` is refused with when the command it ran did not pass. */
export function failedSpotCheck(card: Card, cmd: string, exit: number): string {
	return `\`${cmd}\` exited ${exit}, so ${cardRef(card.id)} was not spot-checked.`;
}

/** What a `review` is refused with when the command outlived the bound the board gives it. */
export function killedSpotCheck(card: Card, cmd: string, boundMs: number): string {
	const minutes = Math.max(1, Math.round(boundMs / 60_000));
	return `\`${cmd}\` did not finish within ${minutes} minutes, so ${cardRef(card.id)} was not spot-checked.`;
}

/**
 * What a result says when the card's owner did not hear about a sign.
 *
 * Two doors write a sign — the tool, and the person's `/board sign` — and each sends by the
 * one bus transport its context allows, so a bus that cannot answer costs both a line on the
 * result. The sentence is one body so a reader of either transcript is told the same fact in
 * the same words, and the signature is recorded either way, which is why this is a line on a
 * result and never a refusal.
 */
export function notToldLine(owner: string, reason: string): string {
	return `${owner} was not told (${reason})`;
}

/**
 * The refusals a spot-check answers before it is asked for evidence — the word, the lane, the holder,
 * the signer and the note the sign would carry, all decided without the run — and the office that may
 * answer it. Its own function because two callers ask at different moments: a door asks before it starts
 * the command a contract names, {@link review} again under the write's lock, and one owner is what
 * keeps the cheap answer from drifting from the decision.
 */
export function reviewGate(
	card: Card,
	actor: Actor,
	override?: unknown,
	note?: unknown,
	ownerLabel?: string,
	authority: BoardAuthority = "person",
	waiver: BoardWaiver = "off",
): { instruction?: string; authority: "person" | "lead" | "reviewer" } | { error: string } {
	const instruction = override === undefined ? undefined : normalizeInstruction(override);
	if (instruction !== undefined && "error" in instruction) return { error: instruction.error };
	if (instruction === undefined) {
		// A card whose only record is a waiver is still open to a real look: a look beats an excuse, and
		// the person's review stamps over it. Everything else in `done` is history.
		if (terminal(card.lane) && !waived(card)) return { error: `${cardRef(card.id)} is done; it cannot be reviewed.` };
		if (!terminal(card.lane) && card.lane !== "execute") {
			return { error: `${cardRef(card.id)} is in ${card.lane}; finished work is spot-checked in execute.` };
		}
	} else if (!terminal(card.lane)) {
		if (card.lane !== "execute") {
			return { error: `${cardRef(card.id)} is in ${card.lane}; a waiver closes an execution, and this card has none.` };
		}
		// The grant is the file's and the decision is this call's: a board that has not said `lead` closes
		// its executions with a spot-check, and the refusal names the word rather than the keyboard.
		const effective = effectiveWaiver(waiver, card.contract);
		if (effective !== "lead") {
			const cardOff =
				card.contract?.waiver === "off" && waiver === "lead" ? " and this card's contract says `off`" : "";
			return {
				error: `${cardRef(card.id)} is executing; excusing its spot-check is \`team.pen.waiver\`'s \`lead\`, and this board says \`${waiver}\`${cardOff} — a spot-check is what closes it.`,
			};
		}
		// A waiver excuses judgement, not evidence: an execution nobody presented has no run to waive, and
		// without this the waiver would be the way to close work no command had touched.
		const unasked = requestRefusal(card);
		if (unasked !== undefined) return { error: unasked };
	}
	if (holds(card, actor)) return { error: `${heldBy(card, ownerLabel)} ${holderRefusal("review")}` };
	const wrongSigner = penRefusal(actor, effectiveAuthority(authority, card.contract));
	// The office that answers: the keyboard, the seat spending a lead board's pen, or an independent
	// session with an id answering a plain review. A waiver stays the pen's alone, so an override never
	// reaches the reviewer office; an actor with only a label cannot claim it.
	let office: "person" | "lead" | "reviewer";
	if (isPerson(actor)) office = "person";
	else if (wrongSigner === undefined) office = "lead";
	else if (instruction === undefined && actor.id !== undefined && !holds(card, actor)) office = "reviewer";
	else return { error: wrongSigner ?? `the pen is the person's; this session is ${actor.label}.` };
	// The note rides the sign, and the card keeps it or refuses it without asking anything else — so
	// it is asked here, last: after the refusals that mean the card cannot be signed at all, and
	// before the command a review runs, which a note the card cannot hold would only waste.
	if (note !== undefined) {
		const parsed = normalizeNote(note);
		if ("error" in parsed) return { error: parsed.error };
	}
	return instruction === undefined ? { authority: office } : { instruction: instruction.text, authority: office };
}

/**
 * Record the spot-check of finished work: the pen's or an independent reviewer's, and never the holder's.
 *
 * `waive` is the other way a finished card gets a sign — somebody saying the gate was jumped: the reason
 * is required, the card already `done`, and no review on it, because the one rule it relaxes is the lane and
 * a reason is not a second signature. The sign records how it was made. The run is the one a session
 * presented, held by {@link evidenceFor} rather than trusted — this door starts no process, because the
 * person signing did not make the run and cannot vouch for one it did not see.
 */
export function review(
	card: Card,
	actor: Actor,
	now: number,
	text?: unknown,
	override?: unknown,
	ownerLabel?: string,
	authority: BoardAuthority = "person",
	waiver: BoardWaiver = "off",
): Prepared {
	// `reviewGate` is asked again under the lock: a door cannot record a sign it skipped.
	const gate = reviewGate(card, actor, override, text, ownerLabel, authority, waiver);
	if ("error" in gate) return { error: gate.error };
	const instruction = gate.instruction;
	// A sign answers a presentation, and an override is the one pen that does not need one: it is a
	// close by instruction, refused by the lane and the record rather than by an ask.
	if (instruction === undefined && signedAs(speaks(card, "review"), actor) === false) {
		// The ask is owed while the gate is open: a repeat of the signer's own sign is the retry its
		// message needs, and a card whose sign the person has not made is waiting to be asked.
		const nothing = requestRefusal(card);
		if (nothing !== undefined) return { error: nothing };
	}
	// The record on the card, whether or not it still speaks for it: an override is refused by a sign
	// that exists, while `currentReview` decides whether this call re-makes the stamp.
	const made = card.review;
	const already = speaks(card, "review");
	const signed = signedAs(already, actor);
	// A sign is a fact about a person and a moment, so an override never replaces one: it is how a
	// card with no spot-check gets a record, not how a record gets a different author. A waiver is only
	// an instruction, so it may be made again — even after the promise moved and left it stale.
	if (instruction !== undefined && made !== undefined && made.byInstruction === undefined) {
		return {
			error: `${cardRef(card.id)} is already spot-checked by ${made.by}; an override signs a card that has no sign.`,
		};
	}
	const noted = signNote(card, text, actor, now);
	if ("error" in noted) return { error: noted.error };
	// The same rule as `approve`: a sign owes its message, and a repeat owes it while untold — the
	// only way a failed send is ever re-sent.
	const owes = owesAnnouncement(card, "review", actor);
	// A sign that is already there and still speaks for the card stands: a repeat stamps nothing, and
	// its note lands as a note. A card the sign has outgrown is not `signed` at all — `currentReview`
	// drops it — so that call stamps afresh, which is the remedy the `done` gate's "review again"
	// names. `signStale` reads `stateAt`, which no bookkeeping write moves, so neither a note nor an edit
	// of the card's own shape ever unstamps a sign (card #1078). A waiver is an excuse rather than a
	// look, so a real review replaces it even when the same pen made it.
	const repeat = signed && !(instruction === undefined && waived(card));
	// A repeat writes no stamp, so it reads no run: the presentation it answered was consumed by that
	// sign. Everything else is a stamp, and a stamp needs the run the presentation carried — which the
	// request gate above has already refused to do without.
	const evidence = repeat ? {} : evidenceFor(card, instruction !== undefined, card.contract?.request?.verified);
	if ("error" in evidence) return { error: evidence.error };
	if (repeat && !noted.wrote) {
		return { changed: false, fields: null, ...(owes ? { notice: "review" as const } : {}) };
	}
	// Not older than the card it signs: a stamp the card has passed can never speak for it (`signStale`).
	const signedAt = Math.max(now, card.updatedAt);
	const stamp =
		instruction === undefined
			? { ...penMark(actor, gate.authority), at: signedAt, evidence: promiseEvidence(card) }
			: {
					...penMark(actor, gate.authority),
					at: signedAt,
					byInstruction: instruction,
					evidence: promiseEvidence(card),
				};
	// The run rides the stamp it is evidence for. A re-made sign takes this call's run, because the
	// old one vouched for the card as it was before the write that made the stamp stale.
	const stamped = evidence.verified === undefined ? stamp : { ...stamp, verified: evidence.verified };
	// A repeat that only speaks (an override's note, a sign already there) keeps the stamp it found;
	// a fresh one replaces it, so the card's clock can never be newer than the sign it vouches for.
	const spotCheck = repeat ? {} : { review: stamped };
	// The sign answers the ask, so the presentation goes with it: a request left behind would read as a
	// signature nobody wrote, and a second sign needs a second presentation. A waiver is not a signature,
	// so it leaves the ask standing — the person's real look still has the run it would vouch for, and
	// replacing an excuse costs no second presentation.
	const contract =
		instruction !== undefined || card.contract === undefined ? {} : { contract: withoutRequest(card.contract) };
	const cleared = contract.contract === card.contract ? {} : contract;
	// A fresh stamp drops its `told`, so it owes the message its owner already heard for the sign it
	// replaces: a new sign is a new fact, and the announcement is a write of its own.
	const notice = owes || !repeat;
	// As with `approve`: a second signer's note moves the card, and the owner's message follows the
	// stamp — or the untold sign a repeat still owes them.
	return {
		changed: true,
		fields: { ...spotCheck, ...cleared, ...noted.fields },
		...(notice ? { notice: "review" as const } : {}),
	};
}

/**
 * The run a spot-check carries, or the reason it cannot.
 *
 * The contract's command is the only one worth evidence: a result for any other command would vouch
 * for something the card never promised, and a result for the *old* command is the failure this
 * whole rule exists to prevent — a reviewer's green standing over wording the card has since
 * changed. An override carries none: dressing a close in a run would read as a check.
 */
function evidenceFor(card: Card, instruction: boolean, raw: unknown): { verified?: Verification } | { error: string } {
	// An override is a close by instruction and never a check, so there is no run to read: the op that
	// carries one is gone with #1042, and this is the one line that keeps an instruction out of the
	// evidence the card promises.
	if (instruction) return {};
	if (raw === undefined) {
		// Fail closed where a command is named: the card asked for a run, and a sign without one is
		// the belief this gate replaced.
		const named = card.contract?.verify;
		if (named !== undefined) return { error: unverifiedSpotCheck(card, named) };
		return {};
	}
	if (!isVerification(raw)) return { error: `${cardRef(card.id)}'s run is not a command, an exit, and a moment.` };
	const named = card.contract?.verify;
	if (named === undefined) {
		return { error: `${cardRef(card.id)}'s contract names no command, so there is no run to record.` };
	}
	if (named !== raw.cmd) {
		return { error: `${cardRef(card.id)}'s contract names \`${named}\`, not \`${raw.cmd}\`; review the card again.` };
	}
	if (raw.exit !== 0) return { error: failedSpotCheck(card, raw.cmd, raw.exit) };
	return { verified: raw };
}

/**
 * Take a card back to the pool, for the callers this module already answers for.
 *
 * The holder may always, the person and the seat may take anybody's, and a peer only when the bus says
 * the owner has stopped — `quiet` or `gone`. `absent` is refused like no fact at all: a live session that
 * never joined this bus has no record either, so no record is not an answer.
 */
export function reclaim(card: Card, actor: Actor, holder?: HolderFact, swept = false): Prepared {
	if (terminal(card.lane)) {
		return { error: `${cardRef(card.id)} is done; there is nothing to reclaim.` };
	}
	// A person's hold is not the pool's to clear: release and reclaim both put the card back by emptying
	// `waiting`, which is the brake itself, so the one door is `/board lift`.
	if (card.waiting?.person === true) return { error: personBrake(card) };
	if (card.owner === undefined) return { error: `${cardRef(card.id)} has no owner to reclaim.` };
	const state = heldState(card, holder);
	if (!mayTakeBack(card, actor, state)) return { error: heldStill(card, state) };
	// The holder releasing its own card has nothing to hear; a reclaim that takes it from somebody
	// is the transition that owes them a message.
	return {
		changed: true,
		fields: backToPool(card, actor, swept),
		...(holds(card, actor) ? {} : { notice: "reclaim" as const }),
	};
}

/** Whether this caller may take the card back. */
function mayTakeBack(card: Card, actor: Actor, state: SessionPresence | undefined): boolean {
	if (holds(card, actor) || isPerson(actor) || leadAuthority(actor)) return true;
	return state === "quiet" || state === "gone";
}

/** The bus's answer about the card's holder, when the fact belongs to the owner the card names. */
export function heldState(card: Card, holder: HolderFact | undefined): SessionPresence | undefined {
	const owner = card.owner;
	if (owner === undefined || holder === undefined) return undefined;
	// A handoff the bus could not resolve is nobody's by label, so the fact binds to no caller.
	if (owner.handoff?.unresolved === true) return undefined;
	// The order `holds` compares in: the two ids when both sides have one, else the label.
	const same =
		owner.id !== undefined && holder.owner.id !== undefined
			? owner.id === holder.owner.id
			: sameWord(owner.label, holder.owner.label);
	return same ? holder.state : undefined;
}

/**
 * What a card looks like back in the pool: nobody's, and its spot-check unless its signer took it.
 *
 * `swept` is the turn-start sweep, which is nobody acting: it keeps the sign it finds, because holding
 * the seat is not withdrawing a judgement — only the signer's own reclaim is (#836).
 */
function backToPool(card: Card, actor: Actor, swept = false): Partial<Card> {
	return {
		lane: "backlog",
		owner: undefined,
		offeredAt: undefined,
		offeredTo: undefined,
		// A card taken back to the pool is pool work again, whoever took it back: the park was a fact
		// about the card nobody held, and the next holder decides whether to park it again.
		waiting: undefined,
		// A spot-check is evidence that somebody looked at the work, and taking the card back is not
		// a look: only the signer withdraws their own sign, so a third session keeps what it found.
		review: swept || !signedAs(card.review, actor) ? card.review : undefined,
	};
}

/**
 * Why this caller may not take the card back, in the three shapes the bus leaves.
 *
 * A sentence each, because the caller's next move differs: a running peer is asked to release, a
 * session the bus has never recorded cannot be asked, and a board with no bus at all has nothing
 * to go on.
 *
 * Since #825 the session that holds the seat is never refused here, so this cannot be printed at a
 * lead: the reader it addresses is a peer, for whom "ask the owner to release it, or hold the seat"
 * is exactly true. It names no `/board` hatch on purpose — `/board` can start `attached` and take no
 * seat, so a hatch that names a door the command does not open is worse than none.
 */
function heldStill(card: Card, state: SessionPresence | undefined): string {
	const owner = card.owner?.label ?? "another session";
	const held = `${cardRef(card.id)} is held by ${owner}.`;
	if (state === "live") {
		return `${held} That session is running, so only the seat takes a live peer's card back — ask ${owner} to release it, or hold it with \`/lead take\`.`;
	}
	if (state === "absent") {
		return `${held} The bus has no record of that session, and nothing says it stopped: only the seat takes the card back.`;
	}
	return `${held} Nothing here says whether that session is running, so only the seat takes the card back.`;
}
