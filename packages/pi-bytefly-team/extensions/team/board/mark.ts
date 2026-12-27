/**
 * The markers on a card: its kind, its priority, and whether it breaks an existing user.
 *
 * The kind answers what the card changes about the package — the question a changelog line
 * answers — and the breaking marker says whether an existing user must act, which cuts across
 * every kind rather than naming one. The priority is how urgent the feature is. The three are
 * absent on most records and none has a default: a card nobody classified draws no label
 * instead of wearing a guess, and an absent priority reads as ordinary.
 *
 * Its own module because the record's shape and caps are one job and the markers' tables and
 * normalizers are another; `card.ts` imports the types and holds the fields. Value-only, like
 * the record: no I/O, no state.
 */

import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { Card, FieldError } from "./card.ts";

/**
 * The kinds of work a card can be, each named by what it delivers.
 *
 * A type is not a stage and not an urgency: a feature adds, changes, or removes something
 * a user sees; a bug makes the package do what it said; a refactor leaves the outcome
 * alone; docs, tests, and chores touch only what explains, proves, or ships it. The list is
 * closed, so an unclassifiable card is refused a word rather than given one nobody can act
 * on, and short, so two readers classify one card the same way.
 */
export const CARD_TYPES = ["feature", "bug", "refactor", "docs", "test", "chore"] as const;

/** One kind a card can be. */
export type CardType = (typeof CARD_TYPES)[number];

/**
 * The type as stored: one of {@link CARD_TYPES}, or the reason it cannot be.
 *
 * An absent type is the absence itself rather than a default, because a default would make
 * every unclassified card read as a feature and put a word on the face nobody wrote.
 */
export function normalizeType(raw: unknown): { type?: CardType } | FieldError {
	if (raw === undefined) return {};
	const allowed = CARD_TYPES.join(", ");
	if (typeof raw !== "string") return { error: `type must be one of ${allowed}.` };
	const type = sanitizeLine(raw).trim().toLowerCase();
	if (type === "") return {};
	const known = CARD_TYPES.find((entry) => entry === type);
	return known === undefined ? { error: `type must be one of ${allowed}.` } : { type: known };
}

/** The breaking marker as stored: true, false, or the reason it cannot be. */
export function normalizeBreaking(raw: unknown): { breaking: boolean } | FieldError {
	if (raw === undefined) return { breaking: false };
	if (typeof raw !== "boolean") return { error: "breaking must be true or false." };
	return { breaking: raw };
}

/** Whether the card is a breaking change, with the absent marker read as its meaning. */
export function breakingOf(card: { breaking?: boolean }): boolean {
	return card.breaking === true;
}

/** The priorities a card may carry, most urgent first — the order a lane sorts by. */
export const PRIORITIES = ["high", "normal", "low"] as const;

/** One priority a card can carry. */
export type Priority = (typeof PRIORITIES)[number];

/** What an absent priority means: a card is ordinary until somebody says otherwise. */
export const DEFAULT_PRIORITY: Priority = "normal";

/**
 * The priority as stored: one of {@link PRIORITIES}, or the reason it cannot be.
 *
 * Anything absent is `normal`, so `add` needs no default of its own and an older
 * card file reads as the ordinary feature it was.
 */
export function normalizePriority(raw: unknown): { priority: Priority } | FieldError {
	const allowed = PRIORITIES.join(", ");
	if (raw === undefined) return { priority: DEFAULT_PRIORITY };
	if (typeof raw !== "string") return { error: `priority must be one of ${allowed}.` };
	const priority = sanitizeLine(raw).trim().toLowerCase();
	const known = PRIORITIES.find((entry) => entry === priority);
	return known === undefined ? { error: `priority must be one of ${allowed}.` } : { priority: known };
}

/** A card's priority, with the absent field read as its meaning. */
export function priorityOf(card: Card): Priority {
	return card.priority ?? DEFAULT_PRIORITY;
}

/** Where a card's priority sits in {@link PRIORITIES}: the lane sort's first key after the lane. */
export function priorityRank(card: Card): number {
	return PRIORITIES.indexOf(priorityOf(card));
}

/**
 * A card file the reader refused, and why.
 *
 * The lanes skip these, so without this the board reads as if they were never there:
 * "nobody has planned anything" instead of "this build cannot read your work".
 */
export interface Skip {
	/** The file name, e.g. `0042.json`. */
	file: string;
	/** The id the file name spells, when it spells one, so a caller can match a refusal. */
	id?: string;
	/** What is wrong, phrased for a reader: `bad JSON`, `version 2`. */
	why: string;
}
