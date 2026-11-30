/**
 * The bus's answer surface: the six channels another extension asks it on.
 *
 * `board` and `team` sit above the bus and may not import it, and Pi loads each extension with its
 * own module cache, so a call between them is a request on `pi.events`. `lib/bus-request.ts` owns the
 * handshake; this module owns the answers, and they are one module because they are one subject and
 * one direction: a join and a leave change this session's membership, a send carries the message a
 * signature or a notice is, a claim and a release are the paths a card holds, and the roster is what
 * a caller addresses a name from. One module rather than five also keeps the `session-bus` entry's
 * static graph inside the row it may only fall under.
 *
 * Every answer returns a result, including a failure, so a caller never waits on a listener that
 * threw. The *claim* is the answer, not the result: a listener that must start the bus answers with
 * the promise and stays claimed while it works, which is what keeps the caller's fallback from
 * settling a join that is still happening.
 *
 * Three decisions live here rather than in the requests:
 *
 * - A join starts the bus and a leave does not. A start mints the record, and a person asking to
 *   leave must not be joined by the act of leaving.
 * - A join writes the watch the request asked for and nothing about the address: that is derived
 *   from what the session is, and a teammate's name belongs to its slot.
 * - The roster covers itself. `listening` is `watching.armed`, flattened here by the session that
 *   owns the record, so no caller flattens a field it only reads over a channel — and a bus that
 *   cannot answer is `undefined`, which a caller draws differently from an empty team.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { answerOn } from "../../lib/bus-request.ts";
import { messageOf } from "../../lib/errors.ts";
import {
	type ClaimPathsResult,
	type JoinResult,
	type LeaveResult,
	type Peer,
	type ReleasePathsResult,
	SESSION_CLAIM_REQUEST,
	SESSION_RELEASE_REQUEST,
	SESSION_SEND_REQUEST,
	SESSION_STATUS_REQUEST,
	sendOutcome,
	type SendResult,
	type SessionClaimRequest,
	type SessionReleaseRequest,
	type SessionSendRequest,
	type SessionStatusRequest,
	TEAM_JOIN_REQUEST,
	TEAM_LEAVE_REQUEST,
	type TeamJoinRequest,
	type TeamLeaveRequest,
} from "../../lib/session-tool.ts";
import type { SessionBus } from "./runtime.ts";
import type { SessionStatus } from "./types.ts";

/** One status row, as the roster reads it. */
type StatusRow = SessionStatus["sessions"][number];

export function registerRequests(pi: ExtensionAPI, bus: SessionBus): void {
	answerOn(pi, TEAM_JOIN_REQUEST, join);
	answerOn<LeaveResult, TeamLeaveRequest>(pi, TEAM_LEAVE_REQUEST, leave);
	answerOn(pi, SESSION_SEND_REQUEST, send);
	answerOn(pi, SESSION_CLAIM_REQUEST, claimed);
	answerOn(pi, SESSION_RELEASE_REQUEST, released);
	answerOn<Peer[] | undefined, SessionStatusRequest>(pi, SESSION_STATUS_REQUEST, roster);

	async function join(request: TeamJoinRequest): Promise<JoinResult> {
		try {
			await bus.start(request.ctx);
			const joined = await bus.join(request.input);
			return { ok: true, label: joined.label, watching: joined.watching };
		} catch (error) {
			return { ok: false, error: messageOf(error) };
		}
	}

	async function leave(): Promise<LeaveResult> {
		try {
			return { ok: true, ...(await bus.leave()) };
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
}

/**
 * A status row as a caller addresses it.
 *
 * `state` arrives judged — `status()` has already asked the pid and the heartbeat, and re-judging it
 * here would ask a process's start time twice — while `listening` is the one field the bus owns under
 * another name. `lib/session-roster.ts`'s `peerRowOf` is this row's twin for a record read from disk:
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
