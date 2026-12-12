/**
 * Session-scoped state and synchronization for the goal extension.
 *
 * The goal is reconstructed from the active branch on session start and tree
 * navigation, and the widget mirrors it whenever it changes. Only interactive
 * (`tui`) sessions get a widget; the tool works in every mode.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { announceRailChanged, onRailsSuppressed } from "@gavin-hu/pi-bytefly/lib/host/rails.ts";
import { GoalWidget, WIDGET_KEY } from "./tui.ts";
import type { Goal } from "./types.ts";

export interface GoalRuntime {
	/** The current goal, or `null`. */
	getGoal(): Goal | null;
	/** Replace the goal and refresh the widget. */
	setGoal(goal: Goal | null, ctx?: ExtensionContext): void;
	/** Rebuild the goal from the active branch. */
	reconstruct(ctx: ExtensionContext): Promise<void>;
	/** Remove the widget, for example on shutdown. */
	clear(ctx: ExtensionContext): void;
}

export function createGoalRuntime(pi?: Pick<ExtensionAPI, "events">): GoalRuntime {
	let goal: Goal | null = null;
	// True while a dock screen owns the editor slot; the rail stays hidden.
	let suppressed = false;
	// Most recent TUI context, so a suppression change can re-sync the widget.
	let lastTuiCtx: ExtensionContext | undefined;

	const sync = (ctx?: ExtensionContext): void => {
		if (!ctx || ctx.mode !== "tui") return;
		lastTuiCtx = ctx;
		if (suppressed) {
			ctx.ui.setWidget(WIDGET_KEY, undefined);
			return;
		}
		// A done goal is the transcript's fact, not the rail's.
		const current = goal;
		if (!current || current.status === "done") {
			ctx.ui.setWidget(WIDGET_KEY, undefined);
			return;
		}
		const snapshot = current;
		ctx.ui.setWidget(WIDGET_KEY, (_tui, theme) => new GoalWidget(snapshot, theme));
		// The goal is the top rail; announce so the rails below it (todo, then jobs)
		// re-assert. Re-insertion always appends, so a stale goal update would
		// otherwise sink the goal under them.
		if (pi) announceRailChanged(pi, "goal");
	};

	// Hide the rail while a dock screen is open; re-sync (and re-announce) when the
	// last screen closes so the ordering chain is re-established.
	if (pi)
		onRailsSuppressed(pi, (open) => {
			suppressed = open;
			sync(lastTuiCtx);
		});

	return {
		// Hand out a copy so callers cannot mutate the live goal without a sync.
		getGoal: () => (goal ? { ...goal } : null),
		setGoal: (next, ctx) => {
			goal = next;
			sync(ctx);
		},
		reconstruct: async (ctx) => {
			// The branch fold is a start path, not a registration path: a session pays it when
			// it reads the branch, and an entry does not pay a module for it.
			const { lastGoal } = await import("@gavin-hu/pi-bytefly/lib/record/goal/replay.ts");
			goal = lastGoal(ctx.sessionManager.getBranch());
			sync(ctx);
		},
		clear: (ctx) => {
			goal = null;
			// Drop the cached context so a later rails event cannot set a widget on a
			// context that `session_shutdown` has already invalidated.
			lastTuiCtx = undefined;
			if (ctx.mode === "tui") ctx.ui.setWidget(WIDGET_KEY, undefined);
		},
	};
}
