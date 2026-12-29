/**
 * The round's shared wire schemas: what a tool mirror, the seat read and the card record mean.
 *
 * One schema per shared record, reused by both tool output mirrors and by the cross-area seat seam
 * rather than spelled again in each consumer. Nested records whose inner shape another area owns stay
 * open objects (a JSON object accepts additional properties) instead of `Record<string, Unknown>`
 * placeholders; the fields this pack reads are typed here.
 */

import type { Static } from "typebox";
import { Type } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";

const LANE_VALUES = ["backlog", "plan", "execute", "blocked", "done"] as const;
const PRIORITY_VALUES = ["high", "normal", "low"] as const;
const CARD_TYPE_VALUES = ["feature", "bug", "refactor", "docs", "test", "chore"] as const;
const MESSAGE_KIND_VALUES = ["message", "event", "ask", "handoff"] as const;

/** A JSON object whose fields another module owns; extra keys are expected and kept. */
export const OpenObjectSchema = Type.Object({});

export const ActorSchema = Type.Object({
	id: Type.Optional(Type.String()),
	label: Type.String(),
	seat: Type.Optional(StringEnum(["held"] as const)),
	member: Type.Optional(Type.Boolean()),
});
export type WireActor = Static<typeof ActorSchema>;

export const DeliveryFailureSchema = Type.Object({
	label: Type.String(),
	error: Type.String(),
});
export type WireDeliveryFailure = Static<typeof DeliveryFailureSchema>;

const CardOwnerSchema = Type.Object({
	id: Type.Optional(Type.String()),
	label: Type.String(),
	handoff: Type.Optional(OpenObjectSchema),
});

const CardNoteSchema = Type.Object({
	by: Type.String(),
	at: Type.Number(),
	text: Type.String(),
});

const CardTransitionSchema = Type.Object({
	lane: StringEnum(LANE_VALUES),
	at: Type.Number(),
	by: Type.Optional(Type.String()),
});

/** One board card as the store's record reads; nested sign/contract records stay open objects. */
export const CardSchema = Type.Object({
	v: Type.Integer(),
	id: Type.String(),
	title: Type.String(),
	lane: StringEnum(LANE_VALUES),
	owner: Type.Optional(CardOwnerSchema),
	paths: Type.Array(Type.String()),
	planPath: Type.Optional(Type.String()),
	planDigest: Type.Optional(Type.String()),
	contract: Type.Optional(OpenObjectSchema),
	review: Type.Optional(OpenObjectSchema),
	landed: Type.Optional(Type.Object({ sha: Type.String(), at: Type.Number() })),
	landing: Type.Optional(OpenObjectSchema),
	waiting: Type.Optional(OpenObjectSchema),
	offeredAt: Type.Optional(Type.Number()),
	offeredTo: Type.Optional(CardOwnerSchema),
	priority: Type.Optional(StringEnum(PRIORITY_VALUES)),
	type: Type.Optional(StringEnum(CARD_TYPE_VALUES)),
	breaking: Type.Optional(Type.Boolean()),
	dependsOn: Type.Optional(Type.Array(Type.String())),
	notes: Type.Array(CardNoteSchema),
	notesDropped: Type.Number(),
	log: Type.Optional(Type.Array(CardTransitionSchema)),
	logDropped: Type.Optional(Type.Number()),
	rev: Type.Number(),
	createdAt: Type.Number(),
	updatedAt: Type.Number(),
	by: Type.String(),
});
export type WireCard = Static<typeof CardSchema>;

/** The lead's rollup over a board; its owner groups and counts are the round module's own fields. */
export const RoundSummarySchema = Type.Object({
	owners: Type.Array(OpenObjectSchema),
	ready: Type.Array(CardSchema),
	unassigned: Type.Array(CardSchema),
	shelved: Type.Array(CardSchema),
	unplanned: Type.Array(CardSchema),
	unapproved: Type.Array(CardSchema),
	unreviewed: Type.Array(CardSchema),
	blocked: Type.Array(CardSchema),
	landable: Type.Array(CardSchema),
	untold: Type.Array(CardSchema),
	requested: Type.Array(CardSchema),
	untouched: Type.Array(CardSchema),
	done: Type.Array(CardSchema),
	archivable: Type.Array(CardSchema),
});
export type WireRoundSummary = Static<typeof RoundSummarySchema>;

