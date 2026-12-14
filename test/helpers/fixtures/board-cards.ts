/**
 * Board fixtures: one card, complete.
 *
 * Every board and team suite carried its own `card()` builder, and the copies had
 * drifted on exactly what hurts a card test — which fields one set and which it left
 * off behind a cast. The shape and its version live here; a suite keeps only the
 * scenario that makes its cases read: the billing card, a numbered card, one a minute
 * old. Value-only: every call returns a fresh object, so no two tests share one.
 *
 * The result suites read one board too: the two actors, a claimed card, the rollup and the
 * width a row is drawn at live here, so `result.test.ts` and `result-rollup.test.ts` name
 * the same shape.
 */

import { type Card, CARD_VERSION } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { promiseEvidence } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { TUI_TOKENS, type TuiRole } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import type { RoundSummary } from "@gavin-hu/pi-bytefly-team/extensions/team/board/round.ts";
import type { BoardView } from "@gavin-hu/pi-bytefly-team/extensions/team/card/view.ts";

/** A card, complete, in the backlog: every field the store writes, at a neutral value. */
export function boardCard(id = "4", overrides: Partial<Card> = {}): Card {
	return {
		v: CARD_VERSION,
		id,
		title: `Card ${id}`,
		lane: "backlog",
		paths: [],
		notes: [],
		notesDropped: 0,
		rev: 1,
		createdAt: 0,
		updatedAt: 0,
		by: "billing-lead",
		...overrides,
	};
}

/**
 * A card whose contract names a command, with a title and a path so a landing's subject derives.
 *
 * The spot-check suites read the run rather than the card; what they need is a complete contract
 * and a record the subject rule can read, so the two facts live here instead of in each suite.
 */
export function verifyCard(id: string, title: string, verify: string | undefined): Card {
	return boardCard(id, {
		title,
		paths: ["extensions/team/card/verify.ts"],
		contract: { goal: "G", acceptance: "A", scopeOut: "S", ...(verify === undefined ? {} : { verify }) },
	});
}

/**
 * The billing card the store, read, and transport suites write: one path, two fixed
 * times. A suite that lists it asks about a card's facts, not about its defaults.
 */
export function billingCard(overrides: Partial<Card> = {}): Card {
	return boardCard("4", {
		title: "Billing webhook accepts orders",
		paths: ["src/billing"],
		createdAt: 1_000,
		updatedAt: 1_000,
		...overrides,
	});
}

/** A numbered card whose title carries its id, for the suites that compare several. */
export function numberedCard(id: string, overrides: Partial<Card> = {}): Card {
	return boardCard(id, { title: `feature ${id}`, createdAt: 1_000, updatedAt: 1_000, ...overrides });
}

/**
 * Numbered cards a minute old at `now`: the shape the rollup and `/team` suites show,
 * where the age keeps a card out of the untouched bucket without changing any other fact.
 */
export function minuteOldCards(now: number): (id: string, overrides?: Partial<Card>) => Card {
	return (id, overrides = {}) => numberedCard(id, { createdAt: now - 60_000, updatedAt: now - 60_000, ...overrides });
}

/** The card `id` as a page frame draws it, whichever lane it is in. */ export function drawnOf(
	view: Pick<BoardView, "lanes">,
	id: string,
): BoardView["lanes"][number]["cards"][number] | undefined {
	return view.lanes.flatMap((lane) => lane.cards).find((card) => card.id === id);
}

/** The text the model reads from a tool result, which is what a board and a team case assert on. */
export function boardResultText(result: { content: Array<{ text: string }> }): string {
	return result.content.map((block) => block.text).join("\n");
}

/** The session reading a board result, and the peer whose cards it shows. */
export const SELF: Actor = { id: "s-me", label: "billing-core" };
export const PEER: Actor = { id: "s-peer", label: "api-core" };

/** One card, as a file would carry it: claimed, because a result row shows its owner. */
export function resultCard(overrides: Partial<Card> = {}): Card {
	return boardCard("4", {
		lane: "plan",
		priority: "normal",
		owner: { label: PEER.label, id: PEER.id },
		log: [],
		createdAt: 1_000,
		updatedAt: 1_000,
		...overrides,
	});
}

/** The narrowest width that still shows a card's facts, so a clipped row cannot hide one. */
export const RESULT_WIDTH = 120;

/** A rollup holding only the groups a case names, so the case states the one fact it is about. */
export function resultRollup(groups: Partial<RoundSummary> = {}): RoundSummary {
	return {
		owners: [],
		ready: [],
		unassigned: [],
		shelved: [],
		unplanned: [],
		unapproved: [],
		unreviewed: [],
		untold: [],
		requested: [],
		blocked: [],
		landable: [],
		untouched: [],
		done: [],
		archivable: [],
		...groups,
	};
}

/** The bracket `coloringTheme` paints a role with, so a case can name the tone it expects. */
export function paintedRole(role: TuiRole): string {
	return `[${TUI_TOKENS[role]}]`;
}

/**
 * The approval that makes a hand-written card `execute`: four empty lines, and the promise they
 * carry. A file a case edits by hand has no `readCard` to stamp its sign, so this is the fact it has
 * to state for the lane to derive.
 */
export function executeApproval(at: number) {
	return {
		goal: "",
		acceptance: "",
		scopeOut: "",
		approved: { by: "the person", at, person: true as const, evidence: promiseEvidence({}) },
	};
}
