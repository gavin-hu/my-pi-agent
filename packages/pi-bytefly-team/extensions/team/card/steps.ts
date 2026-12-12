/**
 * What each operation does: the gates, the lane changes, and the sentence a refusal carries.
 *
 * Split from `rules.ts`, which owns the operation table, the dispatch, and the one write: this module
 * answers "may this happen, and what would it change" and never touches the store. `lead.ts` owns the one
 * operation beside it, because its gate reads a fact from outside the card.
 *
 * Three shapes of answer. `{ error }` is a refusal and leaves the card untouched. `{ changed: false }` is a
 * no-op whose preconditions already hold, so nothing is written and the revision does not move. `{ fields:
 * null, changed: true }` changes the board without the record — `archive`, and the store's write.
 */

import {
	CLOSE_BY_INSTRUCTION,
	type Card,
	type CardOwner,
	cardRef,
	dependsOf,
	holds,
	normalizeNote,
	normalizePathHints,
	normalizePlanPath,
	normalizeTitle,
} from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import {
	type Actor,
	CONTRACT_LINES,
	type ContractField,
	mergedContract,
	missingContractFields,
	normalizeContractField,
} from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { type Lane, normalizeWaiting, terminal } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import {
	breakingOf,
	normalizeBreaking,
	normalizePriority,
	normalizeType,
	priorityOf,
} from "@gavin-hu/pi-bytefly/lib/record/board/mark.ts";
import type { WipLimits } from "@gavin-hu/pi-bytefly/lib/record/board/settings.ts";
import { isPerson, penMark, promiseEvidence, signedAs, speaks } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { listOf } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { ArtifactProof, CardOp, LandingVerdict, Prepared } from "./answer.ts";
import { artifactRefusal, planCollision, proved } from "./artifact.ts";
import { type BoardConfig } from "./config.ts";
import { landSubject } from "./land-subject.ts";
import { heldBy, holderRefusal, mayMove, missingSign, penRefusal, seatTakes, spotCheckRefusal } from "./lead.ts";
import { ownerRefusal, wipRefusal } from "./limits.ts";
import { type BoardIndex, dependedOn, lanesText } from "@gavin-hu/pi-bytefly/lib/record/board/links.ts";
import { normalizeDepends, openDependentsOf, waitingOn } from "@gavin-hu/pi-bytefly/lib/record/board/links.ts";
import { releasedSigns, withoutRequest, appendNote, owesAnnouncement, requestRefusal, signNote } from "./signs.ts";

/**
 * The pool facts an answer clears: an offer, the peer it named, and the shelf.
 *
 * One constant because they are one fact — the card was answered — so a claim, a release and a shelve
 * cannot clear two of the three and leave a card reading as offered months after somebody took it.
 */
const ANSWERED = { offeredAt: undefined, offeredTo: undefined, waiting: undefined } as const;

/** Pull a backlog card into `plan`: the one door into the work. */
export function claim(card: Card, actor: Actor, board: BoardIndex, limits: WipLimits, ownerLabel?: string): Prepared {
	if (terminal(card.lane)) return { error: `${cardRef(card.id)} is done; it cannot be claimed.` };
	if (holds(card, actor)) return { changed: false, fields: null };
	if (card.owner !== undefined) return { error: `${heldBy(card, ownerLabel)} Read at rev ${card.rev}.` };
	// The actor's capability, then the card's: a seat may not take work it cannot do.
	const refused = seatTakes(actor) ?? waitingOn(card, board);
	if (refused !== undefined) return { error: refused };
	const carried = ownerRefusal(actor, [...board.values()], limits);
	if (carried !== undefined) return { error: carried };
	return enter(card, "plan", board, limits, { owner: ownerOf(actor), ...ANSWERED });
}

/** Hand a card back to the pool. The contract and its approval stay: the plan did not change. */
export function release(card: Card, actor: Actor, ownerLabel?: string): Prepared {
	// Finished work is history: a release of it would reopen the order a dependency was recorded against.
	if (terminal(card.lane)) return { error: `${cardRef(card.id)} is done; it cannot be released.` };
	if (card.owner === undefined) return { error: `${cardRef(card.id)} is not claimed.` };
	if (!holds(card, actor)) return { error: `${heldBy(card, ownerLabel)} Release is the owner's decision.` };
	// Nobody's, and neither the spot-check nor the present travels: what a card owes a pen is that
	// module's to say (`releasedSigns`), and the pool is not a place a signature can be written.
	return { changed: true, fields: { lane: "backlog", owner: undefined, ...ANSWERED, ...releasedSigns(card) } };
}

