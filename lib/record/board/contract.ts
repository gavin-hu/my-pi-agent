/**
 * The contract: the four lines a card must state before it may be executed.
 *
 * A card is one feature, and the board's job in the PLAN lane is to say what "done" means
 * *before* anybody starts — goal, acceptance, and what is deliberately out of scope — so a
 * session that picks the card up does not renegotiate it, and a session that finishes it
 * can be checked against something it did not write. The contract is four one-line fields
 * on the card file: the plan file says how, the contract says what and why.
 *
 * The fourth, {@link Contract.verify}, is the command whose run the spot-check records. It is a
 * contract line like the others — a change to it drops the approval, because the sign names the
 * wording the reviewer checked — and it is required, because a card that names no command is
 * spot-checked by a sentence: a run is the one thing a second reader can repeat rather than
 * believe. A contract stored before the line was required states three and still reads; the gate
 * that names the fourth is what tells its holder to record one.
 *
 * The approval is part of the contract because it is a statement about *this* wording: a
 * changed line is an unapproved one, and every write here drops the sign. A {@link SignRecord}
 * records who read it and when, which is all a file can say about a person — and a {@link Landing}
 * records the merge that sign became, because a review is evidence about a tree and a card that
 * cannot say which merge carried it leaves the next reader guessing.
 *
 * Value-only: the field caps, the boundary the model's arguments pass, and the shapes
 * `isCard` validates. No I/O, no clock, and no card — a caller that has one reads
 * `card.contract`.
 */

import { overLimit } from "../../base/copy.ts";
import { sanitizeLine } from "../../base/text.ts";
import type { Card, FieldError, Landing } from "./card.ts";

// The ask and the grant are the card's records, so they are the floor's beside the sign they are about
import { isSign, isSignRequest, type SignKind, type PenHand, type SignRecord, type SignRequest } from "./sign.ts";

/**
 * The seat a session holds, when it holds one: absent is a peer.
 *
 * `held` is the seat the round knows — coordination only, its tool set narrowed, the code a card's.
 * It was a pair once, the second value the same seat under a work grant; the grant is gone (#1133)
 * because a seat that works the card it approved is the four eyes its own gate is about.
 */
export type SeatStanding = "held";

/** Who is attempting an operation: a session when it has one, and the label it is addressed by. */
export interface Actor {
	id?: string;
	label: string;
	/**
	 * Which seat this session holds: absent for a peer, `held` for the coordination seat.
	 *
	 * `who()` is where it is composed, from the lease on disk (`workflow/session.ts`), because that is
	 * the one place a session's own answer is built and the one place holding the context a read
	 * needs. It is the *authority* the lead doors read — `mayMove`'s `plan → execute`,
	 * `mayTakeBack`'s reclaim, and `presentGate`'s second presenter — and the sign gates do not,
	 * because a sign is the person's act or a session's under a granted pen.
	 */
	seat?: SeatStanding;
}

/**
 * The keys every contract file states, in the order a reader names them.
 *
 * Apart from {@link CONTRACT_LINES} because this list is a *shape*: `isContract` requires each
 * key, and a contract written before `verify` existed has no fourth key to require.
 */
const CONTRACT_FIELDS = ["goal", "acceptance", "scopeOut"] as const;

/** Every line a complete contract states, in the order a refusal names them. */
export const CONTRACT_LINES = [...CONTRACT_FIELDS, "verify"] as const;

/** One line of a contract. */
export type ContractField = (typeof CONTRACT_LINES)[number];

/**
 * Longest single contract line, in characters: one line, so a promise reads in one breath, and the
 * card dialog's 720px panel wraps it, so this bounds how long it reads rather than a row it must fit.
 */
export const MAX_CONTRACT = 600;

/**
 * What a printer says for a line the contract still owes.
 *
 * One word, in one place, because two surfaces print a contract and they must not invent a
 * phrase each. It is the word `reason.ts` already speaks in the card's next step — "no contract yet
 * — missing acceptance, scopeOut" — so a reader who sees the transcript's line and the page's
 * reason line is reading the same fact, not two spellings of it.
 */
