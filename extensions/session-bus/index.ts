/**
 * session-bus — coordinate parallel Pi sessions on one repository.
 *
 * No session joins on start: it joins through `/team join`, in any mode. A start adopts the row its
 * own pane already owns, and beats it — so a `/reload` and a `/new` go on serving the row, its
 * name, its claims and its mail, because a row nobody beats is one a peer's prune takes
 * (`own-record.ts`). A pane that owns no row is a reader, so `/sessions` and `status` only read and a
 * fresh board is empty. The factory only registers; the runtime owns the heartbeat and removes the
 * row when the pane ends — a quit, a `/resume` and a `/fork` — while a `/reload` and a `/new` write
 * nothing, because a reload replaces the extension runtime and a reset replaces the transcript, not
 * the pane a peer addresses. Nothing arms an inbox watch that a join never asked for — the join may
 * be one from an earlier runtime of the same pane, whose mode the start adopts — and delivery stays
 * pull-based until then: with the watch armed, new mail is reported at the next turn, or — with
 * `wake` — raises one turn as soon as the agent is idle, including right after a running turn settles.
 *
 * Load with:  pi --extension ./extensions/session-bus
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "../../lib/host/env.ts";
import { messageOf } from "../../lib/core/errors.ts";
import { createPendingReporter, registerPendingChannel } from "../../lib/host/report.ts";
import { registerCommands } from "./commands.ts";
import { createSessionBus, type SessionBus } from "./runtime.ts";
import { registerRequests } from "./requests.ts";
import { registerTools } from "./tools.ts";
import { mailNotice, waitingNotice } from "./notice.ts";
import type { BusMessage } from "./types.ts";

export interface SessionBusDeps {
	/** Test seam: a runtime with a temp dir and fixed clock. */
	bus?: SessionBus;
}

export default function sessionBus(pi: ExtensionAPI, deps: SessionBusDeps = {}): void {
	if (!isExtensionEnabled("session-bus")) return;
	const bus = deps.bus ?? createSessionBus(pi);

	const reporter = createPendingReporter<BusMessage>({
		wake: (notice) => pi.sendMessage(notice, { triggerTurn: true }),
		pending: () => bus.pending(),
		markReported: (messages) => bus.markReported(messages.map((message) => message.id)),
		buildNotice: mailNotice,
		standing: () => {
			const waiting = bus.inboxDepth();
			return waiting > 0 ? waitingNotice(waiting) : undefined;
		},
		source: "session-bus",
		wakeRequested: () => bus.wantsWake(),
	});

	// The turn, as the bus records it: a peer's Team tab reads "working" from this field rather
	// than guessing it from a heartbeat, and both edges write at once so the row cannot lag the
	// run. A write that fails is swallowed here — the run it describes is not the failure's to
	// report — and the next frame simply reads the previous state.
	pi.on("agent_start", () => {
		void bus.turnStart().catch(() => {});
	});
	pi.on("agent_settled", () => {
		void bus.turnSettled().catch(() => {});
	});

	registerTools(pi, bus);
	registerCommands(pi, bus);
	// `board` and `team` reach the bus only through these channels: their commands cannot call a
	// tool, and the user's surface for the team is theirs, not this extension's. Joining, leaving,
	// sending, the roster, and the claim/release pair are the six doors of it.
	registerRequests(pi, bus);

	registerPendingChannel(pi, {
		reporter,
		runtime: {
			// A start failure is reported once and leaves the runtime retryable: the next
			// tool call starts it again, and a bus that never started simply never polls. The
			// event comes through because its reason is what a `/new` is: the one start that
			// serves the record this process already had instead of minting another.
			load: async (ctx, event) => {
				try {
					await bus.start(ctx, event);
				} catch (error) {
					ctx.ui.notify(`Session bus did not start: ${messageOf(error)}`, "warning");
				}
			},
			shutdown: (event) => bus.stop(event),
		},
		// A reload or a replaced session reuses the runtime, so the mail trigger is
		// armed on every session start and cleared before the runtime releases.
		onSessionStart: () => {
			bus.onWake = () => reporter.report();
		},
		onSessionShutdown: () => {
			bus.onWake = undefined;
		},
	});
}