export function move(
	card: Card,
	op: Extract<CardOp, { kind: "move" }>,
	actor: Actor,
	board: BoardIndex,
	config: BoardConfig,
	now: number,
): Prepared {
	const target = op.lane;
	if (terminal(card.lane)) return { error: `${cardRef(card.id)} is done; it cannot be moved.` };
	if (card.owner === undefined) {
		return { error: `${cardRef(card.id)} is unclaimed; claim it before moving it to ${target}.` };
	}
	const denied = mayMove(card, actor, target, op.holder, op.ownerLabel, config.authority);
	if (denied !== undefined) return { error: denied };
	if (target === "backlog") {
		return { error: `${cardRef(card.id)} cannot be moved to backlog; release it instead.` };
	}
	// A park is the one move that records why: it is asked before the no-op, and fixed while parked.
	if (target === "blocked") return park(card, op, actor, now);
	if (op.why !== undefined || op.until !== undefined) {
		return { error: `a park is recorded by a move to blocked, not to ${target}.` };
	}
	if (card.lane === target) return { changed: false, fields: null };
	if (op.instruction !== undefined && "error" in op.instruction) return { error: op.instruction.error };
	// One or the other: a landed card has nothing for a reason to stand in for.
	if (op.instruction !== undefined && op.landed !== undefined && "landing" in op.landed) {
		return { error: `${cardRef(card.id)} names a landing; an instruction has nothing to stand in for.` };
	}
	// Re-planning an executing card is `contract`'s act: the approval must drop with the wording.
	if (target === "plan" && card.lane === "execute") {
		return { error: `${cardRef(card.id)} is executing; \`contract\` re-plans it and drops the approval.` };
	}
	for (const need of needsOf(target)) {
		// An accepted instruction is the door, so the refusal it answered is not asked again.
		if (need === "landing" && op.instruction !== undefined && "text" in op.instruction) continue;
		const refusal = unmet(need, card, board, op.artifact, op.landed);
		if (refusal !== undefined) return { error: refusal };
	}
	const fields: Partial<Card> = {};
	if (op.instruction !== undefined && "text" in op.instruction) {
		Object.assign(fields, appendNote(card, actor.label, now, `closed by instruction: ${op.instruction.text}`));
	}
	// A resume out of a park clears it; the lane is what the remaining facts derive.
	if (card.waiting !== undefined) fields.waiting = undefined;
	// The verdict the door handed in, stamped with the write's moment. Only a merge the chain named
	// is recorded as a commit: a close a reason stood in for states the marker instead of the review's
	// sha, which is a commit that never landed and that no reader should print.
	if (target === "done") {
		fields.landed = { sha: landedSha(op.landed) ?? CLOSE_BY_INSTRUCTION, at: now };
	}
	if (target === "execute" || target === "plan") return enter(card, target, board, config.wip, fields);
	return { changed: true, fields };
}

/** The requirements a forward move asks, in the order a card missing two things hears the first. */
function needsOf(target: Lane): readonly Need[] {
	if (target === "execute") return ["waiting", "contract", "artifact", "approval"];
	if (target === "done") return ["waiting", "artifact", "landing", "review"];
	return [];
}

/** One requirement a check can read: the whole of what a forward move or a close asks. */
type Need = "waiting" | "contract" | "artifact" | "approval" | "review" | "landing";

/** Park an owned card: one sentence saying why, and nothing else — the run is not this verb's. */
function park(card: Card, op: Extract<CardOp, { kind: "move" }>, actor: Actor, now: number): Prepared {
	if (card.lane === "blocked") {
		return {
			error: `${cardRef(card.id)} is parked; its reason is fixed while the card is parked — resume it, then park it again with the new sentence.`,
		};
	}
	const parsed = normalizeWaiting(
		op.why,
		op.until,
		holds(card, actor) ? actor.label : actor.label,
		isPerson(actor),
		now,
		card.waiting,
	);
	if ("error" in parsed) return { error: parsed.error };
	// The spot-check stays. A park says what the card waits on and changes no agreement it signed: the
	// write that makes room for a new run must not be the write that deletes the old one, so the run a
	// moved trunk outgrew is superseded by `resign` and by nothing else (#1258).
	return { changed: true, fields: { waiting: parsed.waiting } };
}

