/**
 * The `team` tool's verb definitions and derived parameter schema.
 *
 * One entry per verb owns the fields, policy answers and one-line doc; `tool/define.ts` derives the
 * published flat schema and the `TEAM_VERBS` table from this list.
 */

import type { Static } from "typebox";
import { Type } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { verbHelp } from "@gavin-hu/pi-bytefly/lib/host/policy/verbs.ts";
import { ROUND_SCOPE } from "../tool/round.ts";
import { verbSurface, type VerbDef } from "../tool/define.ts";
import { MAX_MESSAGE_TEXT, MESSAGE_KINDS } from "../inbox/mail.ts";
import {
	MAX_CURSOR,
	MAX_DISCARD,
	MAX_LABEL,
	MAX_LIMIT,
	MAX_CLAIM_PATHS,
	MAX_REFERENCE,
	MIN_PATHS,
	REFERENCE_PATTERN,
} from "./protocol.ts";
import { ESCALATION_REASONS } from "../board/escalation.ts";

/** The `team` tool's verbs: the round's people, its mail, and the seat. */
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

const REFERENCE_SCHEMA = { maxLength: MAX_REFERENCE, pattern: REFERENCE_PATTERN.source } as const;

const NAME = Type.String({
	maxLength: MAX_LABEL,
	description:
		"`join`/`name`: the word this session answers to; must be one of the team's stated names (omit on `join` to draw a free one).",
});
const TO = Type.String({
	maxLength: MAX_LABEL,
	description: '`send`: an address/id, `*` (only with `kind: "event"`), or a role: `lead`, `reviewer`, `person`.',
});
const TEXT = Type.String({
	maxLength: MAX_MESSAGE_TEXT,
	description: "`send`: required except for `ask`, which may omit it for the default question.",
});
const KIND = StringEnum(MESSAGE_KINDS, {
	description:
		"Default: message. `ask` needs an armed watch and is answered with `replyTo`; `event` is the only kind a `*` broadcast accepts; `handoff` needs `about`.",
});
const REASON = StringEnum(ESCALATION_REASONS, {
	description: `\`send\` to \`person\`: escalation reason (${ESCALATION_REASONS.join("|")}), required; refused for any other address.`,
});
const KEY = Type.String({
	description: "`send` for `message`/`event`/`handoff`: names the body; a resend folds in. `ask` mints its own key.",
	...REFERENCE_SCHEMA,
});
const REPLY_TO = Type.String({ description: '`send` with `kind: "message"`: an ask you saw.', ...REFERENCE_SCHEMA });
const ABOUT = Type.String({ description: "`send`: a card or phrase; required for a `handoff`.", maxLength: MAX_REFERENCE });
const PATHS = Type.Array(Type.String(), {
	minItems: MIN_PATHS,
	maxItems: MAX_CLAIM_PATHS,
	description: "`send`/`claim`/`unclaim`: repo-relative paths; a `claim` locks them.",
});
const LIMIT = Type.Integer({ minimum: 1, maximum: MAX_LIMIT, description: "`read`: page size (20)." });
const AFTER = Type.String({ maxLength: MAX_CURSOR, description: "`read`: newer; not with `before`." });
const BEFORE = Type.String({ maxLength: MAX_CURSOR, description: "`read`: older; not with `after`." });
const ONE_ID = Type.String({ maxLength: MAX_CURSOR, description: "`withdraw`: the id `send` answered with." });
const MANY_IDS = Type.Array(Type.String(), { maxItems: MAX_DISCARD, description: "`discard`: ids `status` or `read` printed." });

const DEFS = [
	{
		action: "join",
		kind: "write",
		effect: "state",
		doc: "puts this session on the round under a name the team states, asking first",
		params: { name: NAME },
	},
	{
		action: "leave",
		kind: "write",
		effect: "state",
		doc: "takes it off the round, asking first, releasing its claims, refusing while a card or the seat is yours",
		params: {},
	},
	{
		action: "name",
		kind: "write",
		effect: "state",
		doc: "renames it, asking first, to a stated name",
		params: { name: NAME },
	},
	{
		action: "claim",
		kind: "write",
		effect: "state",
		doc: "claims paths for this session, so two sessions agree not to edit one file",
		params: { paths: PATHS },
	},
	{
		action: "unclaim",
		kind: "write",
		effect: "state",
		doc: "gives claimed paths back",
		params: { paths: PATHS },
	},
	{
		action: "send",
		kind: "write",
		effect: "state",
		doc: "writes a message to a peer, a role, or every live one",
		params: {
			to: TO,
			text: TEXT,
			kind: KIND,
			key: KEY,
			replyTo: REPLY_TO,
			about: ABOUT,
			reason: REASON,
			paths: PATHS,
		},
	},
	{
		action: "read",
		kind: "write",
		effect: "state",
		doc: "pages the inbox and marks what it showed",
		params: { limit: LIMIT, after: AFTER, before: BEFORE },
	},
	{
		action: "discard",
		kind: "write",
		effect: "state",
		doc: "ends messages by id, this session's and copies no live session holds",
		params: { ids: MANY_IDS },
	},
	{
		action: "withdraw",
		kind: "write",
		effect: "state",
		doc: "removes an ask's copies that no live session holds",
		params: { id: ONE_ID },
	},
	{
		action: "status",
		kind: "read",
		effect: "state",
		doc: "prints this session's standing: its name, its mail and its watch",
		params: {},
	},
	{
		action: "state",
		kind: "read",
		effect: "state",
		doc: "the seat's four sections: what needs a decision, and what is owed a sign",
		params: {},
	},
] as const satisfies readonly VerbDef<TeamAction>[];

const surface = verbSurface("team", "the round", [...DEFS]);

/** The `team` tool's derived verb table. */
export const TEAM_VERBS = surface.verbs;

/** The `team` tool's parameter schema. */
export const TeamParams = surface.params;

export interface SessionArgs {
	action: TeamAction;
	name?: Static<typeof NAME>;
	to?: Static<typeof TO>;
	text?: Static<typeof TEXT>;
	kind?: Static<typeof KIND>;
	reason?: Static<typeof REASON>;
	key?: Static<typeof KEY>;
	replyTo?: Static<typeof REPLY_TO>;
	about?: Static<typeof ABOUT>;
	paths?: Static<typeof PATHS>;
	limit?: Static<typeof LIMIT>;
	after?: Static<typeof AFTER>;
	before?: Static<typeof BEFORE>;
	id?: Static<typeof ONE_ID>;
	ids?: Static<typeof MANY_IDS>;
}

/**
 * The description is the round's sentence and the table, and nothing else.
 *
 * No summary clause: a sentence about the nouns restated four verbs the table prints beside it, and an
 * operator that reads as prose was the one line a reader could not check against the verbs. The
 * equality in `tools.test.ts` is the whole contract — free text cannot join the description without
 * becoming a verb's own doc.
 */
export const TEAM_DESCRIPTION = `${ROUND_SCOPE} ${verbHelp(TEAM_VERBS)}`;

/** The one line in the system prompt's tools list: the nouns, and no verb a reader has to check. */
export const TEAM_SNIPPET = "The round: people, paths, mail, and the seat's read.";

/** When, in what order, and what never to put on the wire. */
export const TEAM_GUIDELINES = [
	"Mail waits for the peer's next turn.",
	"`event` for a change a peer needs; `ask` for an answer.",
	"Never put credentials or secrets in a bus message.",
	"A discarded message cannot be recovered.",
];
