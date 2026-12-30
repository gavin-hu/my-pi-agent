/**
 * The `card` tool's verb definitions and derived parameter schema.
 *
 * One definition per verb owns its document, policy answers and fields; `tool/define.ts` derives the
 * flat parameter schema and the `CARD_VERBS` table from it. The `contract` verb carries its four
 * promises and rule words in a nested object so `paths` keeps one meaning here (path hints) and one
 * in the contract (the `open`/`lead`/`closed` rule).
 */

import type { Static } from "typebox";
import { Type } from "typebox";
import type { Lane } from "../board/types.ts";
import { ESCALATION_REASONS } from "../board/escalation.ts";
import { LANES, MAX_WAITING } from "../board/lane.ts";
import { MAX_DEPENDS, MAX_NOTE, MAX_PATH, MAX_PATHS, MAX_PLAN, MAX_TITLE } from "../board/card.ts";
import { CARD_TYPES, PRIORITIES } from "../board/mark.ts";
import { MAX_CONTRACT } from "../board/contract.ts";
import { MAX_LABEL } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { verbSurface, type VerbDef } from "../tool/define.ts";

/** The `card` tool's verbs: the collection first, then one card by the id every later verb names. */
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
	"verify",
	"present",
	"approve",
	"review",
	"resign",
	"close",
	"hand",
	"drop",
	"land",
] as const;

/** One `card` verb. */
export type CardAction = (typeof CARD_ACTIONS)[number];

const ID = Type.String({
	description:
		'The card id: required by every verb except `list`, `add` and `sweep`; `sweep` also accepts it; e.g. "4" or "#4".',
});
const NOTE = Type.String({
	maxLength: MAX_NOTE,
	description: "`note`: text to append; `add`: first note; `sign`/`present`/`hand`: include.",
});
const PATH_HINTS = Type.Array(Type.String({ maxLength: MAX_PATH }), {
	maxItems: MAX_PATHS,
	description: "`add`/`edit`: path hints (prefixes); `[]` clears.",
});
const CARD_TYPE = StringEnum([...CARD_TYPES, ""], {
	description: '`add`/`edit`: what the card changes about the package; `""` withdraws it.',
});
const BREAKING = Type.Boolean({
	description: "`add`/`edit`: an existing user must change something; `false` clears it.",
});
const PRIORITY = StringEnum(PRIORITIES, {
	description: "`add`/`edit`: how urgent the feature is; `normal` is the default.",
});
const TITLE = Type.String({
	maxLength: MAX_TITLE,
	description: "`add`, required: the feature's outcome, one line; `edit`: the same, replacing it.",
});
const WHY = Type.String({
	maxLength: MAX_WAITING,
	description: "`park`, required: what it waits on; `resume`: the ruling that lifts it.",
});
const REASON = StringEnum(ESCALATION_REASONS, {
	description:
		"`park`: escalation reason (authority|judgment|context|risk); required when the park asks the person or the seat parks under `lead` authority.",
});
const UNTIL = Type.String({
	description: "`park`: how long it stays aside, in the same ages (`30d`, `12h`, `90m`).",
});
const ROOT = Type.String({
	description:
		"`verify`, `present` or `review`: the card's worktree, or a checkout at its commit — not a store or plan path.",
});
const RULE_WORD = StringEnum(["open", "lead", "closed"], {
	description: "`contract`: recorded word `open`/`lead`/`closed` (default `closed`), shown, not executed.",
});
const CONTRACT = Type.Object(
	{
		path: Type.String({
			maxLength: MAX_PLAN,
			description:
				"`contract`, required: the approved plan file, as `plan` action `write` returned it after `plan` action `present` approved it.",
		}),
		goal: Type.String({
			maxLength: MAX_CONTRACT,
			description: "`contract`, required: what the feature is for, one line.",
		}),
		acceptance: Type.String({
			maxLength: MAX_CONTRACT,
			description: "`contract`, required: how a reader can tell it is done, one line.",
		}),
		scopeOut: Type.String({
			maxLength: MAX_CONTRACT,
			description: "`contract`, required: what this deliberately does not do, one line.",
		}),
		verify: Type.Optional(
			Type.String({
				maxLength: MAX_CONTRACT,
				description:
					"`contract`, required unless `project.check` is set: the command the spot-check runs; the `project` tool's `verify` action records the project command after confirmation.",
			}),
		),
		authority: Type.Optional(
			StringEnum(["person", "lead"], { description: "`contract`: `person`/`lead`, clamped under the board." }),
		),
		deps: Type.Optional(RULE_WORD),
		tests: Type.Optional(RULE_WORD),
		paths: Type.Optional(RULE_WORD),
	},
	{ description: "`contract`: the card's four promises, the plan file and its recorded rule words." },
);

