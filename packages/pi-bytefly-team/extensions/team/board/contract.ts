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

import { overLimit } from "@gavin-hu/pi-bytefly/lib/base/copy.ts";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { optionalText } from "./verification.ts";
/**
 * The run a sign records moved to the floor of the record's modules.
 *
 * `contract.ts` keeps the promise; the run it is proved by is a sign's field, and it lives in
 * `verification.ts` — which imports none of the four record modules — so that this module and `sign.ts`
 * stop guarding each other's shapes in both directions. Both doors stay open by re-export, because
 * every reader outside `lib/record/board` imports the run from here.
 */
export type { SizeGatesOutcome, Verification } from "./verification.ts";
export { isVerification } from "./verification.ts";
import type {
	BoardAuthority,
	Card,
	CardLanding,
	Contract,
	ContractDelegation,
	ContractDelegationField,
	ContractField,
	ContractRule,
	ContractWrite,
	FieldError,
	Handoff,
	PenHand,
	SignKind,
	SignRecord,
	TeamContractConfig,
} from "./types.ts";

export type {
	Actor,
	CardLanding,
	Contract,
	ContractDelegation,
	ContractDelegationField,
	ContractField,
	ContractRule,
	ContractWrite,
	Handoff,
	SeatStanding,
} from "./types.ts";

// The ask and the grant are the card's records, so they are the floor's beside the sign they are about
import { isSign, isSignRequest, isTold, MAX_CONTRACT } from "./sign.ts";

/**
 * The three facts a sign owns, re-exported from where they now live.
 *
 * `MAX_CONTRACT` bounds a line of this module's records and `normalizeInstruction` cleans a sign's
 * override; `isTold` guards a moment both an owner's handoff and a sign carry. They sit in `sign.ts`
 * — the shape they check — and this module reads them from there, so the two stop guarding each
 * other's fields in both directions. The re-export keeps every reader outside `lib/record/board` on the
 * import it already had.
 */
export { isTold, MAX_CONTRACT, normalizeInstruction } from "./sign.ts";

/**
 * The keys every contract file states, in the order a reader names them.
 *
 * Apart from {@link CONTRACT_LINES} because this list is a *shape*: `isContract` requires each
 * key, and a contract written before `verify` existed has no fourth key to require.
 */
const CONTRACT_FIELDS = ["goal", "acceptance", "scopeOut"] as const;

/** Every line a complete contract states, in the order a refusal names them. */
export const CONTRACT_LINES = [...CONTRACT_FIELDS, "verify"] as const;

/** The four delegation fields a contract may record beside its promise. */
export const DELEGATION_FIELDS = ["authority", "deps", "tests", "paths"] as const;

/**
 * What a printer says for a line the contract still owes.
 *
 * One word, in one place, because two surfaces print a contract and they must not invent a
 * phrase each. It is the word `reason.ts` already speaks in the card's next step — "no contract yet
 * — missing acceptance, scopeOut" — so a reader who sees the transcript's line and the page's
 * reason line is reading the same fact, not two spellings of it.
 */
export const CONTRACT_LINE_OWED = "missing";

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
export function mergedContract(contract: Contract | undefined, changed: ContractWrite): Contract {
	const verify = changed.verify ?? contract?.verify;
	const authority = changed.authority ?? contract?.authority;
	const deps = changed.deps ?? contract?.deps;
	const tests = changed.tests ?? contract?.tests;
	const paths = changed.paths ?? contract?.paths;
	// A contract stored before the waiver left may still state it, and the sign digest covers it:
	// carrying the old word forward keeps that approval speaking while no new write materializes it.
	const legacyWaiver = (contract as Record<string, unknown> | undefined)?.waiver;
	return {
		goal: changed.goal ?? contract?.goal ?? "",
		acceptance: changed.acceptance ?? contract?.acceptance ?? "",
		scopeOut: changed.scopeOut ?? contract?.scopeOut ?? "",
		// A contract that never stated the fourth line keeps it absent rather than gaining an empty
		// one: the two are one fact to the gate, and only one of them is what the file held.
		...(verify === undefined || verify === "" ? {} : { verify }),
		...(authority === undefined ? {} : { authority }),
		...(deps === undefined ? {} : { deps }),
		...(tests === undefined ? {} : { tests }),
		...(paths === undefined ? {} : { paths }),
		...(typeof legacyWaiver === "string" ? { waiver: legacyWaiver } : {}),
		...(contract?.approved === undefined ? {} : { approved: contract.approved }),
	} as Contract;
}

