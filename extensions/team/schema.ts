/**
 * The `team` tool's parameters: four actions, two of them over one card.
 *
 * `assign` names the peer a handoff goes to and `offer` takes a card; `ask` names the peer to
 * question; `seat` takes, hands or drops the board's seat and names no card. The two card verbs take
 * the card the way `board` does — `4` or `#4` — because a lead reads ids off the same board, and
 * `ask` and `seat` take none at all, which is why `card` is optional here and checked per verb.
 */

import { Type } from "typebox";
import { MAX_LABEL } from "../../lib/session-address.ts";
import { MAX_MESSAGE_TEXT } from "../../lib/session-mail.ts";
import { StringEnum } from "../../lib/tool-schema.ts";
import { SEAT_VERBS, TEAM_ACTIONS } from "./types.ts";

export const TeamParams = Type.Object({
	action: StringEnum(TEAM_ACTIONS, {
		// What a parameter can say that the description cannot: the fields each verb reads. The
		// sentences were here once, and the copy drifted from the description before anything drew
		// a line between them — one surface cannot disagree with itself.
		description:
			"`assign` and `offer` take a `card`; `ask` takes `to`; `seat` takes `verb` — what each does is in the description.",
	}),
	card: Type.Optional(
		Type.String({ description: 'The card to act on, e.g. "4" or "#4"; `ask` and `seat` take none.' }),
	),
	to: Type.Optional(
		Type.String({
			maxLength: MAX_LABEL,
			description: "`assign`, `ask` or `seat hand`: the peer — a teammate's name or id, as `/team` lists them.",
		}),
	),
	note: Type.Optional(
		Type.String({
			maxLength: MAX_MESSAGE_TEXT,
			description: "`assign` or `offer`: a line to include, e.g. what to do first.",
		}),
	),
	question: Type.Optional(
		Type.String({
			maxLength: MAX_MESSAGE_TEXT,
			description:
				"`ask`: what to ask, one line; defaults to asking how it is going. The ask carries its own id, and the reply opens with `re: <id>`.",
		}),
	),
	verb: Type.Optional(StringEnum(SEAT_VERBS, { description: "`seat`: `take` (the default), `hand` or `drop`." })),
	steal: Type.Optional(
		Type.Boolean({ description: "`seat take`: displace a live holder — it is told, and can take it back." }),
	),
});