const DEFS = [
	{
		action: "list",
		kind: "read",
		effect: "state",
		doc: "shows the board; `round` adds the lead's rollup over the whole board",
		params: {
			lane: StringEnum(LANES, {
				description: "`list`: only this lane; naming a lane keeps its `done` cards visible.",
			}),
			mine: Type.Boolean({ description: "`list`: only the cards this session holds." }),
			query: Type.String({ description: "`list`: cards whose id, title, holder or text matches." }),
			round: Type.Boolean({ description: "`list`: print the lead's rollup over the whole board." }),
			archived: Type.Boolean({ description: "`list`: read the archive — finished cards `sweep` set aside." }),
		},
	},
	{
		action: "add",
		kind: "write",
		effect: "state",
		doc: "creates a `backlog` card",
		params: { title: TITLE, paths: PATH_HINTS, type: CARD_TYPE, breaking: BREAKING, priority: PRIORITY, note: NOTE },
	},
	{
		action: "sweep",
		kind: "write",
		effect: "state",
		doc: "sets finished cards aside — `id` or `olderThan`, never one an open card waits on",
		params: {
			id: ID,
			olderThan: Type.String({
				description: "`sweep`: only cards finished at least this long ago; absent sweeps all.",
			}),
		},
	},
	{
		action: "show",
		kind: "read",
		effect: "state",
		doc: "reads it",
		params: { id: ID },
	},
	{
		action: "edit",
		kind: "write",
		effect: "state",
		doc: "fixes what the card says",
		params: {
			id: ID,
			title: TITLE,
			paths: PATH_HINTS,
			type: CARD_TYPE,
			breaking: BREAKING,
			priority: PRIORITY,
			dependsOn: Type.Array(Type.String(), {
				maxItems: MAX_DEPENDS,
				description: "`edit`: cards this one waits for; `[]` clears.",
			}),
		},
	},
	{
		action: "take",
		kind: "write",
		effect: "state",
		doc: "pulls it into the lane its facts derive, if the lane has room",
		params: { id: ID },
	},
	{
		action: "release",
		kind: "write",
		effect: "state",
		doc: "gives it back to `backlog`, leaving the holder's claims",
		params: {
			id: ID,
			from: Type.String({
				maxLength: MAX_LABEL,
				description: "`release`: the holder to take it back from. Absent releases your own.",
			}),
		},
	},
	{
		action: "resume",
		kind: "write",
		effect: "state",
		doc: "opens the lane its facts allow — off a park or shelf",
		params: { id: ID, why: WHY },
	},
	{
		action: "park",
		kind: "write",
		effect: "state",
		doc: "sets it aside, out of the lane and the pool count",
		params: { id: ID, why: WHY, until: UNTIL, reason: REASON },
	},
	{
		action: "note",
		kind: "write",
		effect: "state",
		doc: "appends to its history",
		params: { id: ID, note: NOTE },
	},
	{
		action: "contract",
		kind: "write",
		effect: "state",
		doc: "records the approved plan file (after `plan` action `present`) and the card's four promises, and drops any approval",
		params: { id: ID, contract: CONTRACT },
	},
	{
		action: "verify",
		kind: "read",
		effect: "work",
		doc: "runs the contract's verify command in the named root and remembers the fresh run for `present` or `review`",
		params: { id: ID, root: ROOT },
	},
	{
		action: "present",
		kind: "write",
		effect: "state",
		doc: "asks the signature its lane owes — contract approval in `plan`, or the reviewed run past `execute`; a review presentation consumes the fresh `verify` run",
		params: { id: ID, note: NOTE, root: ROOT },
	},
	{
		action: "approve",
		kind: "write",
		effect: "state",
		doc: "approves the card's contract in `plan`, as the pen allows",
		params: { id: ID, note: NOTE },
	},
	{
		action: "review",
		kind: "write",
		effect: "state",
		doc: "writes the spot-check in `execute`; an independent team reviewer consumes its own fresh `verify` run (name `root` for its tree)",
		params: { id: ID, note: NOTE, root: ROOT },
	},
	{
		action: "resign",
		kind: "write",
		effect: "state",
		doc: "drops the spot-check a moved trunk outgrew, keeping contract and approval",
		params: { id: ID },
	},
	{
		action: "close",
		kind: "write",
		effect: "state",
		doc: "ends a card in `execute`, recording the merge the caller names",
		params: {
			id: ID,
			instruction: Type.String({
				maxLength: MAX_CONTRACT,
				description: "`close` to `done`: why, for an unsigned merge on the chain; not with `landed`.",
			}),
			landed: Type.String({
				maxLength: 40,
				description: "`close` to `done`: a merge no chain names; not with `instruction`.",
			}),
		},
	},
	{
		action: "hand",
		kind: "write",
		effect: "state",
		doc: "offers it to a peer, who claims it; the card stays nobody's",
		params: {
			id: ID,
			to: Type.String({
				maxLength: MAX_LABEL,
				description: "`hand`, required: a peer's name or id, or `*` for every live session.",
			}),
			note: NOTE,
		},
	},
	{
		action: "drop",
		kind: "write",
		effect: "state",
		doc: "deletes a `backlog` or a `done` card, or one you hold",
		params: { id: ID },
	},
	{
		action: "land",
		kind: "write",
		effect: "work",
		doc: "lands a reviewed card, from the seat or the keyboard",
		params: { id: ID },
	},
] as const satisfies readonly VerbDef<CardAction>[];

const surface = verbSurface("card", "the card", [...DEFS]);

/** The `card` tool's derived verb table. */
export const CARD_VERBS = surface.verbs;

/** The `card` tool's parameter schema. */
export const CardParams = surface.params;

/** The parameters as the schema validates them. */
export interface CardArgs {
	action: CardAction;
	id?: string;
	lane?: Lane;
	mine?: boolean;
	query?: string;
	round?: boolean;
	archived?: boolean;
	olderThan?: string;
	from?: string;
	why?: string;
	reason?: Static<typeof REASON>;
	until?: string;
	note?: string;
	contract?: Static<typeof CONTRACT>;
	instruction?: string;
	landed?: string;
	title?: string;
	paths?: string[];
	priority?: Static<typeof PRIORITY>;
	type?: Static<typeof CARD_TYPE>;
	breaking?: boolean;
	dependsOn?: string[];
	to?: string;
	root?: string;
}