/** One contract's delegation word, normalized to the safe default when it is not a word this build knows. */
export function normalizeContractAuthority(raw: unknown): BoardAuthority {
	return raw === "lead" ? "lead" : "person";
}

/** One contract rule word, normalized to closed when it is not a word this build knows. */
export function normalizeContractRule(raw: unknown): ContractRule {
	return raw === "open" || raw === "lead" || raw === "closed" ? raw : "closed";
}

/** The board's ceilings and defaults a contract write materializes delegation from. */
export interface DelegationBoard {
	authority: BoardAuthority;
	contract: TeamContractConfig;
}

/**
 * The four delegation fields one contract write records: a stated word is normalized and clamped under
 * the board's ceiling, an absent one keeps the card's value or takes the board's default.
 */
export function delegationFor(
	contract: Contract | undefined,
	board: DelegationBoard,
	raw: Partial<Record<ContractDelegationField, unknown>>,
): Required<ContractDelegation> {
	const requestedAuthority =
		raw.authority === undefined ? contract?.authority : normalizeContractAuthority(raw.authority);
	const authority = board.authority === "person" || requestedAuthority === "person" ? "person" : board.authority;
	return {
		authority,
		deps: raw.deps === undefined ? (contract?.deps ?? board.contract.deps) : normalizeContractRule(raw.deps),
		tests: raw.tests === undefined ? (contract?.tests ?? board.contract.tests) : normalizeContractRule(raw.tests),
		paths: raw.paths === undefined ? (contract?.paths ?? board.contract.paths) : normalizeContractRule(raw.paths),
	};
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
	if (contract.authority !== undefined && contract.authority !== "person" && contract.authority !== "lead")
		return false;
	for (const field of ["deps", "tests", "paths"] as const) {
		const rule = contract[field];
		if (rule !== undefined && rule !== "open" && rule !== "lead" && rule !== "closed") return false;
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
			`#${id} is in plan; its contract is not approved yet. \`card\` action \`present\` asks, and the pen signs it: \`/board sign ${id}\`, or \`card approve ${id}\` on a \`lead\` board.`,
		signed: (card, by) =>
			`Signature: #${card.id} "${card.title}" — its contract is approved by ${by}.\n` +
			`Next: the approval opens \`execute\`; \`card\` action \`present\` asks the spot-check, the pen signs, and only the seat lands \`done\` (\`/board land ${card.id}\` at a keyboard).`,
	},
	review: {
		holder: "A card is spot-checked by somebody who does not hold it.",
		missing: (id) =>
			`#${id} has no spot-check recorded: \`card\` action \`present\` presents the run, and the pen signs it: \`/board sign ${id}\`, or \`card review ${id}\` on a \`lead\` board (after a fresh \`card verify\`).`,
		// Two signs, two announcements: a spot-check opens the last move, while one made by
		// instruction is already the close, so telling its owner that `done` is open would send it
		// after a move its card made before the sign existed.
		signed: (card, by) =>
			`Signature: #${card.id} "${card.title}" — spot-checked by ${by}.\n` +
			`Next: the pen lands it, and its holder does not — do not call \`card\` action \`land\`; \`/board land ${card.id}\` at a keyboard, or \`card\` action \`land\` from the seat when a seat holds the board, merges the reviewed branch, publishes it, and closes the card.`,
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
 * `pen.who` there would send a session to a setting that already says `lead`. A review also names the
 * independent reviewer hand, which `sign` distinguishes from an approval's pen-only gate.
 */
export function signNext(id: string, hand: PenHand, sign?: SignKind): string {
	const verb = sign === "review" ? "review" : "approve";
	const pen =
		hand === "seat"
			? `the seat signs it: \`card ${verb} ${id}\``
			: hand === "unheld"
				? `the seat signs it, and this session holds none: \`/lead take\` at a keyboard, or \`/board sign ${id}\``
				: `a person signs it: \`/board sign ${id}\``;
	return sign === "review"
		? `${pen} · or an independent session as reviewer: \`card verify ${id} root <path>\`, then \`card review ${id}\``
		: pen;
}