export const CONTRACT_LINE_OWED = "missing";

/**
 * One run of a contract's acceptance command, as the sign records it.
 *
 * The board executes nothing: the sign's own call runs the command and hands this over, so the
 * record is evidence of a run rather than an instruction to make one. `sha` is the commit the
 * tree was on, `branch` the ref, and `root` with `checkout` the tree they were read from: absent
 * outside a repository, and evidence for a reader, never a gate, because a board outside git has
 * no commit to name — and because a green run in the wrong tree is still a green run.
 */
export interface Verification {
	/** The command as the contract wrote it, so a changed line cannot ride an old result. */
	cmd: string;
	/** What the command exited with. Only zero is a check that passed. */
	exit: number;
	/** When the run finished, on the board's clock. */
	at: number;
	/** The commit the tree was on, when it was a repository. */
	sha?: string;
	/**
	 * That commit's tree, as `rev-parse HEAD^{tree}` names it — the one fact uncommitted work cannot move.
	 *
	 * A commit id already names a tree, so the pair is what lets a landing prove that the commit it
	 * carries is the tree the gate ran on, without asking whether anything was wrong beside it (card
	 * #1320). Absent on signs written before the board recorded one, and a record without it refuses
	 * nothing.
	 */
	tree?: string;
	/**
	 * The tree the command ran in, absolute: the checkout, or the worktree the reviewer entered.
	 *
	 * A sha alone cannot say which tree it proves — a branch and `main` share a repository — so a
	 * reader deciding whether the evidence covers the work needs the tree beside it. Absent on
	 * signs written before the board recorded one.
	 */
	root?: string;
	/**
	 * The branch that tree had checked out, when it had one.
	 *
	 * `main` in the checkout and the worktree's own branch in a worktree, which is the reproduction a
	 * reader reaches for first. A detached HEAD is a sha with no branch, and a tree git cannot name
	 * is neither.
	 */
	branch?: string;
	/**
	 * The merge subject this review signed: `merge(<scope>): <title> (#<id>)`.
	 *
	 * A landing is permanent and a merge subject cannot be repaired, so the words are part of the
	 * evidence the pen reads rather than a derivation the landing makes alone. The landing re-derives
	 * them from the card's current title and paths and refuses a mismatch — the review is the moment a
	 * reader can still see the one artifact nobody can edit afterwards. Absent on signs written before
	 * this was recorded, which refuse a landing with a re-present rather than guessing.
	 */
	subject?: string;
	/**
	 * `true` when that tree was the repository's checkout rather than one of its worktrees.
	 *
	 * The one fact a path does not say at a glance: work is made in a worktree and lands in the
	 * checkout, so a run recorded here is evidence a reader weighs — the work may have landed since,
	 * and may not — and never a verdict, because nothing refuses on this. Absent when git could not
	 * name the tree, and on signs written before it was recorded; {@link isVerification} takes no
	 * `false`, so a record states a checkout or says nothing.
	 */
	checkout?: true;
	/**
	 * What the repository's size gates answered before this run, on the signs that recorded one (#481).
	 *
	 * **Retired from new records.** The always-on pre-run it describes was replaced by one run of the
	 * card's own command plus a `gate` diagnosis on failure, so nothing writes this field any more — and
	 * it is kept because records written before that change still carry it, the round still prints it
	 * (`lib/record/team/round-text.ts`), and a reader who meets one deserves the fact rather than a gap.
	 * A later card that owns the round's text can take it away.
	 */
	sizeGates?: SizeGatesOutcome;
	/**
	 * The repository's own gate, run only to explain a red check: its command and the exit it gave.
	 *
	 * Absent when the check passed (no diagnosis was owed), when the repository declares no gate, and on
	 * every sign written before the gate moved off the green path. `exit` is what the refusal reads, so a
	 * zero here is a fact about the tree and not a second verdict on the card.
	 */
	gate?: { cmd: string; exit: number };
	/**
	 * The card whose recorded run this ask reused instead of repeating, when it reused one.
	 *
	 * A run is evidence about a tree and a command, so a second ask about the same pair starts nothing and
	 * cites the record it read: `at` and `cmd` above are that run's own, and this is the card that made it.
	 * Absent when the ask made its own run, which is every first ask and every ask on a tree nobody proved.
	 */
	reused?: { card: string };
	/**
	 * The base branch's tip, when it holds a commit this tree does not — the landing's own warning.
	 *
	 * A sign names a tree, and the landing merges it into a base that may have moved since; a reader
	 * who cannot tell learns it as a delta proof at the merge, or as a second sign. `base` is the ref
	 * git named for the repository's default branch (`origin/main` where a remote calls it that, which
	 * is also the ref the landing proof names) and `sha` its tip, so a record says which branch moved
	 * rather than assuming one. Absent when the base was already in the tree, and on every sign
	 * written before this was recorded.
	 */
	behind?: { base: string; sha: string };
	/**
	 * Whether {@link behind}'s base merges into the tree the run was taken in, when the sign got that far.
	 *
	 * The one fact that makes a sync after the sign pointless: the landing merges the same two trees with
	 * `--no-ff`, so `true` is the reconciliation a holder would otherwise fetch to prove, `false` a
	 * conflict that owes the sync *before* the sign, and absent a git that could not answer — which is no
	 * fact, and leaves the sentence as it was (card #1073).
	 */
	clean?: boolean;
	/**
	 * The paths `git status --porcelain` named, when the tree had work in it that no commit holds.
	 *
	 * The one fact a sha cannot carry: `38eaf6c7e` and `38eaf6c7e` plus an uncommitted row are the same
	 * commit and were not the same test, which is how #1280's gate went green and landed red (card
	 * #1320). Absent means the tree was clean **or** that git would not say — the two are one fact here,
	 * because a read that failed refuses nothing — and it is never an empty list, because the clean tree is
	 * the absence. `clean` above is the trial merge's answer and says nothing about this.
	 */
	dirty?: string[];
}

