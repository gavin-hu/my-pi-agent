/**
 * What tone a lane, a reason, and a Team decision row wear, and the words a lane and a decision wear.
 *
 * The page and the terminal each decide a colour, and before this table they decided it in
 * seven places: a lane role in the lane table, a reason class in the browser bundle, two
 * hand-written `[data-kind]` edge rules, a second `blocked` rule for the queue's why line,
 * and a transcript that painted every lane the same accent. A tone stated once is the only
 * version of that which cannot drift.
 *
 * A lane's printed words live here beside its tone for the same reason: a label, an empty word and
 * a colour are three facts about one lane, and this table is the one copy a surface reads.
 * rather than keeping a second copy.
 *
 * The words a decision row wears live here for the same reason: its pill, its rank, and its tone
 * are three facts about one kind, and the page, whose whole vocabulary is a string, has no
 * compiler to catch them drifting apart.
 *
 * A tone is a word the page's kit already names as a property (`var(--warn)`), so the page
 * wears one directly and needs no map. The terminal speaks its own vocabulary — `ok`, `warn`,
 * `bad`, `meta`, `faint` — and that bridge lives in `extensions/board/tone.ts`, because only
 * the transcript speaks it.
 *
 * The rule behind the words, so a future kind is not a guess: **warn is a person who must act
 * next** (approve, review, decide), **danger is a refusal or a loss** (blocked, gone), and
 * anything merely true of the card — waiting, offered, executing, done, noted — is muted.
 *
 * A decision's tone ranks it inside one list, which is what the queue has read since its bands
 * went: a gate the seat must sign is `warn`, a loss already suffered is `danger`, and advice —
 * a card nobody has written to, which the seat may chase or spot-check — is `dim`, drawn and not
 * emphasised. Tone is the only ranking a flat list carries, so it follows that rule and no
 * other.
 *
 * Value-only: no I/O, no clock, no card.
 */

import type { Lane } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import type { DecisionKind } from "@gavin-hu/pi-bytefly/lib/record/board/round.ts";
import type { ReasonKind } from "./reason.ts";

/**
 * The closed lists a row wears its words from, and the gate a card owes.
 *
 * The bodies live in `lib/record/board/round.ts` (#1553), because the round groups by the same kinds and
 * gates; they are re-exported so every board caller keeps one import site. What stays below is the
 * *tone* — the colour a lane, a reason and a kind wear — which is this table's own.
 */
export {
	DECISION_KINDS,
	DECISION_LABEL,
	DECISION_LABEL_JS,
	DECISION_RANK_JS,
	type DecisionKind,
} from "@gavin-hu/pi-bytefly/lib/record/board/round.ts";
export { GATES, GATE_WORD, type Gate } from "@gavin-hu/pi-bytefly/lib/record/board/round.ts";

/**
 * The colours a lane may wear: the page's kit names them as properties, and
 * `extensions/board/tone.ts` bridges them to the terminal's own roles — the two
 * vocabularies are not shared, which is what that bridge exists for.
 */
export type LaneRole = "muted" | "warn" | "accent" | "danger" | "success";

/** What one lane prints, and the colour it wears. */
export interface LaneWords {
	/** The word a head, a row, and a sentence print: one name for one lane. */
	label: string;
	/** What an empty tray says, so a lane with no work reads as a fact rather than a blank. */
	empty: string;
	/** The colour the lane's dot, its reason line, and its dialog state take. */
	role: LaneRole;
}

/**
 * The words every surface prints about a lane, keyed by the lane itself so a lane cannot arrive
 * without one. A surface prints {@link LANE_WORDS}; the rules a lane carries live in `board/lane.ts`.
 */
export const LANE_WORDS: Record<Lane, LaneWords> = {
	backlog: { label: "Backlog", empty: "the pool is empty", role: "muted" },
	plan: { label: "Plan", empty: "nothing being planned", role: "warn" },
	execute: { label: "Execute", empty: "nothing in flight", role: "accent" },
	blocked: { label: "Blocked", empty: "nothing blocked", role: "danger" },
	done: { label: "Done", empty: "nothing finished yet", role: "success" },
};

/**
 * A colour a board surface may wear.
 *
 * `dim` joins the lane roles because a Team queue row nobody has to act on yet is quieter
 * than a muted one: drawn, not emphasised.
 */
export type BoardTone = LaneRole | "dim";

/** Every tone, in the order a rule is written for one. */
export const BOARD_TONES = ["muted", "dim", "warn", "accent", "danger", "success"] as const;

/**
 * The tone a card's reason line wears, by the kind `reason.ts` reports.
 *
 * `waiting` and `ready` are here even though `reasonFor` returns neither: the page's card face
 * invents them from the two dependency fields the snapshot derives (`view/card.ts`), so the table
 * has to answer for them or that line would draw the default. Both are muted, because anything
 * merely true of the card is: a card that stopped waiting is not asking anybody for anything.
 */
export const REASON_TONE: Record<ReasonKind, BoardTone> = {
	waiting: "muted",
	ready: "muted",
	blocked: "danger",
	offered: "muted",
	shelved: "muted",
	contract: "warn",
	requested: "warn",
	approval: "warn",
	executing: "muted",
	review: "warn",
	// A waiver is a close somebody already decided: merely true of the card, never a gate.
	waived: "muted",
	done: "muted",
	note: "muted",
};

/**
 * The tone a decision's pill wears, and a danger row's sentence.
 *
 * Read down the four kinds the page's queue can file: a loss is `danger`, a gate the seat signs is
 * `warn`, and the one judgement the page makes for itself — a card with no writes — is `dim`,
 * because it is advice rather than a gate. `dim` exists for that row (see {@link BoardTone}), and
 * tone is the only ranking a flat list carries.
 */
export const DECISION_TONE: Record<DecisionKind, BoardTone> = {
	blocked: "danger",
	gone: "danger",
	untold: "warn",
	requested: "warn",
	approval: "warn",
	review: "warn",
	waiting: "dim",
	untouched: "dim",
	unplanned: "dim",
	unassigned: "dim",
};

/** {@link DECISION_TONE} as the bundle's own source, spliced in like the rank. */
export const DECISION_TONE_JS = JSON.stringify(DECISION_TONE);

/** {@link REASON_TONE} as the bundle's own source, spliced in like the rank. */
export const REASON_TONE_JS = JSON.stringify(REASON_TONE);