/** One message on the bus. */
export const BusMessageSchema = Type.Object({
	id: Type.String(),
	from: Type.String(),
	fromLabel: Type.String(),
	to: Type.String(),
	toLabel: Type.String(),
	toRole: Type.Optional(Type.String()),
	kind: StringEnum(MESSAGE_KIND_VALUES),
	text: Type.String(),
	key: Type.Optional(Type.String()),
	paths: Type.Optional(Type.Array(Type.String())),
	replyTo: Type.Optional(Type.String()),
	about: Type.Optional(Type.String()),
	at: Type.Number(),
});
export type WireBusMessage = Static<typeof BusMessageSchema>;

/** One kept mail row from a discard or withdraw answer. */
export const KeptMailSchema = Type.Object({
	id: Type.String(),
	reason: StringEnum(["held", "missing"] as const),
	holder: Type.Optional(Type.String()),
});

/** The one message copy a role word resolved to. */
export const RoleResolutionSchema = Type.Object({
	address: Type.String(),
	outcome: Type.String(),
	recipients: Type.Array(Type.String()),
});

/** What `team standing` prints. */
export const SessionStatusSchema = Type.Object({
	me: Type.Object({ id: Type.String(), label: Type.String() }),
	onBus: Type.Boolean(),
	roles: Type.Optional(Type.Array(OpenObjectSchema)),
	human: Type.Optional(Type.Array(OpenObjectSchema)),
	degraded: Type.Optional(Type.Array(Type.String())),
	sessions: Type.Array(OpenObjectSchema),
	unaccounted: Type.Optional(OpenObjectSchema),
	claims: Type.Array(OpenObjectSchema),
	unreadable: Type.Optional(Type.Array(Type.String())),
	watching: Type.Optional(Type.Object({ armed: Type.Boolean(), wake: Type.Boolean() })),
});
export type WireSessionStatus = Static<typeof SessionStatusSchema>;

/** The seat's facts, as the cross-area read carries them in details. */
export const SeatFactsSchema = Type.Object({
	standing: Type.Object({
		kind: StringEnum(["held", "absent", "unreadable"] as const),
		holder: Type.Optional(Type.String()),
		left: Type.Optional(Type.Number()),
		mine: Type.Optional(Type.Boolean()),
		work: Type.Optional(Type.Boolean()),
	}),
	authority: StringEnum(["person", "lead"] as const),
	approve: Type.Array(Type.String()),
	review: Type.Array(Type.String()),
	land: Type.Array(Type.String()),
	requested: Type.Array(Type.String()),
	untold: Type.Array(Type.String()),
	pool: Type.Array(Type.String()),
	ready: Type.Array(Type.String()),
	blocked: Type.Array(OpenObjectSchema),
	mail: Type.Number(),
	overdue: Type.Optional(OpenObjectSchema),
	peers: Type.Array(Type.String()),
	gates: Type.Object({ plan: Type.Number(), review: Type.Number(), land: Type.Number() }),
	escalations: Type.Array(OpenObjectSchema),
	dispatch: Type.Optional(Type.Array(OpenObjectSchema)),
});
export type SeatFacts = Static<typeof SeatFactsSchema>;

/** The seat read's structured details: the serving session and the four sections' facts. */
export const SeatReadDetailsSchema = Type.Object({
	action: StringEnum(["state"] as const),
	me: Type.Optional(ActorSchema),
	facts: Type.Optional(SeatFactsSchema),
	error: Type.Optional(Type.String()),
});
export type SeatReadDetails = Static<typeof SeatReadDetailsSchema>;

/** One recorded verification run, shared by the card record and the `verify` answer. */
export const VerificationSchema = Type.Object({
	cmd: Type.String(),
	exit: Type.Integer(),
	at: Type.Number(),
	sha: Type.Optional(Type.String()),
	tree: Type.Optional(Type.String()),
	root: Type.Optional(Type.String()),
	branch: Type.Optional(Type.String()),
	subject: Type.Optional(Type.String()),
	checkout: Type.Optional(Type.Boolean()),
	gate: Type.Optional(Type.Object({ cmd: Type.String(), exit: Type.Integer() })),
	reused: Type.Optional(Type.Object({ card: Type.String() })),
	behind: Type.Optional(Type.Object({ base: Type.String(), sha: Type.String() })),
	clean: Type.Optional(Type.Boolean()),
	dirty: Type.Optional(Type.Array(Type.String())),
	sizeGates: Type.Optional(OpenObjectSchema),
});
export type WireVerification = Static<typeof VerificationSchema>;