/** The merge a close records: the one the chain named, or the one a card with no sign declared. */
function landedSha(verdict: LandingVerdict | undefined): string | undefined {
	if (verdict === undefined || "none" in verdict) return undefined;
	return "landing" in verdict ? verdict.landing.sha : verdict.landed?.sha;
}

/**
 * Record the reviewed tree before the merge (#1161), or — naming `merge` — close the card the landing
 * made. The first shape is the crash guard, and a repeat writes nothing because a refused merge is
 * retried; the second records `landed` and moves the lane, so `advance` has nothing left to do.
 */
export function recordLanding(card: Card, op: Extract<CardOp, { kind: "landing" }>, now: number): Prepared {
	if (card.lane !== "execute")
		return { error: `${cardRef(card.id)} is in ${card.lane}; a landing runs in \`execute\`.` };
	if (speaks(card, "review") === undefined) return { error: missingSign(card, "review") };
	const sameTree = card.landing?.sha === op.sha && card.landing.branch === op.branch;
	if (op.merge !== undefined) {
		if (!sameTree) return { error: `${cardRef(card.id)} has no record of the tree on \`${op.branch}\`.` };
		if (card.landed?.sha === op.merge) return { changed: false, fields: null };
		return { changed: true, fields: { landed: { sha: op.merge, at: now }, lane: "done", waiting: undefined } };
	}
	if (sameTree) return { changed: false, fields: null };
	return { changed: true, fields: { landing: { sha: op.sha, branch: op.branch, subject: op.subject, at: now } } };
}

/**
 * Enter a pulled lane, if it has room.
 *
 * One place for the two lanes a card is pulled into, so `claim`, `assign` and `move` ask one limit.
 */
function enter(
	card: Card,
	lane: "plan" | "execute",
	board: BoardIndex,
	limits: WipLimits,
	fields: Partial<Card>,
): { error: string } | { fields: Partial<Card>; changed: true } {
	const full = wipRefusal(lane, [...board.values()], limits, card.lane);
	if (full !== undefined) return { error: `${cardRef(card.id)} cannot enter ${lane}: ${full}` };
	return { changed: true, fields: { ...fields, lane } };
}

/** Why a forward move's requirement is not met, or `undefined` when it is. */
export function unmet(
	need: Need,
	card: Card,
	board: BoardIndex,
	artifact: ArtifactProof | undefined,
	landing?: LandingVerdict,
): string | undefined {
	switch (need) {
		case "waiting":
			return waitingOn(card, board);
		case "contract": {
			const missing = missingContractFields(card.contract);
			if (missing.length === 0) return undefined;
			return `${cardRef(card.id)} is in ${card.lane}; its contract needs ${listOf(CONTRACT_LINES, "and")} — missing: ${missing.join(", ")}.`;
		}
		case "approval":
			return speaks(card, "approve") === undefined ? missingSign(card, "approve") : undefined;
		case "review":
			if (card.landing !== undefined && landing !== undefined && "landing" in landing) return undefined;
			if (landing !== undefined && "shape" in landing && landing.shape === "landed") return undefined;
			return spotCheckRefusal(card);
		case "artifact":
			return artifactRefusal(card, artifact);
		case "landing":
			if (landing === undefined) return uncheckedLanding(card);
			return "refusal" in landing ? landing.refusal : undefined;
	}
}

/** The refusal for a close the caller resolved no landing for: a caller bug, so it names no route. */
function uncheckedLanding(card: Card): string {
	return `${cardRef(card.id)}'s landing was not checked; a close is resolved from the reviewed commit.`;
}

/**
 * Add a note to the card's history: the holder's, or anyone's while nobody holds it.
 *
 * A note is content, not a sign, so it follows `edit` and not `approve` — and freeing the gate
 * is also what keeps the rollup's untouched clock honest: `updatedAt` moves on every write,
 * so a note from a session that does not hold the card would hide an untouched card from
 * the lead.
 */
