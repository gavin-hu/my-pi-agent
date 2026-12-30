/**
 * The round's tool, as the extensions outside `extensions/team` call it — `team` since #1607.
 *
 * `team` and `card` are the user's surface for the round; the bus is the transport
 * underneath, and neither may import it. So the one place
 * that turns a call into a typed answer lives here, next to the tool's name in
 * `lib/tool-names.ts` — two copies would be two copies of the details-shape
 * knowledge, and a bus that renamed a field would be broken in one of them.
 *
 * There is one transport: `pi.events`. Pi hands an extension three kinds of context — a
 * tool's, a command's, and an event handler's — and only the first has `ctx.executeTool`, so
 * a nested call is the one thing a caller cannot count on. `join`, `leave`, `send`, the
 * roster, and the claim/release pair each ask a channel instead, and the bus answers with the
 * shapes in this module: no caller reads a tool result, so no caller validates half of a
 * `details` record it cannot see the other half of.
 *
 * The request also carries the two doors with no nested call at all: `/board sign` tells a
 * card's owner its gate was signed through the send channel — `lib/mode-entry.ts` exists for
 * the same gap — and `before_agent_start` re-claims a resumed session's paths through the
 * claim channel.
 *
 * Every function returns a result and none throws: "the bus is not loaded", "a plan
 * is open", and "that label is taken" are all answers a caller reports, not reasons
 * to abandon a board write or a card operation that has nothing to do with the bus.
 *
 * This module is the *caller* side only. Reading the bus's records from disk is
 * `session-roster.ts`, which is what works when the bus is not loaded at all.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type BusAnswer, requestOverBus } from "@gavin-hu/pi-bytefly/lib/host/bus-request.ts";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { MessageKind } from "./mail.ts";
import type { SessionDetails } from "./details.ts";
import type { SessionRecord } from "./record.ts";
import type { PeerRow } from "./roster.ts";

/** Whether a session is listening for mail, and whether it raises a turn. */
export interface Watching {
	armed: boolean;
	wake: boolean;
}

/**
 * One session the bus lists, as addressing reads it.
 *
 * `lib/session-roster.ts`'s row rather than a shape of its own: the rule that resolves a name lives
 * there, and a second opinion about what a peer is would be a second answer to the one question.
 * The difference is only where the fields are read from — the roster opens the bus's files, this
 * module asks the `team` tool — so the two have to agree field for field, which one type says.
 * `state` is the bus's own judgement here: the status payload carries it (`session-bus/types.ts`),
 * and a caller that reports what a send reached needs it, because a message file written for a
 * record whose heartbeat aged out was not handed to anybody known to be there.
 */
export type Peer = PeerRow;

/**
 * What registering did: the row this process now serves, or why it did not.
 *
 * The record rather than a flattened pair: the id inside it is the handle a caller cannot know — a
 * `/new` keeps the row the previous transcript minted (#915) — and the words a line prints are the
 * caller's to read out of it.
 */
export type Registered = { ok: true; record: SessionRecord } | { ok: false; error: string };

/**
 * One recipient a message could not be written for.
 *
 * A send is one file per inbox, so a failure part-way through a broadcast leaves the peers
 * written before it holding the message. What a caller is told is therefore two lists.
 */
export interface DeliveryFailure {
	label: string;
	error: string;
}

/**
 * The one sentence for the peers a message did not reach.
 *
 * `team send` and the three `team` verbs print it, so it lives here: two copies are how
 * a label one of them forgot to sanitize reaches a rendered frame.
 */
export function notDeliveredLine(failed: readonly DeliveryFailure[]): string | undefined {
	if (failed.length === 0) return undefined;
	const who = failed.map((entry) => `${sanitizeLine(entry.label)} (${sanitizeLine(entry.error)})`).join(", ");
	return `Not delivered to ${who}.`;
}

/** EventBus channel on which a caller asks `session-bus` to register this session. */
export const SESSION_REGISTER_REQUEST = "my-pi-agent/session-register/request";

/** EventBus channel on which a caller asks `session-bus` to send its message for it. */
export const SESSION_SEND_REQUEST = "my-pi-agent/session-send/request";

