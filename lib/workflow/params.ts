/**
 * The two tools' parameters.
 *
 * One action-shaped tool each, so every field is optional except the action — and, on the card, the id
 * every one of its verbs names. Each verb reads only its own fields, which is what `actions.ts`'s field
 * table states and `strayField` holds a caller to: a field published to a verb that never reads it is
 * refused rather than dropped in silence.
 *
 * `id` takes `4` or `#4`: the schema stays a string because `#` is how a person writes it and the
 * boundary (`card.ts`) is where that is normalized.
 */

import type { Static } from "typebox";
import { Type } from "typebox";
import { BLOCKERS, LANES, MAX_BLOCKED } from "../board/lane.ts";
import { MAX_DEPENDS, MAX_NOTE, MAX_PATH, MAX_PATHS, MAX_PLAN, MAX_TITLE } from "../board/card.ts";
import { CARD_TYPES, PRIORITIES } from "../board/mark.ts";
import { MAX_CONTRACT } from "../board/contract.ts";
import { MAX_LABEL } from "../session/who.ts";
import { listOf } from "../core/format.ts";
import { StringEnum } from "../host/tool-schema.ts";
import { BOARD_ACTIONS, CARD_ACTIONS, SEAT_VERBS } from "./actions.ts";
import { movableLanes } from "./transitions.ts";

/** The `board` parameters: the collection, and the seat that signs and lands. */
export const BoardParams = Type.Object({
	action: StringEnum(BOARD_ACTIONS, {
		// The verbs and their meanings live in the tool description, built from `BOARD_VERBS.docs`; this
		// says only what a caller needs to choose one.
		description: "`read` shows the board; `add` creates a card; `seat` takes the role; `archive` sweeps.",
	}),
	lane: Type.Optional(
		StringEnum(LANES, {
			description: "`read`: only this lane, and not skip the `done` cards.",
		}),
	),
	mine: Type.Optional(Type.Boolean({ description: "`read`: only the cards this session holds." })),
	query: Type.Optional(
		Type.String({
			description: "`read`: only the cards whose id, title, holder, or text matches this.",
		}),
	),
	round: Type.Optional(
		Type.Boolean({
			description: "`read`: also print the lead's rollup over the whole board, after the listing.",
		}),
	),
	archived: Type.Optional(
		Type.Boolean({
			description:
				"`read`: read the archive — the finished cards `archive` set aside; `query` and `mine` narrow it, `lane` and `round` do not.",
		}),
	),
	title: Type.Optional(Type.String({ maxLength: MAX_TITLE, description: "`add`: the feature's outcome, one line." })),
	paths: Type.Optional(
		Type.Array(Type.String({ maxLength: MAX_PATH }), {
			maxItems: MAX_PATHS,
			description: "`add`: repository-relative hints (prefixes); in `execute` they are the write boundary.",
		}),
	),
	note: Type.Optional(Type.String({ maxLength: MAX_NOTE, description: "`add`: a first note." })),
	priority: Type.Optional(
		StringEnum(PRIORITIES, { description: "`add`: how urgent the feature is; `normal` is the default." }),
	),
	type: Type.Optional(
		StringEnum(CARD_TYPES, { description: "`add`: what the card changes about the package; absent draws nothing." }),
	),
	breaking: Type.Optional(Type.Boolean({ description: "`add`: an existing user must change something." })),
	verb: Type.Optional(StringEnum(SEAT_VERBS, { description: "`seat`: `take` (the default), `hand` or `drop`." })),
	to: Type.Optional(
		Type.String({
			maxLength: MAX_LABEL,
			description: "`seat hand`: the peer — a teammate's name or id, as `/team` lists them.",
		}),
	),
	steal: Type.Optional(
		Type.Boolean({ description: "`seat take`: displace a live holder — it is told, and can take it back." }),
	),
	olderThan: Type.Optional(
		Type.String({
			description: "`archive`: only cards finished at least this long ago (`30d`, `12h`, `90m`); absent sweeps all.",
		}),
	),
});

/** The parameters as the schema validates them. */
export type BoardArgs = Static<typeof BoardParams>;