export function note(card: Card, raw: unknown, actor: Actor, now: number, ownerLabel?: string): Prepared {
	if (card.owner !== undefined && !holds(card, actor)) {
		return { error: `${heldBy(card, ownerLabel)} Only its owner can add a note.` };
	}
	const parsed = normalizeNote(raw);
	if ("error" in parsed) return { error: parsed.error };
	return { changed: true, fields: appendNote(card, actor.label, now, parsed.text) };
}

/**
 * Write the contract and the plan file it is executed against: the wording and the plan are what an
 * approval covers, so a changed line or a different file drops the signature. A path another card
 * records is refused, because one plan is one card's.
 */
export function contractOp(
	card: Card,
	op: Extract<CardOp, { kind: "contract" }>,
	actor: Actor,
	board: BoardIndex,
): Prepared {
	if (terminal(card.lane)) return { error: `${cardRef(card.id)} is done; its plan cannot change.` };
	// `execute` re-plans too: changing the promise is what drops the approval, and only this write
	// can do it, so a card goes back to `plan` by being re-planned here.
	if (card.lane !== "plan" && card.lane !== "execute") {
		return { error: `${cardRef(card.id)} is in ${card.lane}; its contract is written in plan or execute.` };
	}
	const fromExecute = card.lane === "execute";
	if (!holds(card, actor)) return { error: `${heldBy(card, op.ownerLabel)} Only its owner records a plan.` };
	if (op.artifact === undefined) {
		return {
			error: `contract needs the plan file ${cardRef(card.id)} is executed against: pass \`path\` as \`plan\` action \`write\` returned it.`,
		};
	}
	const fields: Partial<Card> = {};
	const changed: Partial<Record<ContractField, string>> = {};
	// The command is a contract line like the other three: a changed one drops the sign, because a
	// spot-check that ran the old command is evidence for a promise the card no longer makes. The
	// lines are asked before the plan is proved, so a field refusal costs no stat.
	for (const field of CONTRACT_LINES) {
		const raw = op[field];
		if (raw === undefined) continue;
		const parsed = normalizeContractField(field, raw);
		if ("error" in parsed) return { error: parsed.error };
		if (parsed.text !== card.contract?.[field]) changed[field] = parsed.text;
	}
	// Taken where it is asked, as the gate does: a contract lands inside the locked pass.
	const artifact = proved(op.artifact);
	if ("error" in artifact) return { error: artifact.error };
	const parsedPlan = normalizePlanPath(artifact.record);
	if ("error" in parsedPlan) return { error: parsedPlan.error };
	// One plan is one card's: a file another card records is refused here, before a field is built. Not
	// earlier (the comparison needs the parsed record) and not later; a refusal leaves the card as it was.
	const taken = planCollision(card, parsedPlan.path, board.values());
	if (taken !== undefined) return { error: taken };
	const rePointed = parsedPlan.path !== card.planPath;
	if (rePointed) fields.planPath = parsedPlan.path;
	if (Object.keys(changed).length > 0) fields.contract = mergedContract(card.contract, changed);
	// The sign names a promise *and* the file it will be read against, so pointing the card at
	// a different plan is a change to what was approved even when the four lines are the same:
	// keeping it would let a session swap the artifact after a peer read the old one.
	else if (rePointed && card.contract?.approved !== undefined) fields.contract = mergedContract(card.contract, {});
	// A re-plan always drops the sign, even when the wording is the same: the executing card's
	// approval was for the promise it left, and a re-plan is a new agreement to read again.
	if (fromExecute && fields.contract === undefined) fields.contract = mergedContract(card.contract, {});
	// A re-plan is a new agreement: the spot-check that vouched for the old one stops with the approval.
	if (fields.contract !== undefined) fields.review = undefined;
	if (Object.keys(fields).length === 0) return { changed: false, fields: null };
	// The first gate is the lead's, and this write is the moment it becomes payable. Only a changed
	// write reaches here, so a repeat asks nobody twice.
	const contract = fields.contract ?? card.contract;
	const plan = fields.planPath ?? card.planPath;
	const ready =
		plan !== undefined &&
		contract !== undefined &&
		missingContractFields(contract).length === 0 &&
		speaks({ ...card, contract, ...(plan === undefined ? {} : { planPath: plan }) }, "approve") === undefined;
	return { changed: true, fields, ...(ready ? { notice: "ready" as const } : {}) };
}