/**
 * What a register asks for: how to listen, and the extensions' half of the record.
 *
 * No address and no name: the bus derives the one from what the session is, and a teammate's name
 * lives in `details` under the key of the extension that owns it (#1098) — this seam stores the
 * block and never reads inside it.
 */
export interface RegisterInput {
	wake?: boolean;
	listen?: boolean;
	details?: SessionDetails;
}

/** What a caller sends on {@link SESSION_REGISTER_REQUEST}. */
export interface RegisterRequest {
	/** The caller's context; the bus starts and writes through it. */
	ctx: ExtensionContext;
	/** How to listen, and what to put on the record. */
	input: RegisterInput;
	/** Claimed once, with what the bus answered; the caller settles on that claim. */
	respond(result: BusAnswer<Registered>): void;
}

/**
 * What a send did.
 *
 * `ok` is the bus's own answer to "did anyone get this": a total failure is `ok: false`,
 * because no recipient can be told a message landed. A partial one is a success carrying
 * the peers a file could not be written for, which is the only case that needs saying — so
 * `delivered` on a success is at least one label, and a caller reading it needs no fallback.
 */
/** What a role-addressed send resolved, carried through the request door. */
export interface SendResolved {
	address: string;
	outcome: "session" | "unheld" | "human";
	recipients: string[];
}

export type SendResult =
	| { ok: true; delivered: string[]; failed: DeliveryFailure[]; resolved?: SendResolved }
	| { ok: false; error: string };

/**
 * What one send is worth saying to a caller: its labels, or why nobody got it.
 *
 * Nothing delivered is a failure, because no recipient can be told a message landed, and a
 * fan-out that missed some peers is a success carrying them. One body, because two doors
 * report one send — the `team` tool's own action and the request a command makes — and a
 * caller must read the same answer whichever it asked through.
 */
export function sendOutcome(sent: {
	delivered: readonly string[];
	failed: readonly DeliveryFailure[];
	resolved?: SendResolved;
}): SendResult {
	const parked = sent.resolved?.outcome === "unheld" && sent.failed.length === 0;
	if (sent.delivered.length === 0 && !parked) {
		return { ok: false, error: notDeliveredLine(sent.failed) ?? "no recipient could be written." };
	}
	return {
		ok: true,
		delivered: [...sent.delivered],
		failed: [...sent.failed],
		...(sent.resolved === undefined ? {} : { resolved: sent.resolved }),
	};
}

/**
 * The one bus seam a door uses: one send, and the sessions the bus lists.
 *
 * `team` asks both halves; `card` takes this for the send and reads a card's peers from
 * the roster, because a board whose bus is not loaded still draws the team. One
 * injection point either way, so a suite fakes one shape rather than two wrappers over one call,
 * and both methods take any context — a command's as readily as a tool's.
 */
export interface Deliver {
	send(ctx: ExtensionContext, input: SendInput): Promise<SendResult>;
	peers(ctx: ExtensionContext): Promise<Peer[] | undefined>;
}

/** The production seam, bound to one extension's `pi`. */
export function createDeliver(pi: Pick<ExtensionAPI, "events" | "getAllTools">): Deliver {
	return {
		send: (ctx, input) => send(pi, ctx, input),
		peers: (ctx) => listPeers(pi, ctx),
	};
}

/** One message to send: its kind, who to, and the text. */
export interface SendInput {
	kind: MessageKind;
	to: string;
	text: string;
	/** A name for this message: a resend with the same key folds into the copy still waiting. */
	key?: string;
	/** The message or ask id this one answers. */
	replyTo?: string;
	/** What the message is about: the sender's own spelling — a card's `#673`, a branch, a phrase. */
	about?: string;
}

/**
 * What a send asks of the bus: the caller's context, the message, and the door it answers on.
 *
 * The bus starts through this context, so a command's send is a tool's send with one hop in
 * between, and the answer is the same {@link SendResult} either way.
 */
export interface SessionSendRequest {
	ctx: ExtensionContext;
	input: SendInput;
	respond(result: BusAnswer<SendResult>): void;
}

