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
 * changed line is an unapproved one, and every write here drops the sign. A {@link Sign}
 * records who read it and when, which is all a file can say about a person — and a {@link Landing}
 * records the merge that sign became, because a review is evidence about a tree and a card that
 * cannot say which merge carried it leaves the next reader guessing.
 *
 * Value-only: the field caps, the boundary the model's arguments pass, and the shapes
 * `isCard` validates. No I/O, no clock, and no card — a caller that has one reads
 * `card.contract`.
 */

import { overLimit, sanitizeLine } from "../format.ts";
import type { Card } from "./card.ts";
import type { Landing } from "./card.ts";

/** The lead's team name: the label a signature has to carry, and the identity a card file records. */

export type Lead = string;

// The ask and the grant are `signs.ts`'s, because a presentation is; this module validates the record
export type { Delegation, SignRequest } from "../workflow/signs.ts";
import { type Delegation, isSignRequest, type SignRequest } from "../workflow/signs.ts";

/** Who is attempting an operation: a session when it has one, and the label it is addressed by. */
export interface Actor {
	id?: string;
	label: string;
	/**
	 * Whether this session holds the board's seat.
	 *
	 * The seat is lead mode (`lib/mode-state.ts`), and `who()` is where it is composed, because
	 * that is the one place a session's own answer is built and the one place holding the context a
	 * mode read needs. It is a *fact*, not a permission: `leadAuthority` (`lead.ts`) is what reads
	 * it, for the two doors a lead has without holding the card — `mayMove`'s `plan → execute` and
	 * `mayTakeBack`'s reclaim — and the sign gates do not, because a sign is the person's act.
	 */
	seat?: boolean;
}

/**
 * The keys every contract file states, in the order a reader names them.
 *
 * Apart from {@link CONTRACT_LINES} because this list is a *shape*: `isContract` requires each
 * key, and a contract written before `verify` existed has no fourth key to require.
 */
export const CONTRACT_FIELDS = ["goal", "acceptance", "scopeOut"] as const;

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

/** Who read something and when: an approval of a contract, or a spot-check of finished work. */
export interface Sign {
	/** Who signed, as the file records it: the session's label, or the lead's name for the person. */
	by: string;
	/** When it signed. */
	at: number;
	/**
	 * `true` when the person at the keyboard signed, rather than a session.
	 *
	 * The name and the mark together are the identity a repeated sign is compared against:
	 * the person signs as the lead's name, so without this a session wearing that label would
	 * read back as the same signer.
	 */
	person?: true;
	/**
	 * Who lent this session the pen, and when, on a sign written under a delegation.
	 *
	 * A granted pen and the person's own keystroke are never the same record: a delegation names one
	 * session, one card and one sign, and the sign it authorised carries this so a reader can tell
	 * the two apart afterwards. Absent on every sign a person wrote, and on every sign written
	 * before delegations existed.
	 */
	delegated?: { by: string; at: number };
	/**
	 * The one line saying why the gate was overridden, in the signer's words, and absent when it
	 * was not: a sign that carries this is a close made by instruction, and a reader says so.
	 */
	byInstruction?: string;
	/**
	 * When the sign's message to the card's owner was settled, and absent while it is still owed.
	 *
	 * Settled means the bus took the message, or there was no owner to tell: a send that failed
	 * leaves this absent, which is what makes a repeat sign the way it is ever re-sent. A sign
	 * written before this field existed carries none either, so a reader says "not told" only
	 * where that could still change — a gate that is open.
	 */
	told?: { at: number };
	/**
	 * What the signer's own call ran, when the contract named a command: the acceptance is a
	 * fact about a run, so the file keeps the command, its exit, when it finished, and the commit
	 * the board was on. A source that is not a run (`byInstruction`) carries none.
	 */
	verified?: Verification;
}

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
	 * What the repository's size gates answered before this run, when the sign got that far (#481).
	 *
	 * The gates belong to a repository — two suites under `test/`, run with `bun` — so a sign in a
	 * repository without them records a skip rather than a silence: a reader cannot ask a card why
	 * nothing ran, and the next person to meet a green sign should be able to tell "they held" from
	 * "they were not there". Absent on signs written before this was recorded.
	 */
	sizeGates?: SizeGatesOutcome;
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
	approved?: Sign;
	/**
	 * The one pen a person has lent this card, while it lasts: one session, one card, one sign.
	 *
	 * It rides the contract for the reason the request does — a changed line drops both by
	 * construction, so a wording nobody read cannot keep a pen — and the sign that spends it clears it
	 * in the same write. There is no second file: the card is already locked, replicated and read under
	 * one rule, and a grant is a fact about this card.
	 */
	delegation?: Delegation;
	/**
	 * What a session presented for the sign this card owes, while no pen has written it yet.
	 *
	 * It rides the contract because that is the record a sign is about — an approval names a wording,
	 * so a changed line drops the presentation by construction, exactly as {@link mergedContract}
	 * drops the approval — and a spot-check's request is cleared by the sign that answers it.
	 */
	request?: SignRequest;
}