/**
 * Approve the contract: the person at the keyboard says the wording a session presented is right.
 * The holder is refused (release first), a session with no pen is told what the gate takes, and a card
 * nobody presented is told which call presents it. `text` is noted with the sign.
 */
export function approve(
	card: Card,
	op: Extract<CardOp, { kind: "approve" }>,
	actor: Actor,
	now: number,
	board: BoardIndex,
	config: BoardConfig,
): Prepared {
	if (terminal(card.lane)) return { error: `${cardRef(card.id)} is done; its contract is closed.` };
	if (holds(card, actor)) return { error: `${heldBy(card, op.ownerLabel)} ${holderRefusal("approve")}` };
	const wrongSigner = penRefusal(actor, config.authority);
	if (wrongSigner !== undefined) return { error: wrongSigner };
	// The ask is owed while the gate is open. A sign that is already there is this signer's own, and a
	// repeat of it is the retry its message needs rather than a second signature: refusing it would
	// leave a sign nobody heard nagging forever. An approved card is already `execute` by derivation,
	// so a repeat is the one call that lane admits.
	const contract = card.contract;
	const signed = signedAs(contract?.approved, actor) && speaks(card, "approve") !== undefined;
	if (card.lane !== "plan" && !(signed && card.lane === "execute")) {
		return { error: `${cardRef(card.id)} is in ${card.lane}; a contract is approved in plan.` };
	}
	const missing = missingContractFields(contract);
	// One refusal for both shapes: a card with no contract names every field, and one with a
	// line still blank names the blank one. A complete contract is never undefined, so the
	// check above is also what narrows it. The wording is asked about before the plan, because
	// a card without one has no plan to have lost — `contract` records the two together.
	if (contract === undefined || missing.length > 0) {
		const gaps = missing.length === 0 ? "" : `: ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} missing`;
		return { error: `${cardRef(card.id)} has no contract to approve yet${gaps}.` };
	}
	// The sign covers the file as well as the promise, so the plan is proved here too: the move
	// asks the same question later with the same sentence, and an approval that covered a plan
	// already gone would be a signature on nothing. Order matches `move`'s requirement list.
	const unproved = unmet("artifact", card, board, op.artifact);
	if (unproved !== undefined) return { error: unproved };
	// The approval is what opens `execute` — the lane derives from the evidence it writes — so the gates
	// that lane owes are asked at the sign rather than at a second move: an unfinished dependency and a
	// full lane both refuse the pen, not a later call the model might forget.
	if (!signed) {
		const waiting = waitingOn(card, board);
		if (waiting !== undefined) return { error: waiting };
		const full = wipRefusal("execute", [...board.values()], config.wip, card.lane);
		if (full !== undefined) return { error: `${cardRef(card.id)} cannot enter execute: ${full}` };
	}
	// The ask is asked after the card's own state and before the note: a card that cannot be signed at
	// all, or whose plan is gone, is the answer worth reading first, and a presentation is what the
	// note is the account *of*.
	const nothing = signed ? undefined : requestRefusal(card);
	if (nothing !== undefined) return { error: nothing };
	const noted = signNote(card, op.text, actor, now);
	if ("error" in noted) return { error: noted.error };
	// A repeat owes the message only while the sign says it never landed.
	const owes = owesAnnouncement(card, "approve", actor);
	if (signed && !noted.wrote) return { changed: false, fields: null, ...(owes ? { notice: "approve" as const } : {}) };
	// The sign answers the ask: the presentation goes in the same write, so a card never reads as
	// signed *and* still waiting for somebody to sign it.
	const approval = signed
		? {}
		: {
				contract: {
					...withoutRequest(contract),
					approved: {
						...penMark(actor),
						at: now,
						evidence: promiseEvidence({
							contract: withoutRequest(contract),
							planPath: card.planPath,
							planDigest: card.planDigest,
						}),
					},
				},
			};
	return { changed: true, fields: { ...approval, ...noted.fields }, ...(owes ? { notice: "approve" as const } : {}) };
}