/**
 * How an extension registers its session, whatever kind of context it is holding.
 *
 * The round's doors ask — `card` when a page opens or a card is claimed, `team` for `/team join` —
 * and both hold a command or a tool context, so the request is the one transport that works from
 * either.
 */
export interface Register {
	/** Register this session, listening as the request says. Never throws. */
	register(ctx: ExtensionContext, input?: RegisterInput): Promise<Registered>;
}

/** The production register, bound to one extension's `pi`. */
export function createRegister(pi: Pick<ExtensionAPI, "events" | "getAllTools">): Register {
	return {
		register: (ctx, input) => register(pi, ctx, input ?? {}),
	};
}

/**
 * What a caller is told when there is no bus to join: one sentence on both paths.
 *
 * Exported because a caller's next move depends on telling it from a refusal: no bus is an
 * extension that is off, so the door a reader would reach for refuses in the same words.
 */
export const NO_BUS_ERROR = "the session bus is not loaded";

/**
 * What a caller is told when the bus is loaded and did not answer within the handshake's bound.
 *
 * The other half of {@link NO_BUS_ERROR}: that one names an extension to turn on, and this one is
 * reached only when it is already on, so it says what happened rather than what to switch on.
 */
const NO_ANSWER_ERROR = "the session bus did not answer.";

/** The refusal arm every sentence-bearing result union carries. */
interface Refusal {
	ok: false;
	error: string;
}

/** The three answers a request makes when no listener can answer it. */
interface Refusals {
	/** A bus that is off: nobody was listening on the channel. */
	unclaimed(): Refusal;
	/** A listener that claimed the request and then threw. */
	failed(error: unknown): Refusal;
	/** A listener that claimed the request and never answered it, past the handshake's bound. */
	timedOut(): Refusal;
}

/**
 * The refusal every sentence-bearing verb shares, written once.
 *
 * Each channel's result type carries `{ ok: false, error: string }` as its refusal arm, so the object
 * spreads into its request without a cast; the sentences stay one copy rather than five.
 */
function refusals(): Refusals {
	return {
		unclaimed: () => ({ ok: false, error: NO_BUS_ERROR }),
		failed: (error) => ({ ok: false, error: messageOf(error) }),
		timedOut: () => ({ ok: false, error: NO_ANSWER_ERROR }),
	};
}

/** The roster's own: a bus that cannot answer is nothing to say, which is not an empty team. */
function silence(): { unclaimed(): undefined; failed(): undefined; timedOut(): undefined } {
	return { unclaimed: () => undefined, failed: () => undefined, timedOut: () => undefined };
}

/**
 * The session bus's explicit capability marker.
 *
 * `registerMail` marks the extension's `pi` instance when the bus half registers; callers ask that
 * fact instead of inspecting the model's tool roster, which is a visibility decision that can change
 * without the bus existing or disappearing. A per-entry WeakSet keeps the marker on the instance the
 * entry wired, with nothing left behind when that instance goes away.
 */
const BUS_LOADED = new WeakSet<object>();

/** Mark this extension instance's session bus as registered. */
export function markBusLoaded(pi: object): void {
	BUS_LOADED.add(pi);
}

/**
 * Whether this extension instance has the session bus registered.
 *
 * The difference a caller acts on: no bus is a sentence a board still works through, while a
 * bus that refused is a failure worth reporting. One probe, so every caller cannot disagree about
 * what "not loaded" means.
 */
export function busLoaded(pi: object): boolean {
	return BUS_LOADED.has(pi);
}

/**
 * Register this session on the bus: a row of its own, the details it handed over, and a watch.
 *
 * One call for both halves, because that is one act — see `register` in `mail/register.ts` —
 * and one transport for both kinds of caller: the request travels on `pi.events` and the bus
 * answers it.
 *
 * With no bus loaded there is no listener, so the answer is the sentence the caller reports rather
 * than a promise that never settles: the `team` tool's presence is checked here, and the shared
 * handshake refuses the same way if a bus is loaded but listening for nothing.
 */
export async function register(
	pi: Pick<ExtensionAPI, "events" | "getAllTools">,
	ctx: ExtensionContext,
	input: RegisterInput = {},
): Promise<Registered> {
	if (!busLoaded(pi)) return { ok: false, error: NO_BUS_ERROR };
	return requestOverBus<Registered, RegisterRequest>(pi, {
		channel: SESSION_REGISTER_REQUEST,
		payload: (respond) => ({ ctx, input, respond }),
		...refusals(),
	});
}

