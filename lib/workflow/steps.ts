/**
 * What each operation does: the gates, the lane changes, and the sentence a refusal carries.
 *
 * Split from `rules.ts`, which owns the operation table, the dispatch, and the one write.
 * This module answers "may this happen, and what would it change" and never touches the
 * store: keeping the two apart is what lets the dispatch read as one switch and the rules
 * read as one decision per operation. `lead.ts` owns the one operation beside this module,
 * because its gate reads a fact from outside the card.
 *
 * Two shapes of answer, and the difference matters. `{ error }` is a refusal, and the card
 * is returned untouched. `{ changed: false }` is a no-op: the operation's preconditions
 * already hold (claiming a card you already hold), so nothing is written and the revision
 * does not move. `{ fields: null, changed: true }` is an operation that changes the board
 * without changing the record — `archive` moves the file, and that is the store's write.
 */

import { listOf } from "../format.ts";
import { artifactRefusal, planCollision, proved } from "./artifact.ts";
import type { ArtifactProof } from "./answer.ts";
import {
	type Card,
	type CardOwner,
	type CardShelved,
	dependsOf,
	holds,
	normalizeNote,
	normalizePathHints,
	normalizePlanPath,
	normalizeShelfNote,
	normalizeTitle,
} from "../board/card.ts";
import { cardRef } from "../board/card.ts";
import { breakingOf, normalizeBreaking, normalizePriority, normalizeType, priorityOf } from "../board/mark.ts";
import { type BoardConfig } from "./config.ts";
import {
	CONTRACT_LINES,
	type ContractField,
	contractApproved,
	mergedContract,
	missingContractFields,
	normalizeContractField,
} from "../board/contract.ts";
import type { LandingVerdict } from "./answer.ts";
import { blockFields, type Lane } from "../board/lane.ts";
import { LANE_RULES, type Requirement, targetsFrom, transitionOf } from "./transitions.ts";
import { heldBy, holderRefusal, mayMove, missingSign, seatTakes, signRefusal, spotCheckRefusal } from "./lead.ts";
import { penMark, signedAs } from "../board/sign.ts";
import { answered, appendNote, owesAnnouncement, requestRefusal, signNote } from "./signs.ts";
import { ownerRefusal, wipRefusal } from "./limits.ts";
import type { WipLimits } from "../board/settings.ts";
import { owesHandoff } from "../board/card.ts";
import { type BoardIndex, dependedOn, lanesText, normalizeDepends, openDependentsOf, waitingOn } from "./links.ts";
import type { CardOp, Prepared } from "./answer.ts";
import type { Actor } from "../board/contract.ts";

/** Pull a backlog card into `plan`: the one door into the work. */
export function claim(card: Card, actor: Actor, board: BoardIndex, limits: WipLimits, ownerLabel?: string): Prepared {
	if (LANE_RULES[card.lane].terminal) return { error: `${cardRef(card.id)} is done; it cannot be claimed.` };
	if (holds(card, actor)) return { changed: false, fields: null };
	if (card.owner !== undefined) return { error: heldBy(card, ownerLabel) };
	// The actor's capability, then the card's: a seat may not take work it cannot do.
	const refused = seatTakes(actor) ?? waitingOn(card, board);
	if (refused !== undefined) return { error: refused };
	const carried = ownerRefusal(actor, [...board.values()], limits);
	if (carried !== undefined) return { error: carried };
	return enter(card, "plan", board, limits, { owner: ownerOf(actor), offeredAt: undefined, shelved: undefined });
}

/**
 * Hand a pool card to somebody: the owner is recorded and the card enters `plan`.
 *
 * A held card is refused rather than handed over: changing hands is `reclaim` and a second
 * assignment. Naming the session that already holds it is refused too, and for the message — a
 * no-op write that `team` would have sent a handoff for.
 */
export function assign(card: Card, to: CardOwner, board: BoardIndex, limits: WipLimits, ownerLabel?: string): Prepared {
	if (LANE_RULES[card.lane].terminal) return { error: `${cardRef(card.id)} is done; it cannot be assigned.` };
	if (card.owner !== undefined) {
		// The card is the peer's; the message may not be. A repeat is the retry for an untold handoff,
		// keyed by the handoff's own stamp so it folds into the copy still waiting.
		if (holds(card, to) && owesHandoff(card)) return { changed: false, fields: null, notice: "assign" };
		return { error: holds(card, to) ? alreadyHeldBy(card) : heldBy(card, ownerLabel) };
	}
	const waiting = waitingOn(card, board);
	if (waiting !== undefined) return { error: waiting };
	const carried = ownerRefusal(to, [...board.values()], limits);
	if (carried !== undefined) return { error: carried };
	const entered = enter(card, "plan", board, limits, { owner: to, offeredAt: undefined, shelved: undefined });
	return "error" in entered ? entered : { ...entered, notice: "assign" as const };
}