/** The `card` parameters: one card, by the id every verb names. */
export const CardParams = Type.Object({
	action: StringEnum(CARD_ACTIONS, {
		// The verbs and their meanings live in the tool description, built from `CARD_VERBS.docs`.
		description: "Every verb acts on the one card `id` names.",
	}),
	id: Type.String({
		description: 'The card id, e.g. "4" or "#4".',
	}),
	from: Type.Optional(
		Type.String({
			maxLength: MAX_LABEL,
			description:
				"`release`: the holder to take it back from — a stopped owner's card, or any, as the lead. Absent releases your own.",
		}),
	),
	lane: Type.Optional(
		StringEnum(LANES, {
			// The lanes a move may name are every lane but `backlog`: which targets exist depends on the
			// card's own lane, and a schema has no card. `steps.ts` refuses a route that does not exist, and
			// prints the targets `targetsFrom` allows.
			description: `\`move\`: the lane to move to — ${listOf(movableLanes())}; \`backlog\` is \`release\`'s.`,
		}),
	),
	blockedBy: Type.Optional(
		Type.String({
			maxLength: MAX_BLOCKED,
			description: "`move` to `blocked`: what it waits on — the decision a person owes, one line.",
		}),
	),
	blocker: Type.Optional(
		StringEnum(BLOCKERS, {
			description: "`move` to `blocked`, required: why it is blocked — the errand, not the route.",
		}),
	),
	override: Type.Optional(
		Type.String({
			maxLength: MAX_CONTRACT,
			description: "`move` to `done`: why, when no merge can be named.",
		}),
	),
	landed: Type.Optional(
		Type.String({
			maxLength: 40,
			description: "`move` to `done`: the merge the chain cannot name.",
		}),
	),
	note: Type.Optional(
		Type.String({
			maxLength: MAX_NOTE,
			description:
				"`note`: the note to append; `shelve`: the reason it is set aside; `present` and `hand`: a line to include.",
		}),
	),
	path: Type.Optional(
		Type.String({
			maxLength: MAX_PLAN,
			description: "`contract`, required: the plan file this card is executed against, as `plan` returned it.",
		}),
	),
	goal: Type.Optional(
		Type.String({ maxLength: MAX_CONTRACT, description: "`contract`: what the feature is for, one line." }),
	),
	acceptance: Type.Optional(
		Type.String({
			maxLength: MAX_CONTRACT,
			description: "`contract`: how a reader can tell it is done, one line.",
		}),
	),
	verify: Type.Optional(
		Type.String({
			maxLength: MAX_CONTRACT,
			description: "`contract`, required: the command its acceptance is checked by, which the spot-check runs.",
		}),
	),
	scopeOut: Type.Optional(
		Type.String({
			maxLength: MAX_CONTRACT,
			description: "`contract`: what this deliberately does not do, one line.",
		}),
	),
	title: Type.Optional(Type.String({ maxLength: MAX_TITLE, description: "`edit`: the feature's outcome, one line." })),
	paths: Type.Optional(
		Type.Array(Type.String({ maxLength: MAX_PATH }), {
			maxItems: MAX_PATHS,
			description: "`edit`: repository-relative hints (prefixes); in `execute` they are the write boundary.",
		}),
	),
	priority: Type.Optional(
		StringEnum(PRIORITIES, { description: "`edit`: how urgent the feature is; `normal` is the default." }),
	),
	type: Type.Optional(
		StringEnum(CARD_TYPES, { description: "`edit`: what the card changes about the package; absent draws nothing." }),
	),
	breaking: Type.Optional(
		Type.Boolean({ description: "`edit`: an existing user must change something; `false` clears it." }),
	),
	dependsOn: Type.Optional(
		Type.Array(Type.String(), {
			maxItems: MAX_DEPENDS,
			description:
				"`edit`: the cards this one waits for, as ids. An unfinished one refuses a take and a move to execute or done; `[]` removes every link.",
		}),
	),
	to: Type.Optional(
		Type.String({
			maxLength: MAX_LABEL,
			description: "`hand`: a peer's name or id, or `*` for every live session.",
		}),
	),
	root: Type.Optional(
		Type.String({
			description: "`present`: the card's worktree, or a checkout at its commit — not a store or plan path.",
		}),
	),
	until: Type.Optional(
		Type.String({
			description: "`shelve`: how long it stays aside, in the same ages (`30d`, `12h`, `90m`).",
		}),
	),
});

/** The parameters as the schema validates them. */
export type CardArgs = Static<typeof CardParams>;
