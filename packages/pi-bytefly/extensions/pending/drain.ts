/**
 * The drain: one collect, one notice, one send, at the turn boundary.
 *
 * Pi merges nothing — every `before_agent_start` handler that returns a message
 * adds one — so the only way four sources report as one entry is for one of them to
 * speak for all. This is that one: it asks every source what it still owes, merges
 * the answers with this extension's own `pending.ts`, and settles the ids it reported.
 *
 * The three traps are one machine's now, written here once instead of four times,
 * and they are the whole reason this is a machine rather than a handler:
 *
 * - a wake is only safe while the agent is idle, so an outcome that arrives
 *   mid-turn is queued and `agent_settled` retries it;
 * - between the triggered send and the `agent_start` it causes the agent still
 *   looks idle, so `waking` closes that window — and because there is one of these
 *   now rather than one per source, two sources waking in it raise one turn;
 * - a settle follows the send and never precedes it, so a send that throws leaves
 *   every burst owed, and the next turn reports it again.
 *
 * A collect is synchronous: every source answers `add` while `emit` runs, and a
 * source that answers after the emit has returned is reporting into a notice
 * already built, so its answer is dropped here and collected on the next turn. It
 * is never settled, which is what makes that a deferral rather than a loss.
 *
 * Value-only in `lib/`, state here: the flags are this closure's, because Pi loads
 * each extension with its own module cache.
 */

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { pruneStaleNotices, type NoticeMessage } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import {
	PENDING_COLLECT_CHANNEL,
	PENDING_SETTLE_CHANNEL,
	type PendingBurst,
} from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { pendingNotice } from "./pending.ts";

/** The host seam a suite drives: the bus it asks on, and the one way it sends. */
export type DrainHost = Pick<ExtensionAPI, "events" | "sendMessage">;

export interface Drain {
	/** A new session starts idle, with nothing it raised still counted against it. */
	sessionStart(): void;
	/** A turn began: an outcome that arrives now waits for the settle. */
	agentStart(): void;
	/** The turn settled: retry a wake it suppressed, unless it was aborted. */
	agentSettled(event?: { aborted?: boolean }): void;
	/** The turn's one message, or nothing when no source owes anything. */
	beforeAgentStart(): NoticeMessage | undefined;
	/** Drop this drain's older notices, keeping the newest picture. */
	filterContext(messages: readonly AgentMessage[]): { messages: AgentMessage[] } | undefined;
	/** A source has something: raise a turn if it asked for one and the agent is idle. */
	nudge(): void;
}

export function createDrain(pi: DrainHost): Drain {
	let busy = false;
	let waking = false;

	/**
	 * Ask every source what it owes, and take the answers the emit produces.
	 *
	 * Isolation is the bus's, not this guard's: the host wraps every listener in its own
	 * `try/catch` (`dist/core/event-bus.js`), so one source throwing loses that listener and the
	 * others still answer. The guard below is for a host whose bus does not — and the belt is
	 * cheap, so a sealed emit is worth more than the three lines it costs.
	 */
	const collect = (): PendingBurst[] => {
		const bursts: PendingBurst[] = [];
		let open = true;
		const add = (next: readonly PendingBurst[]): void => {
			if (open) bursts.push(...next);
		};
		try {
			pi.events.emit(PENDING_COLLECT_CHANNEL, { add });
		} catch {
			// Whatever answered before a bus that propagates stands, and the rest stays owed.
		}
		open = false;
		return bursts;
	};

	/** Tell each source the ids a send reported. Per burst, so an ack cannot cross sources. */
	const settle = (bursts: readonly PendingBurst[], woke: boolean): void => {
		for (const burst of bursts) {
			pi.events.emit(PENDING_SETTLE_CHANNEL, { source: burst.source, ids: burst.ids, woke });
		}
	};

	/**
	 * Raise one turn for what asked for one; the settle is the other retry path.
	 *
	 * A source that replays a held outcome while it loads fires inside its own session
	 * start, which can run before the drain's listeners are armed, so a nudge that
	 * collects nothing is retried once on the next microtask — by then every session
	 * start has finished. One retry, because a nudge with nothing behind it is the
	 * common case and a loop here would spin on it.
	 */
	const raise = (retry = true): void => {
		if (busy || waking) return;
		const bursts = collect();
		if (bursts.length === 0) {
			if (retry) queueMicrotask(() => raise(false));
			return;
		}
		if (!bursts.some((burst) => burst.wake === true)) return;
		const notice = pendingNotice(bursts);
		if (notice === undefined) return;
		try {
			pi.sendMessage(notice, { triggerTurn: true });
		} catch {
			// Nothing settled, so the same bursts are this turn's again on the retry.
			return;
		}
		waking = true;
		settle(bursts, true);
	};

	return {
		sessionStart: () => {
			busy = false;
			waking = false;
		},
		agentStart: () => {
			busy = true;
		},
		agentSettled: (event) => {
			busy = false;
			waking = false;
			// An interrupted run is not a request to interrupt again: what it carried
			// stays owed, and the next turn reports it.
			if (event?.aborted === true) return;
			raise();
		},
		beforeAgentStart: () => {
			const bursts = collect();
			if (bursts.length === 0) return undefined;
			const notice = pendingNotice(bursts);
			if (notice === undefined) return undefined;
			settle(bursts, false);
			return notice;
		},
		filterContext: (messages) => {
			const pruned = pruneStaleNotices(messages, "pending");
			return pruned ? { messages: pruned } : undefined;
		},
		nudge: () => {
			raise();
		},
	};
}
