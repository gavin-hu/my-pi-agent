/**
 * The `team` tool's output schema: the shape of its `structuredContent` mirror.
 *
 * The mirror is `mirrorResult(details)`'s JSON-safe copy of `TeamToolDetails`. Shared records come
 * from `tool/wire.ts`; the tool's own result fields stay typed here.
 */

import { Type } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { TEAM_ACTIONS } from "../tool/verbs.ts";
import {
	ActorSchema,
	BusMessageSchema,
	DeliveryFailureSchema,
	KeptMailSchema,
	RoleResolutionSchema,
	SeatFactsSchema,
	SessionStatusSchema,
} from "../tool/wire.ts";

export const TeamOutput = Type.Object({
	action: StringEnum([...TEAM_ACTIONS, "unknown"] as const),
	me: Type.Optional(ActorSchema),
	name: Type.Optional(Type.String()),
	claimed: Type.Optional(Type.Array(Type.String())),
	held: Type.Optional(Type.Array(Type.String())),
	released: Type.Optional(Type.Array(Type.String())),
	notOwned: Type.Optional(Type.Array(Type.String())),
	status: Type.Optional(SessionStatusSchema),
	facts: Type.Optional(SeatFactsSchema),
	delivered: Type.Optional(Type.Array(Type.String())),
	failed: Type.Optional(Type.Array(DeliveryFailureSchema)),
	resolved: Type.Optional(RoleResolutionSchema),
	messageId: Type.Optional(Type.String()),
	askId: Type.Optional(Type.String()),
	messages: Type.Optional(Type.Array(BusMessageSchema)),
	unreadable: Type.Optional(Type.Array(Type.String())),
	after: Type.Optional(Type.String()),
	before: Type.Optional(Type.String()),
	discarded: Type.Optional(Type.Array(Type.String())),
	kept: Type.Optional(Type.Array(KeptMailSchema)),
	cleared: Type.Optional(Type.Array(Type.String())),
	error: Type.Optional(Type.String()),
	code: Type.Optional(Type.String()),
});