/**
 * Fix what a card says: its title, its hints, its kind, its priority, and what it waits for.
 *
 * The holder decides for a held card and anyone decides for an unclaimed one — and
 * that includes a `done` card, because a title is what a reader reads, not a step of
 * the work. Every field is optional and an absent one is left alone; a field that already
 * holds the value asked for is not a write, so re-editing the same card is a no-op.
 */
export function edit(card: Card, op: Extract<CardOp, { kind: "edit" }>, actor: Actor, board: BoardIndex): Prepared {
	if (card.owner !== undefined && !holds(card, actor)) {
		return { error: `${heldBy(card, op.ownerLabel)} Only its owner can edit it.` };
	}
	const fields: Partial<Card> = {};
	if (op.title !== undefined) {
		const parsed = normalizeTitle(op.title);
		if ("error" in parsed) return { error: parsed.error };
		if (parsed.title !== card.title) fields.title = parsed.title;
	}
	if (op.paths !== undefined) {
		const parsed = normalizePathHints(op.paths);
		if ("error" in parsed) return { error: parsed.error };
		if (!sameSteps(parsed.paths, card.paths)) fields.paths = parsed.paths;
	}
	if (op.type !== undefined) {
		const parsed = normalizeType(op.type);
		if ("error" in parsed) return { error: parsed.error };
		if (parsed.type !== card.type) fields.type = parsed.type;
	}
	if (op.breaking !== undefined) {
		const parsed = normalizeBreaking(op.breaking);
		if ("error" in parsed) return { error: parsed.error };
		// Clearing the marker removes the key rather than writing `false`, so a card that was
		// never breaking reads back exactly like one that stopped being.
		if (parsed.breaking !== breakingOf(card)) fields.breaking = parsed.breaking ? true : undefined;
	}
	if (op.priority !== undefined) {
		const parsed = normalizePriority(op.priority);
		if ("error" in parsed) return { error: parsed.error };
		if (parsed.priority !== priorityOf(card)) fields.priority = parsed.priority;
	}
	if (op.dependsOn !== undefined) {
		const parsed = normalizeDepends(op.dependsOn, card, board);
		if ("error" in parsed) return { error: parsed.error };
		if (!sameSteps(parsed.dependsOn, dependsOf(card))) fields.dependsOn = parsed.dependsOn;
	}
	if (Object.keys(fields).length === 0) return { changed: false, fields: null };
	// A spot-check signs the words the merge will carry, so an edit that derives a different subject ends the
	// presentation with it: the signed run and an unanswered ask alike, and `present` makes the new one. A done
	// card's landing is behind it, so its record is history and its review stays.
	const subject = landSubject({ ...card, ...fields });
	const contract = card.contract;
	if (!terminal(card.lane) && subject !== landSubject(card)) {
		fields.review = undefined;
		if (contract?.request?.verified !== undefined) fields.contract = withoutRequest(contract);
	}
	return { changed: true, fields };
}

/**
 * Record that the card was offered, and to whom when the caller named a peer.
 *
 * The same preconditions a claim would meet, because the offer asks a peer to claim — and
 * they are this operation's own, not a claim run as a stand-in: a held card, a finished
 * one, one waiting on unfinished work, and a `plan` lane already at its limit are all
 * refused here, before anything is sent. The limit is the one a claim would meet when
 * the peer answers, so an offer can never send a message for work nobody can pick up.
 * Re-offering refreshes the age rather than refusing as a no-op, and naming a peer writes the
 * addressee and no owner: an offer is advice, so anyone may still claim the card.
 */
export function offer(
	card: Card,
	now: number,
	board: BoardIndex,
	limits: WipLimits,
	ownerLabel?: string,
	to?: CardOwner,
): Prepared {
	if (terminal(card.lane)) return { error: `${cardRef(card.id)} is done; it cannot be offered.` };
	if (card.owner !== undefined) return { error: heldBy(card, ownerLabel) };
	// An offer asks a peer to claim, and a parked card is one nobody should be asked to take.
	if (card.waiting !== undefined) {
		return { error: `${cardRef(card.id)} is parked (${card.waiting.why}); \`resume\` it first.` };
	}
	const waiting = waitingOn(card, board);
	if (waiting !== undefined) return { error: waiting };
	const full = wipRefusal("plan", [...board.values()], limits);
	if (full !== undefined) return { error: `${cardRef(card.id)} cannot be offered: ${full}` };
	return { changed: true, fields: { offeredAt: now, offeredTo: to }, notice: "offer" };
}

