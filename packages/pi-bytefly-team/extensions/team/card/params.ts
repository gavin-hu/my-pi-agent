/**
 * The `card` tool's parameters.
 *
 * One action-shaped tool, so every field is optional except the action — and the id, which only the
 * verbs that name one require (the schema cannot say "required for fifteen of eighteen", so the call
 * does, in one sentence). Each verb reads only its own fields, which is what `actions.ts`'s field table
 * states and `strayField` holds a caller to: a field published to a verb that never reads it is refused
 * rather than dropped in silence.
 *
 * The collection's three verbs — `list`, `add`, `sweep` — were the `board` tool's until #1607, so their
 * fields live here beside the card's: one noun, one schema, and a model learns one shape.
 *
 * `id` takes `4` or `#4`: the schema stays a string because `#` is how a person writes it and the
 * boundary (`card.ts`) is where that is normalized.
 */

import type { Static } from "typebox";
import { Type } from "typebox";
import { ESCALATION_REASONS } from "@gavin-hu/pi-bytefly/lib/record/board/escalation.ts";
import { LANES, MAX_WAITING } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import {
	MAX_DEPENDS,
	MAX_NOTE,
	MAX_PATH,
	MAX_PATHS,
	MAX_PLAN,
	MAX_TITLE,
} from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { CARD_TYPES, PRIORITIES } from "@gavin-hu/pi-bytefly/lib/record/board/mark.ts";
import { MAX_CONTRACT } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { MAX_LABEL } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { CARD_ACTIONS } from "@gavin-hu/pi-bytefly/lib/record/workflow/actions.ts";

/** The parameters: the collection's filters, a card's id, and every field the verbs read. */
export const CardParams = Type.Object({
	action: StringEnum(CARD_ACTIONS, {
		// The field publishes the choice and the description publishes the meanings: the id rule has its
		// own two homes, the description and the call, so a third copy here is paid on every request for
		// nothing (#1426).
		description: "One of the verbs the description lists.",
	}),
	id: Type.Optional(
		Type.String({
			description: 'The card id every verb after `list`, `add` and `sweep` names, e.g. "4" or "#4".',
		}),
	),
	lane: Type.Optional(
		StringEnum(LANES, {
			description: "`list`: only this lane, and not skip the `done` cards.",
		}),
	),
	mine: Type.Optional(Type.Boolean({ description: "`list`: only the cards this session holds." })),
	query: Type.Optional(
		Type.String({
			description: "`list`: cards whose id, title, holder or text matches.",
		}),
	),
	round: Type.Optional(
		Type.Boolean({
			description: "`list`: print the lead's rollup over the whole board.",
		}),
	),
	archived: Type.Optional(
		Type.Boolean({
			description: "`list`: read the archive — finished cards `sweep` set aside.",
		}),
	),
	olderThan: Type.Optional(
		Type.String({
			description: "`sweep`: only cards finished at least this long ago; absent sweeps all.",
		}),
	),
	from: Type.Optional(
		Type.String({
			maxLength: MAX_LABEL,
			description: "`release`: the holder to take it back from. Absent releases your own.",
		}),
	),
	why: Type.Optional(
		Type.String({
			maxLength: MAX_WAITING,
			description: "`park`, required: what it waits on; `resume`: the ruling that lifts it.",
		}),
	),
	reason: Type.Optional(
		Type.String({
			description: `\`park\`: escalation reason (${ESCALATION_REASONS.join("|")}) when the park asks the person.`,
		}),
	),
	waive: Type.Optional(
		Type.String({
			maxLength: MAX_CONTRACT,
			description: "`sign`: why the spot-check is excused — `team.pen.waiver` must say `lead`.",
		}),
	),
	instruction: Type.Optional(
		Type.String({
			maxLength: MAX_CONTRACT,
			description: "`close` to `done`: why, for an unsigned merge on the chain.",
		}),
	),
	landed: Type.Optional(
		Type.String({
			maxLength: 40,
			description: "`close` to `done`: a merge no chain names.",
		}),
	),
	note: Type.Optional(
		Type.String({
			maxLength: MAX_NOTE,
			description: "`note`: text to append; `add`: first note; `sign`/`present`/`hand`: include.",
		}),
	),
	path: Type.Optional(
		Type.String({
			maxLength: MAX_PLAN,
			description: "`contract`, required: the plan file, as `plan` returned it.",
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
			description: "`contract`, required: the command the spot-check runs.",
		}),
	),
	scopeOut: Type.Optional(
		Type.String({
			maxLength: MAX_CONTRACT,
			description: "`contract`, required: what this deliberately does not do, one line.",
		}),
	),
	authority: Type.Optional(Type.String({ description: "`contract`: `person`/`lead`, clamped under the board." })),
	waiver: Type.Optional(Type.String({ description: "`contract`: `off`/`lead`, clamped under the board." })),
	deps: Type.Optional(Type.String({ description: "`contract`: `open`/`lead`/`closed`, default `closed`." })),
	tests: Type.Optional(Type.String({ description: "`contract`: `open`/`lead`/`closed`, default `closed`." })),
	title: Type.Optional(
		Type.String({
			maxLength: MAX_TITLE,
			description: "`add`, required: the feature's outcome, one line; `edit`: the same, replacing it.",
		}),
	),
	paths: Type.Optional(
		Type.Unsafe<string[] | "open" | "lead" | "closed">({
			type: ["array", "string"],
			items: { type: "string", maxLength: MAX_PATH },
			maxItems: MAX_PATHS,
			description: "`add`/`edit`: path hints (prefixes); `[]` clears; `contract`: `open`/`lead`/`closed`.",
		}),
	),
	priority: Type.Optional(
		StringEnum(PRIORITIES, {
			description: "`add`/`edit`: how urgent the feature is; `normal` is the default.",
		}),
	),
	type: Type.Optional(
		StringEnum([...CARD_TYPES, ""], {
			description: '`add`/`edit`: what the card changes about the package; `""` withdraws it.',
		}),
	),
	breaking: Type.Optional(
		Type.Boolean({
			description: "`add`/`edit`: an existing user must change something; `false` clears it.",
		}),
	),
	dependsOn: Type.Optional(
		Type.Array(Type.String(), {
			maxItems: MAX_DEPENDS,
			description: "`edit`: cards this one waits for; `[]` clears.",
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