/** Hand a card back to the pool. The contract and its approval stay: the plan did not change. */
export function release(card: Card, actor: Actor, ownerLabel?: string): Prepared {
	// Finished work is history: a release of it would reopen the order a dependency was recorded against.
	if (LANE_RULES[card.lane].terminal) return { error: `${cardRef(card.id)} is done; it cannot be released.` };
	if (card.owner === undefined) return { error: `${cardRef(card.id)} is not claimed.` };
	if (!holds(card, actor)) return { error: `${heldBy(card, ownerLabel)} Release is the owner's decision.` };
	return { changed: true, fields: releasedToPool() };
}

/** Release's answer: nobody's, and the spot-check does not travel with it. */
function releasedToPool(): Partial<Card> {
	return {
		lane: "backlog",
		owner: undefined,
		offeredAt: undefined,
		// A card back in the pool is pool work again: a holder who releases a card it had shelved
		// before is not asking the board to keep it aside, and the shelf's reason is one line they
		// can set again with the verb that owns it.
		shelved: undefined,
		// A review is a statement about work finished in `execute`; a card its own holder hands
		// back is not finished, so the sign cannot travel with it. A `reclaim` keeps it instead:
		// the sign is evidence, and only its signer withdraws it (`lead.ts`).
		review: undefined,
	};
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
	if (LANE_RULES[card.lane].terminal) return { error: `${cardRef(card.id)} is done; it cannot be moved.` };
	if (card.owner === undefined) {
		return { error: `${cardRef(card.id)} is unclaimed; claim it before moving it to ${target}.` };
	}
	const denied = mayMove(card, actor, target, config.lead, op.holder, op.ownerLabel);
	if (denied !== undefined) return { error: denied };
	if (target === "backlog") {
		return { error: `${cardRef(card.id)} cannot be moved to backlog; release it instead.` };
	}
	// A block belongs to a move into `blocked`: sent with any other target it is a refusal, not a no-op.
	if (target !== "blocked" && (op.blocker !== undefined || op.blockedBy !== undefined)) {
		return { error: `a blocker is recorded by a move to blocked, not to ${target}.` };
	}
	// A block's reason is checked before the no-op, and fixed while the card is parked.
	const block = target === "blocked" ? blockFields(op.blocker, op.blockedBy) : undefined;
	if (block !== undefined && "error" in block) return { error: block.error };
	if (card.lane === "blocked" && target === "blocked") {
		return {
			error: `${cardRef(card.id)} is blocked; its reason is fixed while the card is parked — resume it, then park it again with the new sentence.`,
		};
	}
	if (card.lane === target) return { changed: false, fields: null };
	if (op.instruction !== undefined && "error" in op.instruction) return { error: op.instruction.error };
	// One or the other: a landed card has nothing for a reason to stand in for.
	if (op.instruction !== undefined && op.landed !== undefined && "landing" in op.landed) {
		return { error: `${cardRef(card.id)} names a landing; an instruction has nothing to stand in for.` };
	}
	const transition = transitionOf(card.lane, target);
	if (transition === undefined) return { error: noRoute(card, target) };
	for (const need of transition.needs) {
		// An accepted instruction is the door, so the refusal it answered is not asked again.
		if (need === "landing" && op.instruction !== undefined && "text" in op.instruction) continue;
		const refusal = unmet(need, card, board, op.artifact, config, op.landed);
		if (refusal !== undefined) return { error: refusal };
	}
	const fields: Partial<Card> = { lane: target };
	if (op.instruction !== undefined && "text" in op.instruction) {
		Object.assign(fields, appendNote(card, actor.label, now, `closed by instruction: ${op.instruction.text}`));
	}
	// The verdict the door handed in, stamped with the write's own moment.
	if (target === "done") {
		const sha = landedSha(op.landed);
		fields.landed = sha === undefined ? undefined : { sha, at: now };
	}
	if (block !== undefined && "fields" in block) Object.assign(fields, block.fields);
	// A spot-check signs the work as it stood, and `done` is the one lane that sign is evidence for:
	// parking or re-planning drops it, because both change the agreement it spoke for.
	if (card.lane === "execute" && (target === "blocked" || target === "plan")) fields.review = undefined;
	if (target === "execute" || target === "plan") return enter(card, target, board, config.wip, fields);
	return { changed: true, fields };
}

