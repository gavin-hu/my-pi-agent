/**
 * Terminal rendering for the goal.
 *
 * Two surfaces share one vocabulary. The persistent above-editor widget is a
 * single label-first rail line (`Goal · active · <objective>`), matching the `todo`
 * and `jobs` widgets. The finished goal's transcript result keeps the same rail line
 * (`Goal · done · <objective>`): the widget has left, so scrollback is the only record
 * and the objective must stay there.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, type Component } from "@earendil-works/pi-tui";
import { RenderCache } from "@gavin-hu/pi-bytefly/lib/surface/tui/render-cache.ts";
import { goalLine } from "./format.ts";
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
	private readonly cache = new RenderCache();

	constructor(
		private readonly goal: Goal,
		private readonly theme: Theme,
	) {}

	invalidate(): void {
		this.cache.invalidate();
	}

	render(width: number): string[] {
		const w = Math.max(1, width);
		return this.cache.keyed([w, this.goal, this.theme], () => goalWidgetLines(this.goal, this.theme, w));
	}
}

/** Transcript result block: the goal's rail line, separated from the call line. */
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
		return this.cache.keyed([w, this.goal, this.theme], () => this.build(w));
	}

	private build(w: number): string[] {
		// The leading blank line separates the result from the call line, matching
		// the built-ins' header/output gap.
		return ["", truncateToWidth(goalLine(this.goal, this.theme), w, "…")];
	}
}
