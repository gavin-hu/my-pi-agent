/**
 * The `card` tool's output schema: the shape of its `structuredContent` mirror.
 *
 * The mirror is `mirrorResult(details)`'s JSON-safe copy of the same state the transcript's
 * renderer reads. The fields the tool states itself are typed here — the verb, the actor, the
 * archive outcome, the delivery failures — while the board's own records (`Card`,
 * `RoundSummary`) stay open records rather than a second schema that could drift from the
 * store's.
 */

import { Type } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { CARD_ACTIONS } from "@gavin-hu/pi-bytefly/lib/record/workflow/actions.ts";

const Actor = Type.Object({
	id: Type.Optional(Type.String()),
	label: Type.String(),
	seat: Type.Optional(StringEnum(["held"] as const)),
});

const DeliveryFailure = Type.Object({
	label: Type.String(),
	error: Type.String(),
});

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

/** One board or session record, from the store's own JSON: fields stay open by design. */
const RecordShape = Type.Record(Type.String(), Type.Unknown());

export const CardOutput = Type.Object({
	action: StringEnum(CARD_ACTIONS),
	me: Actor,
	error: Type.Optional(Type.String()),
	mine: Type.Optional(Type.Boolean()),
	narrowed: Type.Optional(Type.Boolean()),
	cards: Type.Optional(Type.Array(RecordShape)),
	card: Type.Optional(RecordShape),
	delivered: Type.Optional(Type.Array(Type.String())),
	failed: Type.Optional(Type.Array(DeliveryFailure)),
	notListening: Type.Optional(Type.Array(Type.String())),
	quiet: Type.Optional(Type.Array(Type.String())),
	sign: Type.Optional(StringEnum(["approve", "review"] as const)),
	round: Type.Optional(RecordShape),
	dropped: Type.Optional(Type.String()),
	archive: Type.Optional(ArchiveOutcome),
	told: Type.Optional(Type.String()),
	held: Type.Optional(Type.String()),
});