/**
 * One answer for the repository's own gate: it ran and passed, or it was skipped and why.
 *
 * `skipped` names the files the rule looks for rather than a count, because a repository that moved
 * them is telling the reader something a bare "none here" would hide.
 */
export type SizeGatesOutcome = { ran: true } | { skipped: string };

/** What a card promises before it may be executed. */
export interface Contract {
	/** What the feature is for, in one line. */
	goal: string;
	/** How a reader can tell it is done, in one line. */
	acceptance: string;
	/** What this deliberately does not do, so a reviewer does not ask for it. */
	scopeOut: string;
	/**
	 * The command that proves the acceptance, and the run its spot-check keeps.
	 *
	 * Absent only on a contract stored before the line was required: a complete contract names
	 * one, and a card that names none is refused a sign rather than taken on trust.
	 */
	verify?: string;
	/** Who approved this wording, and when. Absent until somebody who does not hold the card reads it. */
	approved?: SignRecord;
	/**
	 * What a session presented for the sign this card owes, while no pen has written it yet.
	 *
	 * It rides the contract because that is the record a sign is about — an approval names a wording,
	 * so a changed line drops the presentation by construction, exactly as {@link mergedContract}
	 * drops the approval — and a spot-check's request is cleared by the sign that answers it.
	 */
	request?: SignRequest;
}

/**
 * The reason a sign overrode its gate: one sanitized line, or the reason it cannot be one.
 *
 * The cap is the contract line's, for the same reason it exists there: the line is drawn on a
 * row and in a dialog rung, so a signer's essay would be the thing that broke the card face.
 */
export function normalizeInstruction(raw: unknown): { text: string } | FieldError {
	if (typeof raw !== "string") return { error: "override needs the one line saying why." };
	const text = sanitizeLine(raw).trim();
	if (text === "") return { error: "override needs the one line saying why." };
	if (text.length > MAX_CONTRACT) return { error: overLimit("override", text.length, MAX_CONTRACT) };
	return { text };
}