/** The merge a close records: the one the chain resolved, or the one it declared for a card with no
 * sign — the verdict the instruction was accepted against. */
function landedSha(verdict: LandingVerdict | undefined): string | undefined {
	if (verdict === undefined || "none" in verdict) return undefined;
	return "landing" in verdict ? verdict.landing.sha : verdict.landed?.sha;
}

/**
 * Enter a pulled lane, if it has room.
 *
 * One place for the two lanes a card is pulled into, so the limit is asked once and the
 * refusal names the card and the count: `claim`, `assign`, and `move` all come through here.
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

/** What a lane change to `blocked` records lives with the lane table it asks: {@link blockFields}, whose
 * two parameters (`blocker`, `blockedBy`) and whose record are one fact, called from `move` alone. */

/**
 * Why a transition's requirement is not met, or `undefined` when it is.
 *
 * Exported for one caller outside the moves: `approve` (`signs.ts`) asks the same `artifact` question
 * a move to `execute` does, because the sign covers the plan file as well as the wording.
 */
export function unmet(
	need: Requirement,
	card: Card,
	board: BoardIndex,
	artifact: ArtifactProof | undefined,
	config: BoardConfig,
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
			return card.contract?.approved === undefined ? missingSign(card, config.lead, "approve") : undefined;
		case "review":
			// A card whose chain declares its merge answers the missing sign with the landing door: the one
			// sentence a reader can act on is the one that names the merge and `override` (#1070).
			if (landing !== undefined && "shape" in landing && landing.shape === "landed") return undefined;
			// The whole spot-check rule is `lead.ts`'s: the sign this execution made, the command the card
			// promised, the run that sign kept, and whether the card has since outgrown it — one answer the
			// gate and the reason line both ask, so neither can call a sign current while the other refuses it.
			return spotCheckRefusal(card, config.lead);
		case "artifact":
			// The plan requirement is `artifact.ts`'s whole answer: its three refusals, the proof
			// comparison, and the store's own sentence when the file the card recorded is gone.
			return artifactRefusal(card, artifact);
		case "landing":
			// Fail closed, as `artifact` does: a lane that requires a landing refuses when the caller
			// handed no verdict, so a surface added later cannot close a card by forgetting it. `none`
			// is the caller's fact that there was nothing to prove, which is a different thing.
			if (landing === undefined) return uncheckedLanding(card);
			return "refusal" in landing ? landing.refusal : undefined;
		case "blocker":
			// Asked and answered by `blockFields`, which needs the op this gate cannot see: the
			// requirement is named in the table so a reader sees the whole of what `blocked` wants.
			return undefined;
	}
}

/** The refusal for a lane a card may not move to from where it is. */
function noRoute(card: Card, target: Lane): string {
	const targets = targetsFrom(card.lane);
	const where = card.lane === "done" ? "it is finished" : `it can move to ${listOf(targets)}`;
	return `${cardRef(card.id)} is in ${card.lane}; ${where}, not ${target}.`;
}

/** The refusal for a close the caller resolved no landing for: a caller bug, so it names no route. */
function uncheckedLanding(card: Card): string {
	return `${cardRef(card.id)}'s landing was not checked; a close is resolved from the reviewed commit.`;
}

/**
 * Add a note to the card's history: the holder's, or anyone's while nobody holds it.
 *
 * A note is content, not a sign, so it follows `edit` and not `approve` — and freeing the gate
 * is also what keeps the rollup's unwritten clock honest: `updatedAt` moves on every write,
 * so a note from a session that does not hold the card would hide an unwritten card from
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
 * Write the contract, and the plan file it is executed against.
 *
 * The plan lane's one act: a card is planned by saying what it promises, and the wording and
 * which file it names are what the approval covers — never the file's bytes, which the board
 * does not read — so a changed line or a different plan drops the signature. The plan is required —
 * a contract is a promise plus the agreement it will be read against, and a card whose
 * contract names no artifact has nothing to execute. A contract call that names nothing at
 * all is refused rather than quietly changing nothing. And the file is one card's: a path
 * another card records is refused, because a sign covers the file as well as the words, and
 * a re-plan on the other card would rewrite it without either gate noticing.
 */
