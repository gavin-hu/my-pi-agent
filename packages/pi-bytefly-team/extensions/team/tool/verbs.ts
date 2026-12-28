/**
 * The round's two action tables: `card` and `team`.
 *
 * They live in this pack, which owns the tools; base's own `git` table is in `lib/host/policy/verbs.ts` and its generic helpers are shared from there. Base
 * keeps the generic verb-table shape and `git`'s own table; this pack contributes these tables to
 * base policy so the tree-work question can judge their calls.
 */

import { GIT_VERBS, normalize, type Verbs } from "@gavin-hu/pi-bytefly/lib/host/policy/verbs.ts";
import { CARD_TOOL, TEAM_TOOL } from "./names.ts";

export { normalize, verbHelp, type Verbs } from "@gavin-hu/pi-bytefly/lib/host/policy/verbs.ts";

/**
 * The `card` tool's verbs: the collection first, then one card by the id every later verb names.
 */
export const CARD_ACTIONS = [
	"list",
	"add",
	"sweep",
	"show",
	"edit",
	"take",
	"release",
	"resume",
	"park",
	"note",
	"contract",
	"present",
	"sign",
	"resign",
	"close",
	"hand",
	"drop",
	"land",
] as const;

/** One `card` verb. */
export type CardAction = (typeof CARD_ACTIONS)[number];

/** The `card` verbs retired from the table, kept so a gate can prove the surface names none of them. */
export const RETIRED_CARD_ACTIONS = ["advance", "move", "decide", "shelve", "unshelve", "archive"] as const;

/**
 * The `team` tool's verbs: the round's people, its mail, and the seat.
 */
export const TEAM_ACTIONS = [
	"join",
	"leave",
	"name",
	"claim",
	"unclaim",
	"send",
	"read",
	"discard",
	"withdraw",
	"status",
	"state",
] as const;

/** One `team` verb. */
export type TeamAction = (typeof TEAM_ACTIONS)[number];

/** The `card` tool: the collection's three verbs, then one card's fifteen. */
export const CARD_VERBS: Verbs<CardAction> = {
	tool: CARD_TOOL,
	subject: "the card",
	actions: CARD_ACTIONS,
	kind: {
		list: "read",
		add: "write",
		sweep: "write",
		show: "read",
		edit: "write",
		take: "write",
		release: "write",
		resume: "write",
		park: "write",
		note: "write",
		contract: "write",
		present: "write",
		sign: "write",
		resign: "write",
		close: "write",
		hand: "write",
		drop: "write",
		land: "write",
	},
	effect: {
		list: "state",
		add: "state",
		sweep: "state",
		show: "state",
		edit: "state",
		take: "state",
		release: "state",
		resume: "state",
		park: "state",
		note: "state",
		contract: "state",
		present: "depends",
		sign: "state",
		resign: "state",
		close: "state",
		hand: "state",
		drop: "state",
		land: "work",
	},
	docs: {
		list: "shows the board; `round` adds the lead's rollup over the whole board",
		add: "creates a `backlog` card",
		sweep: "sets finished cards aside — `id` or `olderThan`, never one an open card waits on",
		show: "reads it",
		edit: "fixes what the card says",
		take: "pulls it into the lane its facts derive, if the lane has room",
		release: "gives it back to `backlog`, leaving the holder's claims",
		resume: "opens the lane its facts allow — off a park or shelf",
		park: "sets it aside, out of the lane and the pool count",
		note: "appends to its history",
		contract:
			"records the approved plan file (after `plan` action `present`) and the card's four promises, and drops any approval",
		present:
			"asks the signature its lane owes — the contract's approval in `plan` (the plan is reviewed by `plan` action `present`), the run past `execute`",
		sign: "writes the signature its gate owes, as the pen allows; an independent team reviewer runs the contract's verify itself (name `root` for its tree) and signs that run",
		resign: "drops the spot-check a moved trunk outgrew, keeping contract and approval",
		close: "ends a card in `execute`, recording the merge the caller names",
		hand: "offers it to a peer, who claims it; the card stays nobody's",
		drop: "deletes a `backlog` or a `done` card, or one you hold",
		land: "lands a reviewed card, from the seat or the keyboard",
	},
	fields: {
		list: ["lane", "mine", "query", "round", "archived"],
		add: ["title", "paths", "type", "breaking", "priority", "note"],
		sweep: ["id", "olderThan"],
		show: ["id"],
		edit: ["id", "title", "paths", "type", "breaking", "priority", "dependsOn"],
		take: ["id"],
		release: ["id", "from"],
		resume: ["id", "why"],
		park: ["id", "why", "until", "reason"],
		note: ["id", "note"],
		contract: ["id", "path", "goal", "acceptance", "scopeOut", "verify", "authority", "deps", "tests", "paths"],
		present: ["id", "note", "root"],
		sign: ["id", "note", "root"],
		resign: ["id"],
		close: ["id", "instruction", "landed"],
		hand: ["id", "to", "note"],
		drop: ["id"],
		land: ["id"],
	},
};

/**
 * The `team` tool: the round's people, its mail and the seat.
 */
export const TEAM_VERBS: Verbs<TeamAction> = {
	tool: TEAM_TOOL,
	subject: "the round",
	actions: TEAM_ACTIONS,
	kind: {
		join: "write",
		leave: "write",
		name: "write",
		claim: "write",
		unclaim: "write",
		send: "write",
		read: "write",
		discard: "write",
		withdraw: "write",
		status: "read",
		state: "read",
	},
	effect: {
		join: "state",
		leave: "state",
		name: "state",
		claim: "state",
		unclaim: "state",
		send: "state",
		read: "state",
		discard: "state",
		withdraw: "state",
		status: "state",
		state: "state",
	},
	docs: {
		join: "puts this session on the round under a name the team states, asking first",
		leave: "takes it off the round, asking first, releasing its claims, refusing while a card or the seat is yours",
		name: "renames it, asking first, to a stated name",
		claim: "claims paths for this session, so two sessions agree not to edit one file",
		unclaim: "gives claimed paths back",
		send: "writes a message to a peer, a role, or every live one",
		read: "pages the inbox and marks what it showed",
		discard: "ends messages by id, this session's and copies no live session holds",
		withdraw: "removes an ask's copies that no live session holds",
		status: "prints this session's standing: its name, its mail and its watch",
		state: "the seat's four sections: what needs a decision, and what is owed a sign",
	},
	fields: {
		join: ["name"],
		leave: [],
		name: ["name"],
		claim: ["paths"],
		unclaim: ["paths"],
		send: ["to", "text", "kind", "key", "replyTo", "about", "reason", "paths"],
		read: ["limit", "after", "before"],
		discard: ["ids"],
		withdraw: ["id"],
		status: [],
		state: [],
	},
};

/** All verb tables this pack reads a peer's field against, base's `git` table included. */
export const VERBS: readonly Verbs<string>[] = [CARD_VERBS, TEAM_VERBS, GIT_VERBS];

/** Any verb this pack publishes. */
export type AnyVerb = CardAction | TeamAction;

/** Whether a value is one of the `card`'s verbs. */
export function normalizeCardAction(raw: unknown): CardAction | undefined {
	return normalize(CARD_VERBS, raw);
}

/** Whether a value is one of the `team`'s verbs. */
export function normalizeTeamAction(raw: unknown): TeamAction | undefined {
	return normalize(TEAM_VERBS, raw);
}