/** One contract line as stored: one sanitized line, or the reason it cannot be one. */
export function normalizeContractField(field: ContractField, raw: unknown): { text: string } | FieldError {
	if (typeof raw !== "string") return { error: `${field} is required.` };
	const text = sanitizeLine(raw).trim();
	if (text === "") return { error: `${field} is required.` };
	if (text.length > MAX_CONTRACT) return { error: overLimit(field, text.length, MAX_CONTRACT) };
	return { text };
}

/** The lines a contract still needs, in {@link CONTRACT_LINES} order. */
export function missingContractFields(contract: Contract | undefined): ContractField[] {
	if (contract === undefined) return [...CONTRACT_LINES];
	// A card file is somebody's to hand-edit, so a line can be absent rather than empty: what the
	// record holds is `unknown`, and a missing key is a line the contract still owes.
	return CONTRACT_LINES.filter((field) => {
		const value: unknown = contract[field];
		return typeof value !== "string" || value.trim() === "";
	});
}

/** Whether a contract is complete enough to be approved. */
export function contractComplete(contract: Contract | undefined): boolean {
	return missingContractFields(contract).length === 0;
}

/** Whether a contract has been approved, by anybody at all. */
export function contractApproved(contract: Contract | undefined): boolean {
	return contract?.approved !== undefined;
}

/**
 * The contract with `changed` applied, keeping the sign it was handed.
 *
 * A changed line is not this function's to judge: the sign's evidence is a digest over the
 * promise and the plan's text, so an edit that changes what the signer read stops speaking by
 * arithmetic, and one that restores the same words speaks again. The re-record that used to wipe
 * the approval by construction charged a person a second `/board sign` for a question the record
 * could answer (#1326).
 */
export function mergedContract(
	contract: Contract | undefined,
	changed: Partial<Record<ContractField, string>>,
): Contract {
	const verify = changed.verify ?? contract?.verify;
	return {
		goal: changed.goal ?? contract?.goal ?? "",
		acceptance: changed.acceptance ?? contract?.acceptance ?? "",
		scopeOut: changed.scopeOut ?? contract?.scopeOut ?? "",
		// A contract that never stated the fourth line keeps it absent rather than gaining an empty
		// one: the two are one fact to the gate, and only one of them is what the file held.
		...(verify === undefined || verify === "" ? {} : { verify }),
		...(contract?.approved === undefined ? {} : { approved: contract.approved }),
	};
}

/**
 * Whether `value` is a recorded run: a command, a whole exit code, a whole moment, and a tree that
 * is a string when it is there.
 *
 * The exit code is kept as it ran rather than required to be zero — a file may hold the run that
 * failed, and the gate is what refuses it — so this checks the shape and not the verdict. `checkout`
 * is the one shape with a value of its own: `true` is the fact and `false` is a spelling of the
 * absence, so a record says which tree it was or says nothing. `sizeGates` is absent on signs written
 * before the gate recorded one, and one of its two shapes when it is there.
 */
export function isVerification(value: unknown): value is Verification {
	if (typeof value !== "object" || value === null) return false;
	const run = value as Record<string, unknown>;
	if (typeof run.cmd !== "string" || run.cmd.trim() === "") return false;
	if (typeof run.exit !== "number" || !Number.isInteger(run.exit)) return false;
	if (typeof run.at !== "number" || !Number.isInteger(run.at)) return false;
	if (!optionalText(run.root)) return false;
	if (!optionalText(run.branch)) return false;
	if (!optionalText(run.subject)) return false;
	if (run.checkout !== undefined && run.checkout !== true) return false;
	if (run.sizeGates !== undefined && !isSizeGatesOutcome(run.sizeGates)) return false;
	if (!optionalText(run.tree)) return false;
	if (run.dirty !== undefined && !isDirtyPaths(run.dirty)) return false;
	if (run.behind !== undefined && !isBehind(run.behind)) return false;
	if (run.gate !== undefined && !isGateOutcome(run.gate)) return false;
	if (run.reused !== undefined && !isCitation(run.reused)) return false;
	// A clean answer is about the two trees `behind` names: without it the boolean has no subject, so a
	// record carrying one is this build's own mistake and not an older sign. Absent when git could not
	// answer, which is why the field itself is optional.
	if (run.clean !== undefined) {
		if (typeof run.clean !== "boolean") return false;
		if (run.behind === undefined) return false;
	}
	return optionalText(run.sha);
}

