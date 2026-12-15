/**
 * The landing rule: which merge a review became, and the door a person has when none can be named.
 *
 * Split from `contract.ts`, which is the promise and the sign: this is one reading — the chain's
 * first-parent walk, the four sentences a refusal can be, and the gate and write a `done` move asks
 * of them — and keeping it in the promise's module made that module the place every rule ended up.
 * `Landing` stays in `contract.ts` because a card records one; nothing here is imported there.
 *
 * Value-only: no I/O, no clock, no git. The chain is handed in, and `resolveLanding` answers from it.
 */

import { type Card, holds } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { cardRef } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { Landing } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { normalizeInstruction, type Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { effectiveAuthority, type BoardAuthority } from "@gavin-hu/pi-bytefly/lib/record/board/settings.ts";
import { penRefusal } from "./lead.ts";
import type { Lane } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import type { LandingShape, LandingVerdict } from "./answer.ts";

/** One commit on the chain, with the parents a merge is recognised by. */
export interface LandingCommit {
	/** The commit. */
	sha: string;
	/** The committer's moment, in milliseconds — the unit every card stamp uses. */
	at: number;
	/** Its parents, in git's own order: a merge's second parent is the branch it carried. */
	parents: readonly string[];
	/**
	 * Its message's first line: a squash landing ends with the card's id (#440).
	 *
	 * Optional because the chain crosses a module boundary: `lib/host/git/read.ts` always writes it, but a
	 * reader loaded before the field existed keeps handing over entries without it — a `/reload` is
	 * not a restart, so a session can hold both halves. An absent subject reads as "this commit
	 * declares nothing", and a chain that cannot say what its tip declares does not get to name it.
	 */
	subject?: string;
}

/** The branch's first-parent chain, and what a landing needs to know about it. */
export interface LandingProof {
	/** The branch the chain was read from, as a sentence names it: `main`, not `refs/heads/main`. */
	branch: string;
	/** The branch's first-parent commits, oldest first. */
	chain: readonly LandingCommit[];
	/**
	 * The moment the card's work began, so a merge committed before it cannot be the landing: that is
	 * the checkout's head at the moment a reviewer signed the wrong tree.
	 */
	since: number;
	/** Whether `commit` carries the reviewed commit — asked once by the caller, never `unknown`. */
	carries(commit: LandingCommit): boolean;
	/** The review's own lines the merge rewrote; absent when none. */
	moved?: readonly string[];
}

/**
 * The merge a review became, or the sentence refusing one — with its *shape*, because which door a
 * refusal may offer depends on it, and the sentence and the rule must not disagree.
 */
export type LandingCheck = { sha: string } | { error: string; shape: LandingShape };

/** The card as a refusal names it, spelled here so this module reads no card. */
function ref(id: string): string {
	return `#${id}`;
}

/** The sha as a refusal names it: short enough to read in a line, long enough to find. */
function shortSha(sha: string): string {
	return sha.slice(0, 7);
}

/**
 * The card a subject declares as its own: the trailing `（#12）` / `(#12)`, whole number, leading
 * zeros allowed — and **only the trailing one**.
 *
 * A squash landing has no merge to carry it, so the subject is the only thing on the chain that says
 * which card the commit landed (#440). It is anchored to the end on purpose: a subject that merely
 * mentions another card is not that card's landing, and `#438`'s "… and corrected #436's plan (#438)"
 * is the case that proves a loose match would name one commit as two cards' landings.
 *
 * **Several ids are read as one**: a landing that also edited another card's plan carries them all,
 * `（#436、#440）` (#441), and the *last* one says which card landed. That is the same marker the
 * squashing repository's `land` writes, so the two sides read one form rather than two.
 */
export function declaredCard(subject: string | undefined): string | undefined {
	// No subject is no declaration, not a fault: an entry from a reader that predates the field (#743)
	// says nothing about which card it landed, which is exactly what a subject that names nobody means.
	if (subject === undefined) return undefined;
	const number = /[（(](?:#0*\d+[、,]\s*)*#0*(?<number>\d+)[）)]\s*$/.exec(subject.trimEnd())?.groups?.number;
	return number === undefined ? undefined : String(Number(number));
}

/** Whether the subject declares this card. */
function namesCard(subject: string | undefined, id: string): boolean {
	return declaredCard(subject) === String(Number(id));
}

/**
 * The merge that carried `reviewed`, or the sentence saying why none can be named.
 *
 * A merge committed before the card's work began is never the landing: that is the checkout's head
 * at the moment a reviewer signed the wrong tree (#641). A reviewed commit is its own landing only
 * while it is the chain's *tip* — a review of the merged tree, before anything landed on top of it —
 * and the moved-lines check is skipped there rather than comparing a merge to itself. Once `main`
 * has moved past the reviewed commit, it can only be named through the merge that carries it: the
 * oldest one whose carried side contains it, which is what a re-merged branch needs (#618). A
 * reviewed commit on the chain that is carried by nothing is an older sign (#652, which is why a
 * checkout sign followed by another landing needs a re-sign); one that is nowhere is a branch
 * nobody merged. A repository that lands by **squashing** has no merge to read at all, so a subject
 * ending with the card's id names the landing instead (#440).
 */
export function resolveLanding(proof: LandingProof, reviewed: string, id: string, declared?: string): LandingCheck {
	if (declared !== undefined) return declaredLanding(proof, reviewed, id, declared);
	const tipCommit = proof.chain.at(-1);
	const tip = tipCommit?.sha;
	const candidates = proof.chain.filter((commit) => commit.at >= proof.since);
	const tipDeclares = tipCommit === undefined ? undefined : declaredCard(tipCommit.subject);
	const tipIsForeign = tipDeclares !== undefined && tipDeclares !== String(Number(id));
	// A tip whose entry carries no subject at all cannot be told from one that declares another card —
	// the field did not travel (#743) — so it is not trusted as its own landing. Naming it would be
	// #439's misattribution, and a refusal it can act on beats a sha it cannot verify.
	const tipUnreadable = tipCommit !== undefined && tipCommit.subject === undefined;
	// The tip alone may be its own landing. A merge main has moved past carries nothing of its own
	// any more — the next merge has it as first parent — so naming it would be the base-merge bug.
	// A tip that **declares another card** is that card's squash landing, not this one's: naming it is
	// exactly the misnaming this rule exists to stop (#439 was signed on #430's landing).
	if (reviewed === tip && !tipIsForeign && !tipUnreadable && candidates.some((commit) => commit.sha === reviewed))
		return { sha: reviewed };
	for (const commit of candidates) {
		// A plain commit carries no branch of its own; only a merge has a carried side to ask about.
		if (commit.parents.length <= 1) continue;
		if (!proof.carries(commit)) continue;
		const moved = proof.moved ?? [];
		if (moved.length === 0) return { sha: commit.sha };
		return { error: movedTree(proof.branch, reviewed, commit.sha, moved, id), shape: "moved" };
	}
	const ancestor = proof.chain.some((commit) => commit.sha === reviewed);
	const reviewedAt = proof.chain.find((commit) => commit.sha === reviewed)?.at;
	// A squashed landing names itself in its own subject: the branch's work is one commit whose subject
	// ends with the card's id, and the review is at or above it on the chain (#440). Asked only after
	// the tip and the merge shapes, so those two still win; newest wins among several, since a card can
	// be landed again; a review taken on an older tree falls through to the refusal below.
	const squash = candidates.filter((commit) => namesCard(commit.subject, id)).at(-1);
	if (squash !== undefined) {
		const landedAt = proof.chain.indexOf(squash);
		if (proof.chain.findIndex((commit) => commit.sha === reviewed) >= landedAt) return { sha: squash.sha };
	}
	// A commit on the chain that predates the card's own `execute` is not a landing this card can name:
	// the board reads a landing as the work committed **after** the card began (#641). In a squashing
	// repository this is the shape an owner hits by landing first and moving to `execute` afterwards —
	// no merge was ever involved, so the refusal has to name the order rather than a merge (#475).
	if (reviewedAt !== undefined && reviewedAt < proof.since) {
		return { error: beforeExecute(proof.branch, reviewed, id), shape: "before-execute" };
	}

	return ancestor
		? { error: landedWithoutMerge(proof.branch, reviewed, id), shape: "ancestor" }
		: { error: absentFromBranch(proof.branch, reviewed, id), shape: "unlanded" };
}

/**
 * The merge this card's chain declares, for a card that records no spot-check at all.
 *
 * A card merged by hand — or one whose sign never reached it — cannot be reviewed once its work is in
 * the base: `noWorkSentence` refuses every tree that carries nothing past it, and the merged tree is
 * one of them. What the branch still holds is the merge itself, and `land` writes the card's id at the
 * end of its subject, so the chain names the landing a spot-check would have named (#1070).
 *
 * Newest first, because a card landed twice is named by the later merge; and never one committed
 * before the card entered `execute`, which is the order `#641` refused for a review. The unbounded
 * read is {@link declares}, for the door an instruction opens (#1072).
 */
export function resolveLanded(proof: LandingProof, id: string): LandingCommit | undefined {
	const newest = declares(proof, id);
	return newest !== undefined && newest.at >= proof.since ? newest : undefined;
}

/** The chain's newest commit whose subject declares this card, whatever moment it was made at. */
function declares(proof: LandingProof, id: string): LandingCommit | undefined {
	return proof.chain.filter((commit) => namesCard(commit.subject, id)).at(-1);
}

/**
 * The shapes an instruction answers: the landing refusals a person's reason can stand in for.
 *
 * A `declared` refusal is closed to it — the name is what failed, and a reason cannot repair a sha the
 * branch does not hold — while an absent shape is opened, because a verdict built before this
 * distinction carries none.
 */
export function openToInstruction(shape: LandingShape | undefined): boolean {
	return shape === undefined || shape === "ancestor" || shape === "moved" || shape === "landed";
}

/**
 * What `done` is refused with when the reviewed commit is not on the branch at all: the squash shape,
 * where no instruction may stand in for code.
 */
export function absentFromBranch(branch: string, reviewed: string, id: string): string {
	return `${ref(id)}'s spot-check was of \`${shortSha(reviewed)}\`, and no merge on \`${branch}\` carries it: the commit is not on the branch at all, which is what a squashed or rebased branch leaves behind. Land the work it names, then close the card — an instruction cannot stand in for a commit the branch has never seen.`;
}

/**
 * What `done` is refused with when the reviewed commit is on the branch and no merge carried it — an
 * older tree, or a commit that landed with no merge to point at. Only the second is the instruction's.
 */
export function landedWithoutMerge(branch: string, reviewed: string, id: string): string {
	return `${ref(id)}'s spot-check was of \`${shortSha(reviewed)}\`, which is on \`${branch}\` and is not the merge that carried this card: either the run was taken on an older tree, or the commit landed with no merge to point at. Sign again from the card's own commit if the tree was older; if the commit is the card's write and it landed without a merge, the lead may close the card by instruction — \`instruction\` with the one line saying why.`;
}

/**
 * What `done` is refused with when the review named a commit older than the card's own `execute`.
 *
 * It is its own sentence because the old one was wrong for the repository that squashes: a card whose
 * work landed and only then moved to `execute` fell through to `landedWithoutMerge`, which speaks of a
 * merge a squashing repository never makes — so the reader was pointed at `instruction` for a cause that
 * was the order of two steps (#475). The cause is said first, and the two ways out are the order and a
 * relocate, never an instruction.
 */
export function beforeExecute(branch: string, reviewed: string, id: string): string {
	return `${ref(id)}'s spot-check was of \`${shortSha(reviewed)}\`, which is on \`${branch}\` and was committed before this card entered \`execute\`: the board reads a landing as the work committed after the card began (its \`since\`), so this commit cannot be named for it. Move the card to \`execute\` before landing — if it already landed, relocate the landing; an instruction does not fix an order.`;
}

/**
 * What `done` is refused with when the chain declares the card's merge, and the card records no
 * spot-check: the one shape an instruction answers in place of both a sign and a landing.
 *
 * It says why a sign cannot answer it, because the reader's first move is to try: the work is in the
 * base, so no tree carries a commit past it and the review gate refuses every one of them.
 */
export function landedWithoutSpotCheck(branch: string, id: string, landed: string): string {
	return `${ref(id)} records no spot-check, and the chain on \`${branch}\` declares its merge \`${shortSha(landed)}\`: a sign cannot be taken on a tree that carries nothing past the base, so close it by instruction — \`instruction\` with the one line saying why.`;
}

/**
 * What `done` is refused with when the chain declares this card's merge but not inside its own
 * `execute`: the order `#641` refused for a review, and the one an instruction may answer (#1072).
 */
export function landedBeforeExecute(branch: string, id: string, landed: string): string {
	return `${ref(id)} records no spot-check, and the merge the chain declares for it, \`${shortSha(landed)}\` on \`${branch}\`, was committed before this card entered \`execute\`: a sign cannot be taken on a tree that carries nothing past the base, so close it by instruction — \`instruction\`, with the one line saying why.`;
}

/** What `done` is refused with when a named sha is not one commit on the branch, on a card with no spot-check. */
export function declaredUnnamed(branch: string, declared: string, matches: number, id: string): string {
	const why =
		matches > 1
			? `\`${declared}\` matches ${matches} commits on \`${branch}\``
			: `no commit on \`${branch}\` has that sha`;
	return `${ref(id)} names \`${declared}\`, and ${why}: a card with no spot-check names the merge the chain declares for it, so the name has to be one commit that declares this card.`;
}

/** What `done` is refused with when the commit a card names declares another card. */
export function declaredOtherCard(branch: string, landed: string, id: string): string {
	return `${ref(id)} names \`${shortSha(landed)}\` on \`${branch}\`, and that commit declares another card: a card with no spot-check names the merge the chain declares for it, and one commit is one card's landing.`;
}

/**
 * The landing a caller named, when the chain cannot name one for itself.
 *
 * A folded card's work ships inside another card's merge, which is older than the card's own entry
 * into `execute`: nothing resolves, and the refusal that shape earns offers no instruction. The lead
 * who spot-checked the tree is the one who can say which merge carried the work, so the card names it
 * and this checks the name — never the code.
 *
 * Three refusals, and each is closed to an instruction because the caller named a commit rather than
 * a shape: a sha the branch does not carry (a prefix that matches more than one commit is not a
 * name), a merge that landed after the review it is supposed to carry, and a merge other than the
 * one the chain itself names. The last is the anti-bypass clause: only a card whose landing resolves
 * to nothing may be answered by a declaration.
 */
function declaredLanding(proof: LandingProof, reviewed: string, id: string, declared: string): LandingCheck {
	const matches = proof.chain.filter((commit) => commit.sha.startsWith(declared));
	if (matches.length !== 1) {
		return { error: declaredAbsent(proof.branch, declared, matches.length, id), shape: "declared" };
	}
	const named = matches[0] as LandingCommit;
	const reviewAt = proof.chain.findIndex((commit) => commit.sha === reviewed);
	if (reviewAt >= 0 && proof.chain.indexOf(named) > reviewAt) {
		return { error: declaredAfterReview(proof.branch, named.sha, reviewed, id), shape: "declared" };
	}
	const resolved = resolveLanding(proof, reviewed, id);
	if ("sha" in resolved && resolved.sha !== named.sha) {
		return { error: declaredContradicts(named.sha, resolved.sha, id), shape: "declared" };
	}
	return { sha: named.sha };
}

/**
 * What `done` is refused with when the sha a card names is not on the branch, or names more than one
 * commit there.
 */
export function declaredAbsent(branch: string, declared: string, matches: number, id: string): string {
	const why =
		matches > 1
			? `\`${declared}\` matches ${matches} commits on \`${branch}\``
			: `no commit on \`${branch}\` has that sha`;
	return `${ref(id)} names \`${declared}\`, and ${why}: a card can only name a landing the branch carries, and the review is what says that merge carried its work.`;
}

/**
 * What `done` is refused with when the merge a card names landed after its own spot-check: a review
 * carries only the landings at or below the tree it read.
 */
export function declaredAfterReview(branch: string, landed: string, reviewed: string, id: string): string {
	return `${ref(id)} names \`${shortSha(landed)}\`, which landed on \`${branch}\` after its spot-check of \`${shortSha(reviewed)}\`: a review carries only the landings at or below the tree it read. Sign the merged tree, or name the merge the review came after.`;
}

/**
 * What `done` is refused with when the chain can name a merge of its own, and the card named a
 * different one: the declaration answers only what nothing else can.
 */
export function declaredContradicts(declared: string, resolved: string, id: string): string {
	return `${ref(id)} names \`${shortSha(declared)}\`, and the merge that carried its review is \`${shortSha(resolved)}\`: a card whose landing the branch can name records that one, so \`landed\` answers only a card whose work shipped before it could be named.`;
}

/** What `done` is refused with when the merge rewrote the review's own lines. */
export function movedTree(
	branch: string,
	reviewed: string,
	landed: string,
	moved: readonly string[],
	id: string,
): string {
	const shown = moved.slice(0, 3).join(", ");
	const rest = moved.length > 3 ? ` and ${moved.length - 3} more` : "";
	return `${ref(id)}'s spot-check was of \`${shortSha(reviewed)}\`, and the merge that carried it on \`${branch}\`, \`${shortSha(landed)}\`, moved ${shown}${rest}: the merge is what nobody ran the gate on — review the merged tree, or the lead may close the card by instruction with the reason.`;
}

/**
 * What `card land` is refused with when the fetched trunk holds commits the sign does not: the merge
 * the door would make joins two trees, and the spot-check read one (#1658).
 *
 * The arena is cut at the fetched trunk, so a branch that is behind merges to a tree `review` never
 * saw — the shape #1655 published, with proof rows and no reading. Refusing is the door's whole
 * remedy: the merge the card owes is the tree to sign, and the ceremony is the one a hand-landing
 * already takes. A `merge-base` git will not answer earns the same sentence, because this is a gate
 * and silence is not a pass.
 */
export function baseMovedPast(trunk: string, branch: string, reviewed: string, id: string): string {
	return `\`${trunk}\` holds commits \`${branch}\` does not, so the merge this door would make joins two trees and only \`${shortSha(reviewed)}\` was read: merge \`${trunk}\` into \`${branch}\`, run \`bun run check\` on that merge, then \`card resign ${id}\` and \`card present ${id}\` to sign it — nothing was merged and nothing was pushed.`;
}

/** What `done` is refused with when the door read no chain. */
export function unprovedLanding(id: string, reviewed: string): string {
	return `${ref(id)}'s spot-check was of \`${shortSha(reviewed)}\`, and the branch it landed on was not read: \`done\` resolves the merge that carried a review, and without the board's repository there is no landing — and no shape — for an instruction to stand in for.`;
}

/**
 * What a `done` move is refused with, or `undefined` when it has a landing. An `instruction` answers
 * the shapes a person's reason can stand in for — never a commit the branch has not seen, nor an
 * unread branch.
 */
export function landingGate(
	id: string,
	reviewed: string | undefined,
	proof: LandingProof | undefined,
	instruction?: string,
	declared?: string,
): string | undefined {
	// A sign that named no commit is a card with no landing to prove — unless the chain still declares
	// this card's merge, which is what a hand-merged or unsigned landing leaves behind (#1070).
	if (reviewed === undefined) {
		const verdict = proof === undefined ? undefined : landedVerdict(proof, id, declared);
		if (verdict === undefined || "none" in verdict || !("refusal" in verdict)) return undefined;
		// An instruction answers only the shapes it may close; the rest are its own refusal, verbatim.
		return instruction === undefined || !openToInstruction(verdict.shape) ? verdict.refusal : undefined;
	}
	if (proof === undefined) return unprovedLanding(id, reviewed);
	const check = resolveLanding(proof, reviewed, id, declared);
	if (!("error" in check)) return undefined;
	const open = check.shape === "ancestor" || check.shape === "moved";
	return open && instruction !== undefined ? undefined : check.error;
}

/** The landing a `done` write records, or nothing when the sign named no commit. */
export function landingFor(
	id: string,
	reviewed: string | undefined,
	proof: LandingProof | undefined,
	now: number,
	declared?: string,
): Landing | undefined {
	if (reviewed === undefined || proof === undefined) return undefined;
	const check = resolveLanding(proof, reviewed, id, declared);
	return "error" in check ? undefined : { sha: check.sha, at: now };
}

/**
 * The landing a `done` move may declare, or the sentence refusing it.
 *
 * `undefined` is nobody naming one; `{ error }` is one refused — by its own shape, by a session that
 * cannot close this card, or by a move that is not a close; `{ sha }` is the prefix the chain will
 * resolve. It exists for the one rule a card cannot answer for itself: a landing that shipped before
 * its own `execute`, where the review is the only thing that can say which merge carried the work.
 */
export function declarationFor(options: {
	card: Card;
	raw: unknown;
	actor: Actor;
	target: Lane;
	/** Who answers this board's pen: the person, or the lead on an unattended board. */
	authority: BoardAuthority;
}): { error: string } | { sha: string } | undefined {
	const { card, actor } = options;
	if (options.raw === undefined) return undefined;
	const raw = String(options.raw).trim().toLowerCase();
	if (!/^[0-9a-f]{7,40}$/.test(raw)) {
		return {
			error: `${cardRef(card.id)} takes a commit sha as \`landed\` — seven to forty hexadecimal characters, not "${raw}".`,
		};
	}
	// The pen, and the holder that need not spend one: a session that holds the card knows how it
	// landed, and a close is not a signature where the holder is concerned.
	const pen = penRefusal(actor, effectiveAuthority(options.authority, card.contract));
	if (!holds(card, actor) && pen !== undefined) {
		return {
			error: `${cardRef(card.id)} lands a card by its holder or the pen: ${pen}`,
		};
	}
	if (options.target !== "done") {
		return { error: `a landing closes a card; it has nothing to say about a move to ${options.target}.` };
	}
	return { sha: raw };
}

/**
 * The instruction a `done` move may carry, or the sentence refusing it.
 *
 * `undefined` is nobody asking for one; `{ error }` is one refused — by its own words, by a session
 * that cannot close this card, by a move that is not a close, or by a card that already names its
 * landing; `{ text }` is accepted, and the caller writes it into the card's notes because a reason is
 * prose rather than a landing. The holder is the one who knows how the work landed, so its own card
 * needs no leave-taking; the lead and the person close one the bus has lost, which `mayMove` allows.
 *
 * It lives here with the rule it answers: an instruction exists only where `landingGate` refused.
 */
export function instructionFor(options: {
	card: Card;
	raw: unknown;
	actor: Actor;
	target: Lane;
	verdict?: LandingVerdict;
	/** Who answers this board's pen: the person, or the lead on an unattended board. */
	authority: BoardAuthority;
}): { error: string } | { text: string } | undefined {
	const { card, actor } = options;
	if (options.raw === undefined) return undefined;
	const asked = normalizeInstruction(options.raw);
	if ("error" in asked) return { error: asked.error };
	const pen = penRefusal(actor, effectiveAuthority(options.authority, card.contract));
	if (!holds(card, actor) && pen !== undefined) {
		return { error: `${cardRef(card.id)} is closed by instruction by its holder or the pen: ${pen}` };
	}
	if (options.target !== "done") {
		return { error: `an instruction closes a card; it has nothing to say about a move to ${options.target}.` };
	}
	if (options.verdict !== undefined && "none" in options.verdict) {
		return {
			error: `${cardRef(card.id)} has no landing to stand in for: nothing on the chain declares it, so there is no merge for an instruction to record.`,
		};
	}
	if (options.verdict === undefined || !("refusal" in options.verdict)) {
		return { error: `${cardRef(card.id)} names a landing; an instruction has nothing to stand in for.` };
	}
	// A refusal an instruction may not answer is its own sentence: the name failed, not the reason.
	if (!openToInstruction(options.verdict.shape)) return { error: options.verdict.refusal };
	return { text: asked.text };
}

/** The verdict for a proof the caller already read. */
export function landingVerdict(proof: LandingProof, reviewed: string, id: string, declared?: string): LandingVerdict {
	const check = resolveLanding(proof, reviewed, id, declared);
	// The shape travels with the refusal, because the doors it opens do not depend on which caller read
	// the chain: a write that dropped it would answer a squash with an instruction `landingGate` refuses.
	return "error" in check ? { refusal: check.error, shape: check.shape } : { landing: { sha: check.sha } };
}

/**
 * The verdict for a card whose chain declares its merge and whose sign named no commit.
 *
 * `none` stays the answer when nothing on the chain declares the card: a card nobody landed has no
 * landing to stand in for, and the review gate's own refusal is the one worth reading.
 *
 * A card whose merge is *older* than its own `execute` is the shape #641 refuses for a review and a
 * hand-merged card leaves behind (#1072): the chain still declares it, so an instruction may close it
 * — while a sha the card named must be one commit on the branch that declares this card, and those
 * failures are closed to an instruction by shape.
 */
export function landedVerdict(proof: LandingProof, id: string, declared?: string): LandingVerdict {
	if (declared !== undefined) {
		const matches = proof.chain.filter((commit) => commit.sha.startsWith(declared));
		const named = matches.length === 1 ? matches[0] : undefined;
		if (named === undefined)
			return { refusal: declaredUnnamed(proof.branch, declared, matches.length, id), shape: "declared" };
		if (!namesCard(named.subject, id))
			return { refusal: declaredOtherCard(proof.branch, named.sha, id), shape: "declared" };
		return landedFrom(proof.branch, id, named.sha);
	}
	const within = resolveLanded(proof, id);
	if (within !== undefined) return landedFrom(proof.branch, id, within.sha);
	const older = declares(proof, id);
	if (older === undefined) return { none: true };
	return { refusal: landedBeforeExecute(proof.branch, id, older.sha), shape: "landed", landed: { sha: older.sha } };
}

/** The verdict a landed card's close answers: a refusal an instruction may close, carrying its merge. */
function landedFrom(branch: string, id: string, sha: string): LandingVerdict {
	return { refusal: landedWithoutSpotCheck(branch, id, sha), shape: "landed", landed: { sha } };
}