/** EventBus channel on which a caller asks `session-bus` to take this session off the bus. */
export const SESSION_UNREGISTER_REQUEST = "my-pi-agent/session-unregister/request";

/**
 * What unregistering did: the row it removed, or a session the bus never recorded.
 *
 * `ok` with `removed: false` is a session that was on no bus to leave — the truth a caller reports,
 * not a failure: nothing is left to give up, which is what the person asked for.
 */
export type Unregistered =
	| { ok: true; removed: true; record: SessionRecord; released: string[] }
	| { ok: true; removed: false }
	| { ok: false; error: string };

/** What a caller sends on {@link SESSION_UNREGISTER_REQUEST}. */
export interface UnregisterRequest {
	/** The caller's context. */
	ctx: ExtensionContext;
	/** Claimed once, with what the bus answered; the caller settles on that claim. */
	respond(result: BusAnswer<Unregistered>): void;
}

/**
 * How an extension takes its session off the bus, whatever kind of context it is holding.
 *
 * A second seam beside {@link Register} rather than a third method on it: a caller that only
 * unregisters has no register to give, and every suite faking a register would otherwise owe an
 * unregister it never asks for.
 */
export interface Unregister {
	/** Take this session off the bus. Never throws. */
	unregister(ctx: ExtensionContext): Promise<Unregistered>;
}

/** The production unregister, bound to one extension's `pi`. */
export function createUnregister(pi: Pick<ExtensionAPI, "events" | "getAllTools">): Unregister {
	return { unregister: (ctx) => unregister(pi, ctx) };
}

/**
 * Unregister: the bus drops this session's row, its claims, and its watch.
 *
 * No `start` is asked first, the way a register asks for one: a start mints the record, and a person
 * asking to leave must not be registered by the act of leaving. A session the bus never started
 * answers with nothing to give up.
 *
 * With no bus loaded the caller reads the sentence rather than waiting for a listener that is not
 * there, as {@link register} does — a leave is a door of the same team, so it fails in the same words.
 */
export async function unregister(
	pi: Pick<ExtensionAPI, "events" | "getAllTools">,
	ctx: ExtensionContext,
): Promise<Unregistered> {
	if (!busLoaded(pi)) return { ok: false, error: NO_BUS_ERROR };
	return requestOverBus<Unregistered, UnregisterRequest>(pi, {
		channel: SESSION_UNREGISTER_REQUEST,
		payload: (respond) => ({ ctx, respond }),
		...refusals(),
	});
}

/** EventBus channel on which a caller asks `session-bus` for the sessions it lists. */
export const SESSION_STATUS_REQUEST = "my-pi-agent/session-status/request";

/**
 * What the roster asks of the bus: the caller's context — the bus starts through it, as it does
 * for a join — and the door the rows answer on.
 *
 * The answer is {@link Peer}, not the bus's `SessionStatus`: `listening` is `watching.armed`
 * flattened by the session that owns the record, so a caller never flattens a field it only reads
 * over a channel.
 */
export interface SessionStatusRequest {
	ctx: ExtensionContext;
	respond(result: BusAnswer<Peer[] | undefined>): void;
}

/**
 * Every session the bus lists, or `undefined` when it cannot answer.
 *
 * Named `listPeers` rather than `peers` so it cannot be mistaken for a caller's own
 * formatting helper — `wechat`'s doctor has one — and a caller reads the verb.
 *
 * A caller renders "the record does not say" differently from "nobody is here", so a
 * failed read is not an empty list.
 */
export async function listPeers(
	pi: Pick<ExtensionAPI, "events" | "getAllTools">,
	ctx: ExtensionContext,
): Promise<Peer[] | undefined> {
	if (!busLoaded(pi)) return undefined;
	return requestOverBus<Peer[] | undefined, SessionStatusRequest>(pi, {
		channel: SESSION_STATUS_REQUEST,
		payload: (respond) => ({ ctx, respond }),
		...silence(),
	});
}

