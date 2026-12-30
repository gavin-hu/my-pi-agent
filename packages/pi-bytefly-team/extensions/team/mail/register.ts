/**
 * mail — the mail half of the team entry: joining the round, mail between members, path claims, and
 * the `/mails` board.
 *
 * No session joins on start: it joins through `/team join`, in any mode. A start adopts the row its
 * own pane already owns, and beats it — so a `/reload` and a `/new` go on serving the row, its
 * name, its claims and its mail, because a row nobody beats is one a peer's prune takes
 * (`own-record.ts`). A pane that owns no row is a reader, so `/mails` and `status` only read and a
 * fresh board is empty. The factory only registers; the runtime owns the heartbeat and removes the
 * row when the pane ends — a quit, a `/resume` and a `/fork` — while a `/reload` and a `/new` write
 * nothing, because a reload replaces the extension runtime and a reset replaces the transcript, not
 * the pane a peer addresses. Nothing arms an inbox watch that a join never asked for — the join may
 * be one from an earlier runtime of the same pane, whose mode the start adopts — and delivery stays
 * pull-based until then: with the watch armed, new mail is reported at the next turn, or — with
 * `wake` — raises one turn as soon as the agent is idle, including right after a running turn settles.
 *
 * Registered by `../index.ts`; its enable switch still reads the one-release `session-bus` alias
 * beside `team`, so a build that switches the old name off closes exactly this half.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { registerPendingChannel } from "@gavin-hu/pi-bytefly/lib/host/pending-source.ts";
import { registerCommands } from "./commands.ts";
import { markBusLoaded } from "../session/client.ts";
import { createSessionBus, type SessionBus } from "./runtime.ts";
import { registerRequests } from "./requests.ts";
import { registerTools } from "./tools.ts";
import type { TeamDoors } from "./bus-types.ts";
import type { TeamGate } from "../session/membership.ts";
import { MAIL_EXPAND, mailBurst } from "./notice.ts";

export interface SessionBusDeps {
	/** Test seam: a runtime with a temp dir and fixed clock. */
	bus?: SessionBus;
	/**
	 * The round's doors the bus cannot answer: the seat's read, handed in by the entry (#1607).
	 *
	 * A function rather than a module: the cards half owns the store, the roster and the lease, so the
	 * only way to answer `team state` without the mail area importing a sibling is for the wiring to
	 * pass it. Absent, a build with the cards off, and the tool says so in its own sentence.
	 */
	doors?: TeamDoors;
	/** Activate the member's tools immediately after a join request lands (#1869). */
	activate?: (ctx: ExtensionContext) => Promise<void>;
	/** The live team-mode gate shared with the member and board halves. */
	teamGate?: TeamGate;
}

export function registerMail(pi: ExtensionAPI, deps: SessionBusDeps = {}): void {
	if (!isExtensionEnabled("session-bus")) return;
	markBusLoaded(pi);
	const bus = deps.bus ?? createSessionBus(pi);
	const teamGate: TeamGate =
		deps.teamGate ?? (async () => "Not on the team: the team gate is not wired. Join with `/team join <label>`.");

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

	registerTools(pi, bus, deps.doors, teamGate);
	registerCommands(pi, bus, deps.doors?.afterSend, { teamGate });
	// the round reaches the bus only through these channels: its commands cannot call a tool, and
	// the user's surface for the team is theirs, not this extension's. Joining, leaving,
	// sending, the roster, and the claim/release pair are the six doors of it.
	registerRequests(pi, bus, deps.activate);

	registerPendingChannel(pi, {
		source: "session-bus",
		expand: MAIL_EXPAND,
		runtime: {
			// A start failure is reported once and leaves the runtime retryable: the next
			// tool call starts it again, and a bus that never started simply never polls. The
			// event comes through because its reason is what a `/new` is: the one start that
			// serves the record this process already had instead of minting another.
			load: async (ctx, event) => {
				try {
					// Outside a git repository the round is closed: a silent skip, not a warning every start.
					const { teamGitRefusal } = await import("../board/open.ts");
					if ((await teamGitRefusal(pi, ctx.cwd)) !== undefined) return;
					await bus.start(ctx, event);
				} catch (error) {
					ctx.ui.notify(`Session bus did not start: ${messageOf(error)}`, "warning");
				}
			},
			shutdown: (event) => bus.stop(event),
		},
		pending: () => {
			const messages = bus.pending();
			return messages.length === 0 ? undefined : mailBurst(messages, bus.wantsWake());
		},
		settle: (ids) => bus.markReported([...ids]),
		// A reload or a replaced session reuses the runtime, so the mail trigger is
		// armed on every session start — after the drain's listeners exist, because a
		// mail that fires during the reload must nudge a channel that answers — and
		// cleared before the runtime releases.
		onSessionStart: (_ctx, trigger) => {
			bus.onWake = () => trigger.nudge();
		},
		onSessionShutdown: () => {
			bus.onWake = undefined;
		},
	});
}