/**
 * The base a sign was behind: a ref git named and its tip, both non-empty.
 *
 * A file somebody can edit is the reason this is checked rather than read: a `behind` with a number
 * for a branch or no `sha` at all is a record this build wrote wrong, not a sign from an older one,
 * so it is refused with the rest of the sign instead of read as an absence.
 */
/**
 * The diagnosis a red check earned: the gate's command and an exit code, both whole.
 *
 * A file somebody can edit is why this is checked rather than read — a `gate` with no command, or an
 * exit that is not a number, is a record this build wrote wrong rather than a diagnosis anybody made.
 */
function isGateOutcome(value: unknown): boolean {
	if (typeof value !== "object" || value === null) return false;
	const gate = value as Record<string, unknown>;
	return typeof gate.cmd === "string" && gate.cmd.trim() !== "" && typeof gate.exit === "number" && Number.isInteger(gate.exit);
}

/** The card a reuse cites: an id, non-empty, and nothing else. */
function isCitation(value: unknown): boolean {
	if (typeof value !== "object" || value === null) return false;
	const citation = value as Record<string, unknown>;
	return typeof citation.card === "string" && citation.card.trim() !== "";
}

function isBehind(value: unknown): boolean {
	if (typeof value !== "object" || value === null) return false;
	const behind = value as Record<string, unknown>;
	return typeof behind.base === "string" && behind.base !== "" && typeof behind.sha === "string" && behind.sha !== "";
}

/**
 * The uncommitted paths a sign recorded: at least one, and each a non-empty line.
 *
 * An empty list is not a clean tree — the clean tree is the absence — so a record carrying one is this
 * build's own mistake, refused with the rest of the sign rather than read as "nothing to see".
 */
function isDirtyPaths(value: unknown): boolean {
	if (!Array.isArray(value) || value.length === 0) return false;
	return value.every((path) => typeof path === "string" && path.trim() !== "");
}

/**
 * The gate's one record: `ran` is the fact and nothing else, `skipped` the reason as a whole line.
 *
 * Both at once is not a state a call can produce, so a hand-edited file saying both is refused with
 * the rest of the record rather than read as whichever the reader happens to check first.
 */
function isSizeGatesOutcome(value: unknown): boolean {
	if (typeof value !== "object" || value === null) return false;
	const gates = value as Record<string, unknown>;
	if (gates.ran !== undefined) return gates.ran === true && gates.skipped === undefined;
	return typeof gates.skipped === "string" && gates.skipped !== "";
}

/**
 * The reviewed tree a landing was handed, recorded on the card before the merge it may not survive.
 *
 * `landed` names the merge that carried the work, and it cannot be written before that merge exists.
 * This is the other half, and the one a dead process must not take with it: the commit the seat's
 * landing was handed and the branch the spot-check read it on, so a close with no sign left can still
 * resolve the merge the chain declares. `sha` is the reviewed commit, never a merge (#1161).
 */
export interface CardLanding {
	/** The reviewed commit: the tree the presentation's run proved. */
	sha: string;
	/** The branch that tree was checked out on, as the presentation recorded it. */
	branch: string;
	/**
	 * The merge subject the landing was handed, when the presentation signed one.
	 *
	 * Optional because a card can be in `execute` with an older sign: the landing then refuses with a
	 * re-present rather than recording words nobody signed.
	 */
	subject?: string;
	/** When the landing took the record, on the board's clock. */
	at: number;
}

/** Whether `value` is a landing record: a commit, the branch it was read on, and a whole moment. */
export function isCardLanding(value: unknown): value is CardLanding {
	if (typeof value !== "object" || value === null) return false;
	const record = value as Record<string, unknown>;
	if (typeof record.sha !== "string" || !/^[0-9a-f]{7,40}$/.test(record.sha)) return false;
	if (typeof record.branch !== "string" || record.branch.trim() === "" || record.branch.includes("\n")) {
		return false;
	}
	if (!optionalText(record.subject)) return false;
	return typeof record.at === "number" && Number.isInteger(record.at);
}

