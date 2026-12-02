/**
 * The pure rules' fixtures: three sessions, one board's settings, and cards at each gate.
 *
 * `rules.test.ts` and `signs.test.ts` are two suites over one state machine — the dispatch and
 * the lane matrix on one side, the two signatures on the other — and a builder copied into both
 * is how two suites end up proving different state machines. Everything here is value-only: a
 * call returns a fresh card, and no test shares one.
 *
 * One of the three sessions holds the seat, because a pure test exercises the one allowance the
 * lease grants — opening `execute` on somebody else's card — through the same gate a session does;
 * `card.ts`'s own record is `test/helpers/fixtures/board.ts`.
 */

import type { Card } from "../../../lib/board/card.ts";
import { boardConfig, type BoardConfig } from "../../../lib/workflow/config.ts";
import type { Contract } from "../../../lib/board/contract.ts";
import type { LandingVerdict } from "../../../lib/workflow/answer.ts";
import type { LandingCommit, LandingProof } from "../../../lib/workflow/landing.ts";
import { DEFAULT_WIP, MAX_WIP } from "../../../lib/board/settings.ts";
import { indexOf } from "../../../lib/workflow/links.ts";
import { applyOp as apply, createCard, mayOp as dryRun, type OpResult } from "../../../lib/workflow/rules.ts";
import type { Actor } from "../../../lib/board/contract.ts";

/** The session holding the seat: the one actor a move reads as the lead, and never a signer. */
export const LEAD: Actor = { id: "s-lead", label: "billing-lead", seat: "held" };

/**
 * The same session after it gave the seat back: a mode is not a name, so the card it still holds is
 * its own while the role is somebody else's.
 */
export const DROPPED: Actor = { id: LEAD.id, label: LEAD.label };

/**
 * The person at the keyboard: the one actor a gate accepts as a signer.
 *
 * A session's label is not a pen (#1042), so every seed below presents as a session and signs as
 * this. The word it writes is `PERSON_SIGN` — `signMark` owns that rule, and a case about the word
 * asks it there.
 */
export const PERSON: Actor = { id: "person:you", label: "you" };
export const CORE: Actor = { id: "s-core", label: "billing-core" };
export const OTHER: Actor = { id: "s-other", label: "billing-other" };
export const NOW = 2_000;

/**
 * The board's settings: the lanes hold the default numbers, and the per-session cap is out of the
 * way — a suite about another rule seeds many cards under one owner.
 */
/**
 * This suite's board: the limits wide enough to hold the cases, and an unattended pen.
 *
 * `authority: "lead"` because the cases seed a card through a *session* — signing, landing, deciding —
 * and a suite that had to type a person's `/board sign` for every fixture would be testing the
 * keyboard, not the rule. A case about who may spend the pen states its own authority instead.
 */
export const CONFIG: BoardConfig = boardConfig({
	wip: { ...DEFAULT_WIP, perOwner: MAX_WIP },
	authority: "lead",
});

/**
 * The pen the person lent one session for one word: a card carrying the delegation a person's
 * `/board lend` writes, so a case about a session's own pen states the record rather than a gate.
 */
export function grantTo(card: Card, who: Actor, sign: "approve" | "review", until = NOW + 1): Card {
	const contract = card.contract;
	if (contract === undefined) throw new Error("a card with no contract has no pen to lend");
	return { ...card, contract: { ...contract, delegation: { id: who.id ?? "", label: who.label, sign, at: 0, until } } };
}

/** The index one board is to an operation. */
export type Board = ReturnType<typeof indexOf>;

/** A board of these cards, which is the index every operation is checked against. */
export function boardOf(...cards: Card[]): Board {
	return indexOf(cards);
}

/** The accepted result, or a failure that names the refusal. */
export function accepted(result: OpResult): { card: Card; changed: boolean } {
	if (!result.ok) throw new Error(`expected acceptance, got: ${result.error}`);
	return { card: result.card, changed: result.changed };
}

/** The refusal's message, or a failure that names the card it wrongly returned. */
export function refusal(result: OpResult): string {
	if (result.ok) throw new Error("expected a refusal, got an accepted operation");
	return result.error;
}

/** One operation, applied with this board's settings: the lanes hold, and the seat is `LEAD`. */
export function applyOp(
	card: Card,
	op: Parameters<typeof apply>[1],
	actor: Actor,
	now: number,
	index: Board,
	config = CONFIG,
): OpResult {
	return apply(card, op, actor, now, index, config);
}

/**
 * The same board with the pen where it is by default: the person's.
 *
 * A case about a lent pen or a refused signer states this rather than the wide {@link CONFIG}, because
 * an unattended board grants its lead the pen and a case that meant "only a grant admits this" would
 * pass for the wrong reason.
 */
export const PERSON_BOARD: BoardConfig = { ...CONFIG, authority: "person" };

/** The same decision without the write, with the same settings. */
export function mayOp(card: Card, op: Parameters<typeof dryRun>[1], actor: Actor, index: Board, config = CONFIG) {
	return dryRun(card, op, actor, index, config);
}