export function contractOp(
	card: Card,
	op: Extract<CardOp, { kind: "contract" }>,
	actor: Actor,
	board: BoardIndex,
): Prepared {
	if (LANE_RULES[card.lane].terminal) return { error: `${cardRef(card.id)} is done; its plan cannot change.` };
	if (card.lane !== "plan") {
		return { error: `${cardRef(card.id)} is in ${card.lane}; its contract is written in plan.` };
	}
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
	// One plan is one card's: a file another card already records is refused here, before a single
	// field is built, so a refused contract leaves the card exactly as it was. It cannot be asked
	// earlier — the comparison needs the parsed record — and it must not be asked later.
	const taken = planCollision(card, parsedPlan.path, board.values());
	if (taken !== undefined) return { error: taken };
	const rePointed = parsedPlan.path !== card.planPath;
	if (rePointed) fields.planPath = parsedPlan.path;
	if (Object.keys(changed).length > 0) fields.contract = mergedContract(card.contract, changed);
	// The sign names a promise *and* the file it will be read against, so pointing the card at
	// a different plan is a change to what was approved even when the four lines are the same:
	// keeping it would let a session swap the artifact after a peer read the old one.
	else if (rePointed && card.contract?.approved !== undefined) fields.contract = mergedContract(card.contract, {});
	if (Object.keys(fields).length === 0) return { changed: false, fields: null };
	// The first gate is the lead's, and this write is the moment it becomes payable. Only a changed
	// write reaches here, so a repeat asks nobody twice.
	const contract = fields.contract ?? card.contract;
	const plan = fields.planPath ?? card.planPath;
	const ready =
		plan !== undefined &&
		contract !== undefined &&
		missingContractFields(contract).length === 0 &&
		!contractApproved(contract);
	return { changed: true, fields, ...(ready ? { notice: "ready" as const } : {}) };
}

/**
 * Approve the contract: the person at the keyboard says the wording a session presented is right.
 *
 * Three refusals, and the order between them is the point: a holder is told to release the card
 * first, because a session signing its own wording is the gate approving itself; a session with no
 * pen is told what the gate takes; and a card nobody presented is told which call presents it, so
 * the sign answers an ask rather than a guess.
 *
 * `text` is the note the signer leaves with the sign, in the same write: a signer is exactly
 * the caller `note` refuses on a held card, so this is where a caveat has somewhere to go.
 */
export function approve(
	card: Card,
	op: Extract<CardOp, { kind: "approve" }>,
	actor: Actor,
	now: number,
	board: BoardIndex,
	config: BoardConfig,
): Prepared {
	if (LANE_RULES[card.lane].terminal) return { error: `${cardRef(card.id)} is done; its contract is closed.` };
	if (card.lane !== "plan") return { error: `${cardRef(card.id)} is in ${card.lane}; a contract is approved in plan.` };
	if (holds(card, actor))
		return { error: `${heldBy(card, op.ownerLabel)} ${holderRefusal(actor, config.lead, "approve")}` };
	const wrongSigner = signRefusal(card, actor, config.lead, "approve", now);
	if (wrongSigner !== undefined) return { error: wrongSigner };
	// The ask is owed while the gate is open. A sign that is already there is this signer's own, and a
	// repeat of it is the retry its message needs rather than a second signature: refusing it would
	// leave a sign nobody heard nagging forever.
	const contract = card.contract;
	const signed = signedAs(contract?.approved, actor, config.lead);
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
	const unproved = unmet("artifact", card, board, op.artifact, config);
	if (unproved !== undefined) return { error: unproved };
	// The ask is asked after the card's own state and before the note: a card that cannot be signed at
	// all, or whose plan is gone, is the answer worth reading first, and a presentation is what the
	// note is the account *of*.
	const nothing = signed ? undefined : requestRefusal(card);
	if (nothing !== undefined) return { error: nothing };
	const noted = signNote(card, op.text, actor, now);
	if ("error" in noted) return { error: noted.error };
	// A repeat owes the message only while the sign says it never landed.
	const owes = owesAnnouncement(card, "approve", actor, config.lead);
	if (signed && !noted.wrote) return { changed: false, fields: null, ...(owes ? { notice: "approve" as const } : {}) };
	// The sign answers the ask: the presentation goes in the same write, so a card never reads as
	// signed *and* still waiting for somebody to sign it.
	const approval = signed
		? {}
		: { contract: { ...answered(contract), approved: { ...penMark(actor, config.lead, now), at: now } } };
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
		if (!sameList(parsed.paths, card.paths)) fields.paths = parsed.paths;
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
		if (!sameList(parsed.dependsOn, dependsOf(card))) fields.dependsOn = parsed.dependsOn;
	}
	if (Object.keys(fields).length === 0) return { changed: false, fields: null };
	return { changed: true, fields };
}

/**
 * Record that the card was offered to the team, and nobody has taken it.
 *
 * The same preconditions a claim would meet, because the offer asks a peer to claim — and
 * they are this operation's own, not a claim run as a stand-in: a held card, a finished
 * one, one waiting on unfinished work, and a `plan` lane already at its limit are all
 * refused here, before anything is broadcast. The limit is the one a claim would meet when
 * the peer answers, so an offer can never send a handoff for work nobody can pick up.
 * Re-offering refreshes the age rather than refusing as a no-op.
 */