/**
 * Park a pool card: still nobody's, still on the board, and out of the way. It needs no claim, no
 * owner and no WIP slot, which is what lets the seat say "not now". A repeat fixes the reason and
 * keeps `at`: the card has been aside since it went aside.
 */
export function shelve(card: Card, op: Extract<CardOp, { kind: "shelve" }>, actor: Actor, now: number): Prepared {
	if (terminal(card.lane)) return { error: `${cardRef(card.id)} is done; it cannot be parked.` };
	if (card.lane !== "backlog") {
		return {
			error: `${cardRef(card.id)} is in ${card.lane}; only a pool card is parked this way — \`card release ${card.id}\` puts it back.`,
		};
	}
	const parsed = normalizeWaiting(op.note, op.until, actor.label, isPerson(actor), now, card.waiting);
	if ("error" in parsed) return { error: parsed.error };
	// The same sentence is the same park: nothing is written and the revision does not move.
	if (
		card.waiting !== undefined &&
		card.waiting.why === parsed.waiting.why &&
		card.waiting.until === parsed.waiting.until
	) {
		return { changed: false, fields: null };
	}
	// An offer is answered by the park, so the two facts never sit on one card.
	return { changed: true, fields: { ...ANSWERED, waiting: parsed.waiting } };
}

/**
 * Put a parked pool card back: the lane never changed, so nothing but the field moves.
 *
 * Resuming what was never parked is a no-op rather than an error, the way claiming a card you
 * already hold is.
 */
export function unshelve(card: Card): Prepared {
	if (card.owner !== undefined || card.waiting === undefined) return { changed: false, fields: null };
	return { changed: true, fields: { waiting: undefined } };
}

/**
 * What a card set aside answers to a write lives in `rules.ts`, whose `prepare` asks it before any
 * step runs: the closed archive is the pile the card is in, not a lane it can move out of.
 */

/**
 * Set a finished card aside, out of the board and into the archive beside it.
 *
 * Only a finished card leaves this way. No field moves and no transition is appended — the
 * record is unchanged, and what changed is which pile its file lies in, which is the
 * store's write. `changed` is still true, because the board lost a card.
 *
 * A card an open card still waits on stays, and the board is a parameter for that one
 * question: `archive` is one state with two doors — this one and the sweep — and the sweep
 * answers it from `round.archivable`. A named card was held to the lane rule alone, so the
 * same call the sweep refuses went through and left a `dependsOn` naming a card no read of
 * the board opens. Nothing is lost by refusing it: the link is a decision the holder can
 * undo in one `edit`.
 */
export function archive(card: Card, board: BoardIndex): Prepared {
	if (!terminal(card.lane)) {
		return { error: `${cardRef(card.id)} is in ${card.lane}; only a finished card can be archived.` };
	}
	const waiting = openDependentsOf(card.id, board);
	if (waiting.length > 0) {
		const waits = waiting.length === 1 ? "waits" : "wait";
		return {
			error: `${cardRef(card.id)} is finished, and ${lanesText(waiting)} still ${waits} on it: clear the link first, or the dependency would name a card the board no longer opens.`,
		};
	}
	return { changed: true, fields: null };
}

export function drop(card: Card, actor: Actor, board: BoardIndex, ownerLabel?: string): Prepared {
	// A drop takes its id with it, so a card another one waits on cannot leave: the
	// remaining link would name nothing, and nothing on the board would say so.
	const depended = dependedOn(card.id, board);
	if (depended !== undefined) return { error: depended };
	const ownerless = card.lane === "backlog";
	if (ownerless || terminal(card.lane)) return { changed: true, fields: null };
	if (!holds(card, actor)) return { error: `${heldBy(card, ownerLabel)} It cannot be dropped while someone holds it.` };
	return { changed: true, fields: null };
}

/** Whether two string lists are the same list, in the same order. */
function sameSteps(left: readonly string[], right: readonly string[]): boolean {
	return left.length === right.length && left.every((entry, index) => entry === right[index]);
}

/**
 * The owner recorded for an actor: the id only when this actor has one.
 */
function ownerOf(actor: Actor): CardOwner {
	return actor.id === undefined ? { label: actor.label } : { id: actor.id, label: actor.label };
}