/** One step of a card's life, applied against a board holding just that card. */
export function stepOf(card: Card, op: Parameters<typeof apply>[1], actor: Actor, config: BoardConfig = CONFIG): Card {
	return accepted(applyOp(card, op, actor, NOW, boardOf(card), config)).card;
}

/** A card in the pool, its title the feature the suites are about. */
export function created(): Card {
	return createCard("4", { title: "Billing webhook accepts orders", paths: ["src/billing"] }, LEAD, 1_000);
}

/** A card somebody has pulled into `plan`. */
export function claimed(owner: Actor = CORE): Card {
	return stepOf(created(), { kind: "claim" }, owner);
}

/** The contract a test card carries: four lines, and nothing about the feature. */
export const CONTRACT = {
	goal: "A webhook order is stored once",
	acceptance: "A retried delivery leaves one order",
	scopeOut: "No refunds",
	verify: "bun run check",
};

/** A contract stored before the fourth line was required: three lines, and still one this build reads. */
export const LEGACY_CONTRACT = {
	goal: "A webhook order is stored once",
	acceptance: "A retried delivery leaves one order",
	scopeOut: "No refunds",
};

/**
 * The plan artifact a caller hands in once it has proved the file.
 *
 * The board's state machine decides; the tool is what touches the plan store, so a pure test
 * passes the fact the way the tool would: the record the card will hold.
 */
export function proved(record = "plans/webhook.md") {
	return { record };
}

/** The proof a move carries: bound to the record it was computed for. */
export function provedFor(card: Card) {
	return { record: card.planPath ?? "plans/webhook.md" };
}

/**
 * The verdict a close with nothing to prove hands in.
 *
 * A spot-check whose run named no commit — a verify that ran outside a repository — has no landing
 * to resolve, and `none` is that fact. A case that means to close with no verdict at all is a case
 * about the gate's fail-closed direction, not a card any door could produce.
 */
export const noLanding = { none: true } as const;

/** A card whose contract is written, still in `plan`. */
export function written(owner: Actor = CORE, contract: Partial<Contract> = {}): Card {
	return stepOf(claimed(owner), { kind: "contract", artifact: proved(), ...CONTRACT, ...contract }, owner);
}

/**
 * The approval op one card takes, carrying the proof the doors hand in: its own recorded plan.
 *
 * An approval covers the plan a card names as well as its wording, so a case that means to
 * approve states the fact the tool would have proved — in one place, because fifteen literals
 * would each be a chance to forget it.
 */
export function approveOf(card: Card) {
	return { kind: "approve" as const, artifact: provedFor(card) };
}

/**
 * A card whose contract a session presented and the person signed, still in `plan`.
 *
 * One order, because that is the only order the gate takes now: the ask, then the pen.
 */
export function approved(owner: Actor = CORE): Card {
	const card = written(owner);
	return stepOf(presentedApproval(card, owner), approveOf(card), PERSON);
}

/** A card whose contract the holder presented for the signature it owes. */
export function presentedApproval(card: Card, by: Actor = CORE): Card {
	return stepOf(card, { kind: "present", sign: "approve", artifact: provedFor(card) }, by);
}

/** A card whose spot-check a session presented, so a person's sign has an ask to answer. */
export function presentedReview(card: Card, verified: unknown, by: Actor = CORE): Card {
	return stepOf(card, { kind: "present", sign: "review", ...(verified === undefined ? {} : { verified }) }, by);
}

/** A card executing: past the contract gate. */
export function executing(card: Card = approved()): Card {
	return stepOf(card, { kind: "move", lane: "execute", artifact: provedFor(card) }, CORE);
}

/** The command a card's contract names in the suites where the run is the gate. */
export const VERIFY = "bun run check";

/**
 * A card in `execute` whose contract names {@link VERIFY}, approved and held by `CORE`.
 *
 * A contract line is written in `plan`, so the seed has to go back through `contract` rather than
 * hand the field to a card in a later lane: the fixture drives the operation the tool would.
 */
export function verifying(owner: Actor = CORE): Card {
	const card = stepOf(
		claimed(owner),
		{ kind: "contract", artifact: proved("plans/webhook.md"), ...CONTRACT, verify: VERIFY },
		owner,
	);
	return executing(stepOf(presentedApproval(card, owner), approveOf(card), PERSON));
}

/** The base commit every fixture chain starts from, so a case reads one shape. */
const CHAIN_BASE = "0f00d00000000000000000000000000000000000";

/**
 * The branch a card's review landed on: the base commit, then the merge that carried the sign.
 *
 * A landing is resolved from the chain rather than handed in as a sha, so a case states the fact a
 * door would have read — and a case about a squash passes `{}` chain of its own.
 */