/** A string a record carries, or nothing: absent is fine, empty and non-text are not. */
function optionalText(value: unknown): boolean {
	return value === undefined || (typeof value === "string" && value !== "");
}

/**
 * A handoff, and whether the bus took its message.
 *
 * `told` means the bus wrote the message, not that its owner read it: mail is pruned after a day, so
 * this record can only answer for the moment of the handoff.
 *
 * **No verb writes one since #1133.** A hand offers a card and never makes a peer its owner, so the
 * reader here is for a card a build before that one wrote: `isOwner` still accepts the record, and a
 * row still prints `not told` beside it, rather than refusing a file the board already holds.
 */
export interface Handoff {
	/** When the handoff was recorded. */
	at: number;
	/** When the bus settled the message it carried; absent while it never did. */
	told?: { at: number };
	/**
	 * The bus could not name the session this handoff was written for, so the owner has no id.
	 *
	 * It withdraws authority, never addressability: `holds` refuses a label match against this owner,
	 * while the announce path still sends to the label it carries. A reader that took "unresolved"
	 * for "unreachable" would look for a bug that is not there.
	 */
	unresolved?: true;
}

/** Whether `value` is a handoff this build wrote: a stamp, and a settled message or none. */
export function isHandoff(value: unknown): value is Handoff {
	if (typeof value !== "object" || value === null) return false;
	const { at, told, unresolved } = value as Record<string, unknown>;
	return (
		typeof at === "number" &&
		Number.isInteger(at) &&
		(told === undefined || isTold(told)) &&
		(unresolved === undefined || unresolved === true)
	);
}

/**
 * When a handoff's or a sign's message was settled, as the record stores it.
 *
 * Exported because `card.ts` validates an owner's handoff with it: the two records carry the same
 * fact in the same shape, and a second copy of this check is how they drift.
 */
export function isTold(value: unknown): value is { at: number } {
	if (typeof value !== "object" || value === null) return false;
	const told = value as Record<string, unknown>;
	return typeof told.at === "number" && Number.isInteger(told.at);
}

/**
 * Whether `value` is a contract this build can read.
 *
 * Shape, not completeness: the three keys are strings within the cap, and a line may be empty,
 * because a contract is written a field at a time — `missingContractFields` and `contractComplete`
 * are where "written yet" is asked, and `approve` asks them before it signs. What is refused here is
 * a record this build cannot trust: a key that is missing (a hand edit — the writer always states all
 * three), a line that is not a string, one past the cap, or an `approved` that is not a sign. The
 * fourth line is deliberately not one of the required keys: a contract stored before `verify` was
 * required has none, and it must still read as the contract it is.
 */
export function isContract(value: unknown): value is Contract {
	if (typeof value !== "object" || value === null) return false;
	const contract = value as Record<string, unknown>;
	for (const field of CONTRACT_FIELDS) {
		const line = contract[field];
		if (typeof line !== "string" || line.length > MAX_CONTRACT) return false;
	}
	if (contract.verify !== undefined) {
		const line = contract.verify;
		if (typeof line !== "string" || line.length > MAX_CONTRACT) return false;
	}
	return (
		(contract.approved === undefined || isSign(contract.approved)) &&
		(contract.request === undefined || isSignRequest(contract.request))
	);
}

// --- The two gates, as words -------------------------------------------------

/** The words one sign is refused with, wherever the refusal is written. */
export interface SignWords {
	/** What a holder that cannot sign is told: the card is its own, and the pen is somebody else's. */
	readonly holder: string;
	/** What a move gate says when nobody has signed: the ask, and both hands that can answer it. */
	readonly missing: (id: string) => string;
	/** What the card's owner reads when the sign lands: who signed, and the move it unlocked. */
	readonly signed: (card: Pick<Card, "id" | "title" | "review">, by: string) => string;
}