/** A rejected field, phrased for the model: what was wrong, not that something was. */
export type FieldError = { error: string };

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
 * The contract with `changed` applied, and no approval on it.
 *
 * A changed line is an unapproved one: the sign names a wording, so keeping it across an
 * edit would let a session approve one contract and execute another. A caller that changed
 * nothing does not call this.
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
	};
}

/**
 * Whether `value` is a sign this build can trust: a name, a whole moment, and a reason that is
 * already the line {@link normalizeInstruction} would write.
 *
 * The reason is checked against the normalizer rather than by a second rule, so a hand-edited
 * `byInstruction` cannot read back as a sign while the write path would have refused it.
 */
/**
 * Whether `value` is a delegation a sign may carry: who lent the pen, and a whole moment.
 *
 * The name is required because a sign that cannot say whose authority it used reads as a session's
 * own, and a moment is a moment for the reason every one on this record is.
 */
function isDelegated(value: unknown): boolean {
	if (typeof value !== "object" || value === null) return false;
	const lent = value as Record<string, unknown>;
	return typeof lent.by === "string" && lent.by !== "" && typeof lent.at === "number" && Number.isInteger(lent.at);
}

export function isSign(value: unknown): value is Sign {
	if (typeof value !== "object" || value === null) return false;
	const sign = value as Record<string, unknown>;
	if (typeof sign.by !== "string" || sign.by === "" || typeof sign.at !== "number" || !Number.isInteger(sign.at)) {
		return false;
	}
	if (sign.person !== undefined && sign.person !== true) return false;
	if (sign.delegated !== undefined && !isDelegated(sign.delegated)) return false;
	// A malformed announcement would read as "still owed" for the rest of the card's life, so it is
	// refused with the rest of the record rather than tolerated.
	if (sign.told !== undefined && !isTold(sign.told)) return false;
	// A record this build cannot read is the card's, not a fact to trust: the done gate reads this
	// field, so a hand-edited run would be evidence it never was.
	if (sign.verified !== undefined && !isVerification(sign.verified)) return false;
	if (sign.byInstruction === undefined) return true;
	const reason = normalizeInstruction(sign.byInstruction);
	return !("error" in reason) && reason.text === sign.byInstruction;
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
	if (run.checkout !== undefined && run.checkout !== true) return false;
	if (run.sizeGates !== undefined && !isSizeGatesOutcome(run.sizeGates)) return false;
	if (run.behind !== undefined && !isBehind(run.behind)) return false;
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
function isBehind(value: unknown): boolean {
	if (typeof value !== "object" || value === null) return false;
	const behind = value as Record<string, unknown>;
	return typeof behind.base === "string" && behind.base !== "" && typeof behind.sha === "string" && behind.sha !== "";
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

/** A string a record carries, or nothing: absent is fine, empty and non-text are not. */
function optionalText(value: unknown): boolean {
	return value === undefined || (typeof value === "string" && value !== "");
}

/**
 * A handoff, and whether the bus took its message.
 *
 * `told` means the bus wrote the message, not that its owner read it: mail is pruned after a day, so
 * this record can only answer for the moment of the handoff.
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

/**
 * The lead as a sentence names it: the team's word, or the key that would name one — never an
 * empty parenthesis, which reads as a bug rather than as a setting to fix.
 */
export function leadName(lead: Lead): string {
	return lead === "" ? "`team.lead`" : lead;
}

/**
 * How a session asks the lead for a sign: a message, which waits in the inbox and starts no turn.
 * With no lead named there is nobody to ask, so the sentence names the setting.
 */
export function askLead(lead: Lead): string {
	return lead === "" ? "set `team.lead` in `bytefly.json`" : `ask ${lead} with \`session send\``;
}

/** The words one sign is refused with, wherever the refusal is written. */
export interface SignWords {
	/** What a session with no pen of its own is told: the keyboard, and the word that lends it one. */
	readonly notSigner: (id: string, actor: Pick<Actor, "label">, lead: Lead) => string;
	/** What a holder that cannot sign is told. */
	readonly holder: string;
	/** What a holder that carries the lead's label has to do first. */
	readonly release: string;
	/** What the move gate says when nobody has signed: the way out, naming the lead. */
	readonly missing: (id: string, lead: Lead) => string;
	/** What the card's owner reads when the sign lands: who signed, and the move it unlocked. */
	readonly signed: (card: Pick<Card, "id" | "title" | "review">, by: string) => string;
}

/** The two words a gate is signed with, as `lead.ts`'s `Sign` names them. */
type SignKind = "approve" | "review";

/** The rows a card can record as settled: the handoff, and the two signs. */
export type NoticeField = "assign" | SignKind;

/** One owed notice's told half: read it off the card, or write the moment it landed. */
export interface ToldField {
	read: (card: Card) => { at: number } | undefined;
	patch: (card: Card, at: number) => Partial<Card>;
}

/** The three owed notices. Field, read and write are one fact, so `announced` has no switch. */
export const TELL_FIELDS: Record<NoticeField, ToldField> = {
	assign: {
		read: (card) => card.owner?.handoff?.told,
		patch: (card, at) => {
			const handoff = card.owner?.handoff;
			return card.owner === undefined || handoff === undefined
				? {}
				: { owner: { ...card.owner, handoff: { ...handoff, told: { at } } } };
		},
	},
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
		notSigner: (id, actor, lead) =>
			`#${id}'s contract is a person's to sign: \`/board approve ${id}\` at the keyboard, or \`/board delegate ${id}\` lends ${actor.label} the pen. The sign records ${lead === "" ? "the person" : lead}.`,
		holder: "Its contract is signed by somebody who does not hold it.",
		release: "Release the card before signing it: the pen is not also the holder's.",
		missing: (id, lead) =>
			`#${id} is in plan; its contract is not approved yet. \`board\` action \`approve\` presents it, and ${lead === "" ? "the person" : lead} signs with \`/board approve ${id}\`.`,
		signed: (card, by) =>
			`Signature: #${card.id} "${card.title}" — its contract is approved by ${by}.\n` +
			`Next: \`execute\` is open — board action "move" with lane "execute", while the lane has room. \`done\` still needs a person's \`review\`.`,
	},
	review: {
		notSigner: (id, actor, lead) =>
			`#${id} is a person's to spot-check: \`/board review ${id}\` at the keyboard, or \`/board delegate ${id}\` lends ${actor.label} the pen. The sign records ${lead === "" ? "the person" : lead}.`,
		holder: "A card is spot-checked by somebody who does not hold it.",
		release: "Release the card before spot-checking it: the pen is not also the holder's.",
		missing: (id, lead) =>
			`#${id} has no spot-check recorded: \`board\` action \`review\` presents the run, and ${lead === "" ? "the person" : lead} signs with \`/board review ${id}\`.`,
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
				`Next: the lead merges the branch and pushes; then \`done\` is open — board action "move" with lane "done", and it records the merge that carried this review.`
			);
		},
	},
};