export function landingFor(card: Card, chain?: readonly LandingCommit[]): LandingProof {
	const reviewed = card.review?.verified?.sha ?? "1d3a8ce30000000000000000000000000000000";
	const carried = "9a7d2e00000000000000000000000000000000000";
	// The card's own work began before the merge that carried it, which is the shape a landing needs:
	// a merge older than the card could not have carried the sign, and the rule says so.
	const since = card.log?.at(-1)?.lane === "execute" ? (card.log.at(-1)?.at ?? card.createdAt) : card.createdAt;
	return {
		branch: "main",
		chain: chain ?? [
			{
				sha: CHAIN_BASE,
				at: since - 1_000,
				parents: ["0000000000000000000000000000000000000001"],
				subject: "chore(repo): the base every fixture chain starts from",
			},
			{
				sha: carried,
				at: since + 1_000,
				parents: [CHAIN_BASE, reviewed],
				subject: "merge(work): the branch the review was signed on",
			},
		],
		since,
		carries: (commit) => commit.parents.slice(1).includes(reviewed),
	};
}

/** The move to `done` a case makes: the proof of its plan, and the branch its review landed on. */
export function doneOf(card: Card): {
	kind: "move";
	lane: "done";
	artifact: ReturnType<typeof provedFor>;
	landed: LandingVerdict;
} {
	// The verdict `landingFor`'s chain resolves to: the merge that carried the review, handed to the
	// write as an answer rather than asked again.
	return {
		kind: "move",
		lane: "done",
		artifact: provedFor(card),
		landed: { landing: { sha: "9a7d2e00000000000000000000000000000000000" } },
	};
}

/**
 * A reviewed card in `execute` whose sign names a commit, owned by whoever holds it.
 *
 * Beside `created`, `boardOf` and `stepOf`, which are the same kind of thing: a card shaped for a case,
 * with the sha a landing case builds its chain around stated here rather than inherited elsewhere.
 */
export function closingCard(owner: Actor = CORE): Card {
	return {
		...executing(),
		owner: { id: owner.id, label: owner.label },
		review: {
			by: LEAD.label,
			at: NOW,
			verified: { cmd: "bun run check", exit: 0, at: NOW, sha: "5d0dd0".padEnd(40, "0") },
		},
	};
}

/** A card whose work a session presented and the person spot-checked, still in `execute`. */
export function reviewed(owner: Actor = CORE): Card {
	const card = executing(approved(owner));
	return stepOf(presentedReview(card, runOf(card), owner), { kind: "review" }, PERSON);
}

/** The run a card's contract names, as the session that presents it reports one. */
export function runOf(card: Card): unknown {
	const cmd = card.contract?.verify;
	return cmd === undefined ? undefined : { cmd, exit: 0, at: NOW };
}

/**
 * A card in `execute` whose contract names no command: the record a plan lane stored before the
 * fourth line was required.
 *
 * Only a hand-edited file reads this way now — the write refuses an empty command and the gate
 * refuses its approval — so the fixture replaces the contract on a card that did walk the gates.
 */
export function legacyCard(): Card {
	const legacy = {
		goal: LEGACY_CONTRACT.goal,
		acceptance: LEGACY_CONTRACT.acceptance,
		scopeOut: LEGACY_CONTRACT.scopeOut,
	};
	return { ...executing(), contract: { ...legacy, approved: { by: LEAD.label, at: NOW } } };
}

/**
 * The spot-check op one card takes, carrying the run its contract names.
 *
 * A contract states a command, so the sign that closes the card is that command's run: a seed that
 * wrote a review without one would be a state the gate refuses, and every case after it a guess.
 * A card whose contract names none — only a hand-edited record — signs without a run.
 */
export function reviewOf(card: Card) {
	const cmd = card.contract?.verify;
	return { kind: "review" as const, ...(cmd === undefined ? {} : { verified: { cmd, exit: 0, at: NOW } }) };
}

/**
 * A finished card: spot-checked by the lead, then moved to `done`.
 *
 * Its `review` is what a `done` move requires, so a case that needs a finished card nobody
 * signed is that field taken back off — which is the record a close outside the gate leaves.
 */
export function finished(owner: Actor = CORE): Card {
	const card = reviewed(owner);
	// The fixture's spot-check names no commit (`reviewOf` writes no sha), so the close is the one a run
	// outside a repository makes: nothing to prove, which is `noLanding`.
	return stepOf(card, { kind: "move", lane: "done", artifact: provedFor(card), landed: noLanding }, owner);
}

/** A card in `plan` on one of `ids`, for the cases that need several at once. */
export function pulled(id: string, owner: Actor): Card {
	return stepOf(createCard(id, { title: `T${id}`, paths: [] }, LEAD, 1_000), { kind: "claim" }, owner);
}

/** A card in `plan` with its contract written and approved, ready for `execute`. */
export function ready(id: string, owner: Actor): Card {
	const card = stepOf(pulled(id, owner), { kind: "contract", artifact: proved(`plans/${id}.md`), ...CONTRACT }, owner);
	return stepOf(presentedApproval(card, owner), approveOf(card), PERSON);
}
