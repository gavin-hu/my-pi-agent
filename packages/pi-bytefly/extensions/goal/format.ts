/**
 * Model-facing and transcript text for the goal (pure).
 *
 * The transcript result is the same label-first rail line as the widget
 * (`Goal · done · <objective>`), so the objective stays in scrollback once the widget
 * leaves; the persistent widget paints `Goal · active · <objective>` matching the
 * `todo` and `jobs` widgets. The status labels live here.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { sliceByColumn, visibleWidth } from "@earendil-works/pi-tui";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { ARROW, SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import type { Goal, GoalStatus } from "./types.ts";

/** Longest objective preview shown in the transcript call line. */
const CALL_PREVIEW_WIDTH = 48;

/** Human label for a state, e.g. `active`. */
export function goalStatusLabel(status: GoalStatus): string {
	return status;
}

/** Status word styling: success once the goal is done, dim while it is pursued. */
function statusPaint(status: GoalStatus): "ok" | "faint" {
	return status === "done" ? "ok" : "faint";
}

/**
 * One-line rail for the widget and the done transcript result:
 * `Goal · active · <objective>` or `Goal · done · <objective>`. Label-first to match
 * the `todo` and `jobs` widgets; no leading glyph. Callers clip it to the available width.
 */
export function goalLine(goal: Goal, theme: Theme): string {
	const separator = paint(theme, "faint", SEPARATORS.item);
	return `${paint(theme, "accent", "Goal")}${separator}${paint(theme, statusPaint(goal.status), goalStatusLabel(goal.status))}${separator}${goalObjective(goal, theme)}`;
}

/** Themed objective text: dim once done, normal while active. */
export function goalObjective(goal: Goal, theme: Theme): string {
	return goal.status === "done" ? paint(theme, "faint", goal.objective) : paint(theme, "label", goal.objective);
}

/**
 * One sentence about a todo list that still holds open items, or `undefined`
 * when nothing is open.
 *
 * Shared by the tool result and `/goal done`'s notice, so finishing the *what*
 * points at the *how* the same way on both paths.
 */
function openTodoNote(openTodos: number): string | undefined {
	if (openTodos <= 0) return undefined;
	const items = openTodos === 1 ? "1 todo item is" : `${openTodos} todo items are`;
	return `${items} still open; close or clear the list if that work is done.`;
}

/**
 * Model-facing result text. `openTodos` counts the todo items the branch still
 * has open, so finishing a goal can point at work the list still holds.
 */
export function formatGoalText(goal: Goal | null, openTodos = 0): string {
	if (goal === null) return "Goal cleared.";
	if (goal.status === "done") {
		const text = `Goal done: ${goal.objective}`;
		const note = openTodoNote(openTodos);
		return note === undefined ? text : `${text}\n${note}`;
	}
	return `Goal: ${goal.objective}\nKeep this objective in mind as you work, and mark it done by calling the goal tool with the same objective and status "done".`;
}

/** The todo facts restated beside an active goal. */
export interface GoalTodoSummary {
	/** Completed items. */
	done: number;
	/** All items on the list. */
	total: number;
	/** Items still to do. */
	open: number;
	/** The current item's label, when one is open. */
	current?: string;
}

/** The one line a restated goal carries about the todo list it is pursued through. */
export function formatGoalTodoLine(todo: GoalTodoSummary): string {
	const counts = `${todo.done}/${todo.total} completed`;
	const current = todo.current === undefined ? undefined : sanitizeLine(todo.current);
	if (current) return `Todo list: ${counts}; current: ${current}.`;
	if (todo.open > 0) return `Todo list: ${counts}; ${todo.open} open.`;
	return `Todo list: ${counts}.`;
}

/** One-line notification text for the `/goal` command. */
export function formatGoalNotice(goal: Goal): string {
	if (goal.status === "done") return `Goal done: ${goal.objective}`;
	return `Goal (active): ${goal.objective}`;
}

/**
 * First-run usage shown by a bare `/goal` with no goal set, and by
 * `/goal help`. A goal may already exist when `help` is used, so it never
 * claims the goal is unset.
 */
export const GOAL_HELP = [
	"Set a goal with /goal <what you want to accomplish> and start working on it.",
	"/goal done finishes it and names the todo items still open; /goal clear erases it; /goal help lists these.",
	"While it is active the goal is restated before every turn and shown above the editor.",
].join("\n");

/** Truncate an objective to `max` display columns, appending `…` when cut. */
export function previewObjective(objective: string, max = CALL_PREVIEW_WIDTH): string {
	// `strict` drops a wide grapheme that would cross the boundary, so the
	// slice plus ellipsis never exceeds `max` columns.
	return visibleWidth(objective) > max ? `${sliceByColumn(objective, 0, max - 1, true)}…` : objective;
}

/**
 * One-line body for the transcript call renderer.
 *
 * The renderer owns the styled `goal ` title and the streaming marker, so this
 * returns only the complete body. An empty or missing objective is the clear
 * signal; a call still streaming that much draws no subject at all.
 */
export function formatCallText(objective: string | undefined, status?: GoalStatus): string {
	const text = objective?.trim() ?? "";
	if (!text) return status === "done" ? `${ARROW} done` : `${ARROW} clear`;
	const verb = status === "done" ? "done" : "set";
	return `${ARROW} ${verb}: ${previewObjective(text)}`;
}
