/**
 * Terminal rendering for the goal.
 *
 * Two surfaces share one vocabulary. The persistent above-editor widget is a
 * single label-first rail line (`Goal · active · <objective>`, dimmed once the
 * goal is done), matching the `todo` and `jobs` widgets. The transcript result is
 * the status header alone (`Goal · done`): the call line already names the
 * objective, so the result only states the new state.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, type Component } from "@earendil-works/pi-tui";
import { RenderCache } from "@gavin-hu/pi-bytefly/lib/surface/tui/render-cache.ts";
import { goalHeader, goalLine } from "./format.ts";
import type { Goal } from "./types.ts";

/** Widget key used with `ctx.ui.setWidget()`. */
export const WIDGET_KEY = "goal-widget";

/** Rows for the goal widget: a single rail line, or nothing once the goal is done. */
export function goalWidgetLines(goal: Goal, theme: Theme, width: number): string[] {
	if (goal.status === "done") return [];
	return [truncateToWidth(goalLine(goal, theme), Math.max(1, width), "…")];
}

/** Persistent widget body shown above the editor while the goal is pursued. */
export class GoalWidget implements Component {
	constructor(
		private readonly goal: Goal,
		private readonly theme: Theme,
	) {}

	invalidate(): void {}

	render(width: number): string[] {
		return goalWidgetLines(this.goal, this.theme, Math.max(1, width));
	}
}

/** Transcript result block: the status header, separated from the call line. */
export class GoalHeader implements Component {
	private goal: Goal;
	private theme: Theme;
	private readonly cache = new RenderCache();

	constructor(goal: Goal, theme: Theme) {
		this.goal = goal;
		this.theme = theme;
	}

	/** Update in place so the transcript can reuse this component across renders. */
	update(goal: Goal, theme: Theme): void {
		this.goal = goal;
		this.theme = theme;
		this.cache.invalidate();
	}

	invalidate(): void {
		this.cache.invalidate();
	}

	render(width: number): string[] {
		const w = Math.max(1, width);
		return this.cache.lines(w, undefined, () => this.build(w));
	}

	private build(w: number): string[] {
		// The leading blank line separates the header from the call line, matching
		// the built-ins' header/output gap.
		return ["", truncateToWidth(goalHeader(this.goal, this.theme), w, "…")];
	}
}
