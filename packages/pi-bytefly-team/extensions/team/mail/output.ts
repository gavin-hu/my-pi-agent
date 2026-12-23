/**
 * The `team` tool's output schema: the shape of its `structuredContent` mirror.
 *
 * The mirror is `mirrorResult(details)`'s JSON-safe copy of `SessionDetails`: the fields the
 * tool itself states are typed here, while the bus's records (`SessionStatus`, `BusMessage`,
 * role resolution) stay open records rather than a second schema that could drift from the
 * bus's own.
 */

import { Type } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { TEAM_ACTIONS } from "@gavin-hu/pi-bytefly/lib/record/workflow/actions.ts";

const Actor = Type.Object({
	id: Type.Optional(Type.String()),
	label: Type.String(),
	seat: Type.Optional(StringEnum(["held"] as const)),
});

const DeliveryFailure = Type.Object({
	label: Type.String(),
	error: Type.String(),
});

/** One bus record, from the bus's own JSON: fields stay open by design. */
const RecordShape = Type.Record(Type.String(), Type.Unknown());

export const TeamOutput = Type.Object({
	action: StringEnum(TEAM_ACTIONS),
	me: Type.Optional(Actor),
	name: Type.Optional(Type.String()),
	claimed: Type.Optional(Type.Array(Type.String())),
	held: Type.Optional(Type.Array(Type.String())),
	released: Type.Optional(Type.Array(Type.String())),
	notOwned: Type.Optional(Type.Array(Type.String())),
	status: Type.Optional(RecordShape),
	delivered: Type.Optional(Type.Array(Type.String())),
	failed: Type.Optional(Type.Array(DeliveryFailure)),
	resolved: Type.Optional(RecordShape),
	messageId: Type.Optional(Type.String()),
	askId: Type.Optional(Type.String()),
	messages: Type.Optional(Type.Array(RecordShape)),
	unreadable: Type.Optional(Type.Array(Type.String())),
	after: Type.Optional(Type.String()),
	before: Type.Optional(Type.String()),
	discarded: Type.Optional(Type.Array(Type.String())),
	kept: Type.Optional(Type.Array(RecordShape)),
	cleared: Type.Optional(Type.Array(Type.String())),
	error: Type.Optional(Type.String()),
});