/**
 * Send one message, and report the labels a message file was written for.
 *
 * One channel whatever context the caller holds: the bus starts through it and settles the
 * message's own fields in one place, so a tool's send and a command's are the same call. Never
 * throws.
 */
export async function send(
	pi: Pick<ExtensionAPI, "events" | "getAllTools">,
	ctx: ExtensionContext,
	input: SendInput,
): Promise<SendResult> {
	if (!busLoaded(pi)) return { ok: false, error: NO_BUS_ERROR };
	return requestOverBus<SendResult, SessionSendRequest>(pi, {
		channel: SESSION_SEND_REQUEST,
		payload: (respond) => ({ ctx, input, respond }),
		...refusals(),
	});
}

/** EventBus channel on which a caller asks `session-bus` to claim paths for it. */
export const SESSION_CLAIM_REQUEST = "my-pi-agent/session-claim/request";

/** EventBus channel on which a caller asks `session-bus` to release its claims. */
export const SESSION_RELEASE_REQUEST = "my-pi-agent/session-release/request";

/** One path another session already holds, as the bus reports it. */
export interface ClaimConflict {
	path: string;
	owner: string;
	ownerLabel: string;
}

/**
 * What claiming a card's paths did.
 *
 * A conflict is not a failure: the paths were asked for and somebody else holds them, which is
 * the fact the caller reports. The claim itself is all-or-nothing — the bus touches no file
 * when any path is taken — so `claimed` is empty whenever `conflicts` is not.
 */
export type ClaimPathsResult =
	| { ok: true; claimed: string[]; conflicts: ClaimConflict[] }
	| { ok: false; error: string };

/** What releasing them did. `notOwned` is ordinary: nothing was held under that path. */
export type ReleasePathsResult = { ok: true; released: string[]; notOwned: string[] } | { ok: false; error: string };

/** What a claim asks of the bus when the caller's context cannot make a nested call. */
export interface SessionClaimRequest {
	/** The caller's context; the bus starts through it, as it does for a join. */
	ctx: ExtensionContext;
	paths: readonly string[];
	/** Claimed once, with what the bus answered. */
	respond(result: BusAnswer<ClaimPathsResult>): void;
}

/** What a release asks of the bus, on the same terms. */
export interface SessionReleaseRequest {
	ctx: ExtensionContext;
	paths: readonly string[];
	respond(result: BusAnswer<ReleasePathsResult>): void;
}

/**
 * Claim paths for this session, as the board holds the files a card names.
 *
 * One transport, and it is the one the board's re-claim needs: it runs in `before_agent_start`,
 * which has no `executeTool`, and that gap is what once made it answer "needs a tool context" and
 * do nothing. The empty list short-circuits, because most cards name no paths and the bus's answer
 * would be "Nothing claimed." either way.
 */
export async function claimPaths(
	pi: Pick<ExtensionAPI, "events" | "getAllTools">,
	ctx: ExtensionContext,
	paths: readonly string[],
): Promise<ClaimPathsResult> {
	if (paths.length === 0) return { ok: true, claimed: [], conflicts: [] };
	if (!busLoaded(pi)) return { ok: false, error: NO_BUS_ERROR };
	return requestOverBus<ClaimPathsResult, SessionClaimRequest>(pi, {
		channel: SESSION_CLAIM_REQUEST,
		payload: (respond) => ({ ctx, paths: [...paths], respond }),
		...refusals(),
	});
}

/** Release this session's claims on `paths`. Not holding one is an answer, not a failure. */
export async function releasePaths(
	pi: Pick<ExtensionAPI, "events" | "getAllTools">,
	ctx: ExtensionContext,
	paths: readonly string[],
): Promise<ReleasePathsResult> {
	if (paths.length === 0) return { ok: true, released: [], notOwned: [] };
	if (!busLoaded(pi)) return { ok: false, error: NO_BUS_ERROR };
	return requestOverBus<ReleasePathsResult, SessionReleaseRequest>(pi, {
		channel: SESSION_RELEASE_REQUEST,
		payload: (respond) => ({ ctx, paths: [...paths], respond }),
		...refusals(),
	});
}
