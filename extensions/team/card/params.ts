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
import { LANES, MAX_WAITING } from "../../../lib/record/board/lane.ts";
import { MAX_DEPENDS, MAX_NOTE, MAX_PATH, MAX_PATHS, MAX_PLAN, MAX_TITLE } from "../../../lib/record/board/card.ts";
import { CARD_TYPES, PRIORITIES } from "../../../lib/record/board/mark.ts";
import { MAX_CONTRACT } from "../../../lib/record/board/contract.ts";
import { MAX_LABEL } from "../../../lib/record/session/who.ts";
import { StringEnum } from "../../../lib/host/tool-schema.ts";
import { BOARD_ACTIONS, CARD_ACTIONS } from "../../../lib/record/workflow/actions.ts";

/** The `board` parameters: the collection. */
export const BoardParams = Type.Object({
	action: StringEnum(BOARD_ACTIONS, {
		// The field publishes the choice; the meanings are the description's, once. The same list in both
		// places is a copy paid on every request, and this one offered `seat` for a while (#1315). `card`
		// has always read this way, and `tool-caps.test.ts` still fails if a verb leaves the description.
		description: "One of the verbs the description lists.",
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
	title: Type.Optional(
		Type.String({ maxLength: MAX_TITLE, description: "`add`, required: the feature's outcome, one line." }),
	),
	paths: Type.Optional(
		Type.Array(Type.String({ maxLength: MAX_PATH }), {
			maxItems: MAX_PATHS,
			description: "`add`: repository-relative hints (prefixes), replacing the list; in `execute` the write boundary.",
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
		// The field publishes the choice and the description publishes the meanings, as the board's does: the
		// id rule has its own two homes, the description and the required `id`, so a third copy here is paid
		// on every request for nothing (#1426).
		description: "One of the verbs the description lists.",
	}),
	id: Type.String({
		description: 'The card id, e.g. "4" or "#4".',
	}),
	from: Type.Optional(
		Type.String({
			maxLength: MAX_LABEL,
			description: "`release`: the holder to take it back from. Absent releases your own.",
		}),
	),
	why: Type.Optional(
		Type.String({
			maxLength: MAX_WAITING,
			description: "`park`, required: what it waits on, one line; `resume`: the ruling, when one is given.",
		}),
	),
	override: Type.Optional(
		Type.String({
			maxLength: MAX_CONTRACT,
			description: "`sign`: why the gate was overridden; `advance` to `done`: why, for an unsigned merge on the chain.",
		}),
	),
	landed: Type.Optional(
		Type.String({
			maxLength: 40,
			description: "`advance` to `done`: a merge no chain names.",
		}),
	),
	note: Type.Optional(
		Type.String({
			maxLength: MAX_NOTE,
			description: "`note`: the note to append; `sign`, `present` and `hand`: a line to include.",
		}),
	),
	path: Type.Optional(
		Type.String({
			maxLength: MAX_PLAN,
			description: "`contract`, required: the plan file this card is executed against, as `plan` returned it.",
		}),
	),
	goal: Type.Optional(
		Type.String({ maxLength: MAX_CONTRACT, description: "`contract`, required: what the feature is for, one line." }),
	),
	acceptance: Type.Optional(
		Type.String({
			maxLength: MAX_CONTRACT,
			description: "`contract`, required: how a reader can tell it is done, one line.",
		}),
	),
	verify: Type.Optional(
		Type.String({
			maxLength: MAX_CONTRACT,
			description:
				"`contract`, required: the command the spot-check runs — the card's own check, not the landing gate.",
		}),
	),
	scopeOut: Type.Optional(
		Type.String({
			maxLength: MAX_CONTRACT,
			description: "`contract`, required: what this deliberately does not do, one line.",
		}),
	),
	title: Type.Optional(Type.String({ maxLength: MAX_TITLE, description: "`edit`: the feature's outcome, one line." })),
	paths: Type.Optional(
		Type.Array(Type.String({ maxLength: MAX_PATH }), {
			maxItems: MAX_PATHS,
			description: "`edit`: repository-relative hints (prefixes), replacing the list; in `execute` the write boundary.",
		}),
	),
	priority: Type.Optional(
		StringEnum(PRIORITIES, { description: "`edit`: how urgent the feature is; `normal` is the default." }),
	),
	type: Type.Optional(StringEnum(CARD_TYPES, { description: "`edit`: what the card changes about the package." })),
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
			description: "`hand`, required: a peer's name or id, or `*` for every live session.",
		}),
	),
	root: Type.Optional(
		Type.String({
			description: "`present`: the card's worktree, or a checkout at its commit — not a store or plan path.",
		}),
	),
	until: Type.Optional(
		Type.String({
			description: "`park`: how long it stays aside, in the same ages (`30d`, `12h`, `90m`).",
		}),
	),
});

/** The parameters as the schema validates them. */
export type CardArgs = Static<typeof CardParams>;
