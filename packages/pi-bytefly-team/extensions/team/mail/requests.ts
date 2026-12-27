/**
 * The bus's answer surface: the seven channels another extension asks it on.
 *
 * `board` and `team` sit above the bus and may not import it, and Pi loads each extension with its
 * own module cache, so a call between them is a request on `pi.events`. `lib/bus-request.ts` owns the
 * handshake; this module owns the answers, and they are one module because they are one subject and
 * one direction: a register and an unregister change this session's membership, a send carries the
 * message a signature or a notice is, a claim and a release are the paths a card holds, the
 * roster is what a caller addresses a name from, and the session label names a record for a
 * caller outside the round. One module rather than five also keeps the `session-bus` entry's
 * static graph inside the row it may only fall under.
 *
 * Every answer returns a result, including a failure, so a caller never waits on a listener that
 * threw. The *claim* is the answer, not the result: a listener that must start the bus answers with
 * the promise and stays claimed while it works, which is what keeps the caller's fallback from
 * settling a join that is still happening.
 *
 * Three decisions live here rather than in the requests:
 *
 * - A register starts the bus and an unregister does not. A start mints the record, and a person
 *   asking to leave must not be registered by the act of leaving.
 * - A register writes the watch the request asked for and the details block it was handed, and
 *   nothing about a word: that is derived from what the session is, and a teammate's name lives in
 *   the details under the key of the extension that owns it (#1098).
 * - The roster covers itself. `listening` is `watching.armed`, flattened here by the session that
 *   owns the record, so no caller flattens a field it only reads over a channel — and a bus that
 *   cannot answer is `undefined`, which a caller draws differently from an empty team.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { answerOn } from "@gavin-hu/pi-bytefly/lib/host/bus-request.ts";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { SESSION_LABEL_REQUEST, type SessionLabelRequest } from "@gavin-hu/pi-bytefly/lib/record/session/label.ts";
import {
	type ClaimPathsResult,
	type Peer,
	type Registered,
	type RegisterRequest,
	type ReleasePathsResult,
	SESSION_CLAIM_REQUEST,
	SESSION_REGISTER_REQUEST,
	SESSION_RELEASE_REQUEST,
	SESSION_SEND_REQUEST,
	SESSION_STATUS_REQUEST,
	SESSION_UNREGISTER_REQUEST,
	sendOutcome,
	type SendResult,
	type SessionClaimRequest,
	type SessionReleaseRequest,
	type SessionSendRequest,
	type SessionStatusRequest,
	type Unregistered,
	type UnregisterRequest,
} from "../session/client.ts";
import type { SessionBus } from "./runtime.ts";
import type { SessionStatus } from "./types.ts";

/** One status row, as the roster reads it. */
type StatusRow = SessionStatus["sessions"][number];

export function registerRequests(
	pi: ExtensionAPI,
	bus: SessionBus,
	activate?: (ctx: ExtensionContext) => Promise<void>,
): void {
	answerOn(pi, SESSION_REGISTER_REQUEST, register);
	answerOn<Unregistered, UnregisterRequest>(pi, SESSION_UNREGISTER_REQUEST, unregister);
	answerOn(pi, SESSION_SEND_REQUEST, send);
	answerOn(pi, SESSION_CLAIM_REQUEST, claimed);
	answerOn(pi, SESSION_RELEASE_REQUEST, released);
	answerOn<Peer[] | undefined, SessionStatusRequest>(pi, SESSION_STATUS_REQUEST, roster);
	answerOn<string | undefined, SessionLabelRequest>(pi, SESSION_LABEL_REQUEST, sessionLabel);

	async function register(request: RegisterRequest): Promise<Registered> {
		try {
			await bus.start(request.ctx);
			const record = await bus.register(request.input);
			// The member's tools follow the record: a join request that landed activates immediately.
			await activate?.(request.ctx).catch(() => undefined);
			return { ok: true, record };
		} catch (error) {
			return { ok: false, error: messageOf(error) };
		}
	}

	async function unregister(): Promise<Unregistered> {
		try {
			const left = await bus.unregister();
			return left.removed
				? { ok: true, removed: true, record: left.record, released: [...left.released] }
				: { ok: true, removed: false };
		} catch (error) {
			return { ok: false, error: messageOf(error) };
		}
	}

	async function send(request: SessionSendRequest): Promise<SendResult> {
		try {
			// The bus starts through the caller's context, the way the tool's own first action
			// starts it: a send joins this session and records a sender, whichever door asked.
			await bus.start(request.ctx);
			return sendOutcome(await bus.send(request.input));
		} catch (error) {
			return { ok: false, error: messageOf(error) };
		}
	}

	async function claimed(request: SessionClaimRequest): Promise<ClaimPathsResult> {
		try {
			await bus.start(request.ctx);
			return { ok: true, ...(await bus.claim([...request.paths])) };
		} catch (error) {
			return { ok: false, error: messageOf(error) };
		}
	}

	async function released(request: SessionReleaseRequest): Promise<ReleasePathsResult> {
		try {
			await bus.start(request.ctx);
			return { ok: true, ...(await bus.release([...request.paths])) };
		} catch (error) {
			return { ok: false, error: messageOf(error) };
		}
	}

	async function roster(request: SessionStatusRequest): Promise<Peer[] | undefined> {
		try {
			await bus.start(request.ctx);
			return (await bus.status()).sessions.map(peerRowOfStatus);
		} catch {
			// Nothing to say, which is not an empty team: the caller draws the two differently, and a
			// failure here is already reported by whoever could not read the record.
			return undefined;
		}
	}

	/**
	 * The label the roster records for a session, or `undefined` when it is not a member here.
	 *
	 * Asked by base memory to attribute a note without reaching into the round's store: a member's
	 * record carries the word the team gave it, and a session the roster does not list has no answer
	 * so the caller falls back to its own name.
	 */
	async function sessionLabel(request: SessionLabelRequest): Promise<string | undefined> {
		try {
			await bus.start(request.ctx);
			const rows = (await bus.status()).sessions;
			return rows.find((session) => session.id === request.sessionId)?.label;
		} catch {
			return undefined;
		}
	}
}

/**
 * A status row as a caller addresses it.
 *
 * `state` arrives judged — `status()` has already asked the pid and the heartbeat, and re-judging it
 * here would ask a process's start time twice — while `listening` is the one field the bus owns under
 * another name. `extensions/team/session/roster.ts`'s `peerRowOf` is this row's twin for a record read from disk:
 * same three fields, and the same clause for a record that does not say whether it listens.
 */
function peerRowOfStatus(session: StatusRow): Peer {
	return {
		id: session.id,
		label: session.label,
		state: session.state,
		...(session.watching === undefined ? {} : { listening: session.watching.armed }),
	};
}
