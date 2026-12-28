/**
 * The `team` tool's parameters and published words.
 *
 * One action-shaped tool keeps the prompt surface small: the parameter schema, the description
 * built from the verb table, the one-line snippet, and the guidelines a model reads when the tool
 * is active. `tools.ts` registers the tool and runs the verbs; this leaf owns what the surface
 * declares.
 */

import type { Static } from "typebox";
import { Type } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { ROUND_SCOPE } from "../tool/round.ts";
import { TEAM_ACTIONS, TEAM_VERBS, verbHelp } from "../tool/verbs.ts";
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

/**
 * The reference rules, as the schema states them.
 *
 * A schema is not decoration: Pi validates a tool call's arguments against it before `execute`,
 * so `key` and `replyTo` are refused here — before any record is touched — with the same pattern
 * `normalizeKey`/`normalizeReplyTo` hold. `about` gets the length and nothing else, because its
 * alphabet belongs to whatever built the id.
 */
const REFERENCE_SCHEMA = { maxLength: MAX_REFERENCE, pattern: REFERENCE_PATTERN.source } as const;

export const TeamParams = Type.Object({
	action: StringEnum(TEAM_ACTIONS, { description: "One of the verbs the description lists." }),
	name: Type.Optional(
		Type.String({
			maxLength: MAX_LABEL,
			description:
				"`join`/`name`: the word this session answers to; must be one of the team's stated names (omit on `join` to draw a free one).",
		}),
	),
	to: Type.Optional(
		Type.String({
			maxLength: MAX_LABEL,
			description: '`send`: an address/id, `*` (only with `kind: "event"`), or a role: `lead`, `reviewer`, `person`.',
		}),
	),
	text: Type.Optional(
		Type.String({
			maxLength: MAX_MESSAGE_TEXT,
			description: "`send`: required except for `ask`, which may omit it for the default question.",
		}),
	),
	kind: Type.Optional(
		StringEnum(MESSAGE_KINDS, {
			description:
				"Default: message. `ask` needs an armed watch and is answered with `replyTo`; `event` is the only kind a `*` broadcast accepts; `handoff` needs `about`.",
		}),
	),
	reason: Type.Optional(
		Type.String({
			description: `\`send\` to \`person\`: escalation reason (${ESCALATION_REASONS.join("|")}), required; refused for any other address.`,
		}),
	),
	key: Type.Optional(
		Type.String({
			description:
				"`send` for `message`/`event`/`handoff`: names the body; a resend folds in. `ask` mints its own key.",
			...REFERENCE_SCHEMA,
		}),
	),
	replyTo: Type.Optional(
		Type.String({ description: '`send` with `kind: "message"`: an ask you saw.', ...REFERENCE_SCHEMA }),
	),
	about: Type.Optional(
		Type.String({
			description: "`send`: a card or phrase; required for a `handoff`.",
			maxLength: MAX_REFERENCE,
		}),
	),
	paths: Type.Optional(
		Type.Array(Type.String(), {
			minItems: MIN_PATHS,
			maxItems: MAX_CLAIM_PATHS,
			description: "`send`/`claim`/`unclaim`: repo-relative paths; a `claim` locks them.",
		}),
	),
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_LIMIT, description: "`read`: page size (20)." })),
	after: Type.Optional(Type.String({ maxLength: MAX_CURSOR, description: "`read`: newer; not with `before`." })),
	before: Type.Optional(Type.String({ maxLength: MAX_CURSOR, description: "`read`: older; not with `after`." })),
	id: Type.Optional(Type.String({ maxLength: MAX_CURSOR, description: "`withdraw`: the id `send` answered with." })),
	ids: Type.Optional(
		Type.Array(Type.String(), { maxItems: MAX_DISCARD, description: "`discard`: ids `status` or `read` printed." }),
	),
});

export type SessionArgs = Static<typeof TeamParams>;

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

/** When, in what order, and what never to put on the wire. */ export const TEAM_GUIDELINES = [
	"Mail waits for the peer's next turn.",
	"`event` for a change a peer needs; `ask` for an answer.",
	"Never put credentials or secrets in a bus message.",
	"A discarded message cannot be recovered.",
];