/** The rows a card can record as settled: the two signs. */
export type NoticeField = SignKind;

/** One owed notice's told half: read it off the card, or write the moment it landed. */
export interface ToldField {
	read: (card: Card) => { at: number } | undefined;
	patch: (card: Card, at: number) => Partial<Card>;
}

/** The two owed notices. Field, read and write are one fact, so `announced` has no switch. */
export const TELL_FIELDS: Record<NoticeField, ToldField> = {
	approve: {
		read: (card) => card.contract?.approved?.told,
		patch: (card, at) => ({
			contract: { ...card.contract, approved: { ...card.contract?.approved, told: { at } } } as Card["contract"],
		}),
	},
	review: {
		read: (card) => card.review?.told,
		patch: (card, at) => ({ review: { ...card.review, told: { at } } }) as Partial<Card>,
	},
};

export const SIGN_WORDS: Record<SignKind, SignWords> = {
	approve: {
		holder: "Its contract is signed by somebody who does not hold it.",
		missing: (id) =>
			`#${id} is in plan; its contract is not approved yet. \`card\` action \`present\` asks, and the pen signs it: \`/board sign ${id}\`, or \`card sign ${id}\` on a \`lead\` board.`,
		signed: (card, by) =>
			`Signature: #${card.id} "${card.title}" — its contract is approved by ${by}.\n` +
			`Next: \`execute\` is open — \`card\` action \`advance\` while the lane has room. \`done\` still needs a spot-check.`,
	},
	review: {
		holder: "A card is spot-checked by somebody who does not hold it.",
		missing: (id) =>
			`#${id} has no spot-check recorded: \`card\` action \`present\` presents the run, and the pen signs it: \`/board sign ${id}\`, or \`card sign ${id}\` on a \`lead\` board.`,
		// Two signs, two announcements: a spot-check opens the last move, while one made by
		// instruction is already the close, so telling its owner that `done` is open would send it
		// after a move its card made before the sign existed.
		signed: (card, by) => {
			const why = card.review?.byInstruction;
			if (why !== undefined) {
				return (
					`Signature: #${card.id} "${card.title}" — closed by instruction, signed by ${by}: ${why}.\n` +
					`Next: nothing is open — the card is already done, and its record says how it was closed.`
				);
			}
			return (
				`Signature: #${card.id} "${card.title}" — spot-checked by ${by}.\n` +
				`Next: the seat lands it — \`card\` action \`land\` merges the reviewed branch, publishes it, and closes the card.`
			);
		},
	},
};

/**
 * Who signs, in the words a surface prints when it names the hand and not the call.
 *
 * `signNext` below is the terminal's sentence and names the call as well, because a reader there can
 * type it; a browser row can type nothing (the page is a view), so its clause is the hand alone. One
 * table, because both read `penHand`, and two wordings of "who signs" is how the five surfaces naming
 * it drifted apart before.
 */
export const HAND_WORDS: Readonly<Record<PenHand, string>> = {
	person: "a person",
	seat: "the seat",
	unheld: "no seat held",
};

/** {@link HAND_WORDS} as the browser receives it: the page's rows name the hand they wait on. */
export const HAND_WORDS_JS = JSON.stringify(HAND_WORDS);

/**
 * What a presentation's next line says: the hand that signs now, and the call it names.
 *
 * `penHand`'s three answers, because a presentation is asked on every board and the answer is not
 * the same sentence on two of them: a `person` board sends the reader to a keyboard, a `lead` board
 * to this session's own verb, and a `lead` board whose seat nobody holds to the seat first — naming
 * `board.authority` there would send a session to a setting that already says `lead`.
 */
export function signNext(id: string, hand: PenHand): string {
	if (hand === "seat") return `the seat signs it: \`card sign ${id}\``;
	if (hand === "unheld") {
		return `the seat signs it, and this session holds none: \`/lead take\` at a keyboard, or \`/board sign ${id}\``;
	}
	return `a person signs it: \`/board sign ${id}\``;
}
