/**
 * The `card` tool's output schema: the shape of its `structuredContent` mirror.
 *
 * The mirror is `mirrorResult(details)`'s JSON-safe copy of the same state the transcript's
 * renderer reads. The shared records come from `tool/wire.ts`, so the card's record, the actor and
 * the delivery failure are one schema across both tools.
 */

import { Type } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { CARD_ACTIONS } from "../tool/verbs.ts";
import {
	ActorSchema,
	CardSchema,
	DeliveryFailureSchema,
	RoundSummarySchema,
	VerificationSchema,
} from "../tool/wire.ts";

const ArchivedFailure = Type.Object({
	card: Type.String(),
	error: Type.String(),
});

const ArchiveOutcome = Type.Object({
	moved: Type.Array(Type.String()),
	kept: Type.Array(Type.String()),
	held: Type.Array(Type.String()),
	bound: Type.Optional(Type.String()),
	failed: Type.Array(ArchivedFailure),
	already: Type.Optional(Type.String()),
});

export const CardOutput = Type.Object({
	action: StringEnum(CARD_ACTIONS),
	me: ActorSchema,
	error: Type.Optional(Type.String()),
	code: Type.Optional(Type.String()),
	mine: Type.Optional(Type.Boolean()),
	narrowed: Type.Optional(Type.Boolean()),
	cards: Type.Optional(Type.Array(CardSchema)),
	card: Type.Optional(CardSchema),
	delivered: Type.Optional(Type.Array(Type.String())),
	failed: Type.Optional(Type.Array(DeliveryFailureSchema)),
	notListening: Type.Optional(Type.Array(Type.String())),
	quiet: Type.Optional(Type.Array(Type.String())),
	sign: Type.Optional(StringEnum(["approve", "review"] as const)),
	verified: Type.Optional(VerificationSchema),
	round: Type.Optional(RoundSummarySchema),
	dropped: Type.Optional(Type.String()),
	archive: Type.Optional(ArchiveOutcome),
	told: Type.Optional(Type.String()),
	held: Type.Optional(Type.String()),
});