export function offer(card: Card, now: number, board: BoardIndex, limits: WipLimits, ownerLabel?: string): Prepared {
	if (LANE_RULES[card.lane].terminal) return { error: `${cardRef(card.id)} is done; it cannot be offered.` };
	if (card.owner !== undefined) return { error: heldBy(card, ownerLabel) };
	// An offer asks a peer to claim, and a shelved card is one nobody should be asked to take.
	if (card.shelved !== undefined) {
		return { error: `${cardRef(card.id)} is shelved (${card.shelved.note}); unshelve it first.` };
	}
	const waiting = waitingOn(card, board);
	if (waiting !== undefined) return { error: waiting };
	const full = wipRefusal("plan", [...board.values()], limits);
	if (full !== undefined) return { error: `${cardRef(card.id)} cannot be offered: ${full}` };
	return { changed: true, fields: { offeredAt: now }, notice: "offer" };
}

/**
 * Set a pool card aside: still nobody's, still on the board, and out of the way.
 *
 * A shelf is a decision about the pool rather than a lane, so this needs no claim, no owner and no
 * WIP slot — which is the point: the seat, which cannot claim a card, still has to be able to say
 * "not now". A held card is refused with its route, because a release is the holder's decision and
 * not one a shelve may take on their behalf. A repeat fixes the reason, the answer a repeated
 * `blocked` gives, and keeps `at`: the card has been aside since it went aside.
 */
export function shelve(card: Card, op: Extract<CardOp, { kind: "shelve" }>, actor: Actor, now: number): Prepared {
	if (LANE_RULES[card.lane].terminal) return { error: `${cardRef(card.id)} is done; it cannot be shelved.` };
	if (card.lane !== "backlog") {
		return {
			error: `${cardRef(card.id)} is in ${card.lane}; only a pool card can be shelved — \`board release ${card.id}\` puts it back.`,
		};
	}
	const reason = normalizeShelfNote(op.note);
	if ("error" in reason) return { error: reason.error };
	// The door reads `30d` and hands a width; this is the same fact met at the rules boundary, so a
	// caller that skipped the door is refused rather than storing a moment that is not one.
	if (op.until !== undefined && (typeof op.until !== "number" || !Number.isInteger(op.until) || op.until <= 0)) {
		return { error: "until must be a length of time in whole milliseconds." };
	}
	const shelved: CardShelved = {
		at: card.shelved?.at ?? now,
		by: actor.label,
		note: reason.note,
		...(op.until === undefined ? {} : { until: now + op.until }),
	};
	// The same sentence is the same shelf: nothing is written and the revision does not move.
	if (card.shelved !== undefined && card.shelved.note === shelved.note && card.shelved.until === shelved.until) {
		return { changed: false, fields: null };
	}
	// An offer is answered by the shelf, so the two facts never sit on one card.
	return { changed: true, fields: { shelved, offeredAt: undefined } };
}

/**
 * Put a shelved card back in the pool.
 *
 * The card never left `backlog`, so there is no lane to change and no transition to log: the field
 * is deleted by the one write that clears it. Unshelving what was never shelved is a no-op rather
 * than an error, the way claiming a card you already hold is.
 */
export function unshelve(card: Card): Prepared {
	if (card.shelved === undefined) return { changed: false, fields: null };
	return { changed: true, fields: { shelved: undefined } };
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
	if (!LANE_RULES[card.lane].terminal) {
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
	const rule = LANE_RULES[card.lane];
	if (rule.ownerless || rule.terminal) return { changed: true, fields: null };
	if (!holds(card, actor)) return { error: `${heldBy(card, ownerLabel)} It cannot be dropped while someone holds it.` };
	return { changed: true, fields: null };
}

/** Whether two string lists are the same list, in the same order. */
function sameList(left: readonly string[], right: readonly string[]): boolean {
	return left.length === right.length && left.every((entry, index) => entry === right[index]);
}

/** The owner recorded for an actor: the id only when this actor has one. */
function ownerOf(actor: Actor): CardOwner {
	return actor.id === undefined ? { label: actor.label } : { id: actor.id, label: actor.label };
}

/**
 * The refusal for the session a card already belongs to: no `reclaim`, which is what a
 * third-party refusal offers, and no second handoff, which is the whole point of refusing.
 */
function alreadyHeldBy(card: Card): string {
	return `${cardRef(card.id)} is already ${card.owner?.label ?? "another session"}'s.`;
}
