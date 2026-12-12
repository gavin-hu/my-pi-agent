/**
 * `pending` — one notice for what the session owes the model.
 *
 * `job`, `watch`, `session-bus` and `code-review` each know when they have
 * something to say and nothing about the turn: they answer `PENDING_COLLECT_CHANNEL`
 * with what they still owe and mark what a settle names. This extension is the one
 * that asks, merges and sends, so a turn boundary adds one entry rather than four —
 * a count per source and the command that expands it, with the source's own text
 * only where that text changes the next action.
 *
 * Every extension can be switched off, and this one failing is the one failure with
 * no notice at all: a source that is never settled keeps its outcomes forever, so
 * nothing is lost and a session that turns this back on reports them at its next
 * turn. That is the trade `docs/extensions/pending.md` states for a reader.
 *
 * The factory only registers; the nudge listener is the long-lived resource, so it
 * is armed on every session start and released on shutdown — a reload replaces the
 * runtime, and an armed listener from the old one would answer a bus that no longer
 * has a drain behind it.
 *
 * Load with:  pi --extension ./extensions/pending
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { PENDING_NUDGE_CHANNEL } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { createDrain } from "./drain.ts";

export default function pending(pi: ExtensionAPI): void {
	if (!isExtensionEnabled("pending")) return;
	const drain = createDrain(pi);

	/**
	 * Armed at registration, not at the session start: a source replays a held outcome
	 * while it loads, which is inside its own session start and can run before this
	 * extension's — a listener armed there would miss the first nudge of a session. The
	 * listener is released on shutdown and re-armed on the next start, so a reload
	 * never leaves the previous runtime's copy answering.
	 */
	let off: (() => void) | undefined = arm();
	function arm(): () => void {
		return pi.events.on(PENDING_NUDGE_CHANNEL, () => drain.nudge());
	}

	pi.on("session_start", () => {
		off?.();
		drain.sessionStart();
		off = arm();
	});
	pi.on("session_shutdown", () => {
		off?.();
		off = undefined;
	});

	pi.on("agent_start", () => {
		drain.agentStart();
	});
	pi.on("agent_settled", (event) => {
		drain.agentSettled(event);
	});
	// The first reader of the turn's notice, and the only delivery path: the settle
	// follows the return, so a run the host drops before it reads this leaves the
	// bursts owed rather than lost.
	pi.on("before_agent_start", async () => {
		const message = drain.beforeAgentStart();
		return message === undefined ? undefined : { message };
	});
	// Keep an older picture out of later requests: only this drain's notices are
	// pruned, and only until the newest one, which is the whole of what is owed.
	pi.on("context", (event) => drain.filterContext(event.messages));
}
