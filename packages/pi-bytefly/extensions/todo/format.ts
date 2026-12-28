/**
 * Model-facing and transcript text for the todo list (pure).
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { ARROW, GLYPH_GAP, GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { listRow } from "@gavin-hu/pi-bytefly/lib/surface/tui/rows.ts";
import { paint, type TuiRole } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { labelOf } from "@gavin-hu/pi-bytefly/lib/record/todo/item.ts";
import { currentItem, progressOf } from "@gavin-hu/pi-bytefly/lib/record/todo/list.ts";
import type { TodoAction } from "./schema.ts";
import type { Todo, TodoStatus } from "./types.ts";

/** One indented item line, clipped to `width`. */
export function todoRow(todo: Todo, theme: Theme, width: number): string {
	return listRow(theme, width, {
		glyph: todoGlyphChar(todo),
		glyphRole: todoGlyphRole(todo),
		label: sanitizeLine(labelOf(todo)),
		labelRole: todoLabelRole(todo),
	});
}

/** Plain status glyph per status; `todoGlyph` adds the theme color. */
const STATUS_GLYPH: Record<TodoStatus, string> = {
	pending: GLYPHS.pending,
	in_progress: GLYPHS.half,
	completed: GLYPHS.check,
};

/** The design role a status glyph is drawn in. */
export function todoGlyphRole(todo: Todo): TuiRole {
	switch (todo.status) {
		case "completed":
			return "ok";
		case "in_progress":
			return "accent";
		default:
			return "faint";
	}
}

/** The status glyph, from the shared vocabulary. */
export function todoGlyphChar(todo: Todo): string {
	return STATUS_GLYPH[todo.status];
}

/** The design role an item label is drawn in. */
export function todoLabelRole(todo: Todo): TuiRole {
	if (todo.status === "completed") return "faint";
	if (todo.status === "in_progress") return "label";
	return "meta";
}

/** Themed status glyph, shared by the widget and the transcript renderer. */
export function todoGlyph(todo: Todo, theme: Theme): string {
	return paint(theme, todoGlyphRole(todo), todoGlyphChar(todo));
}

/** Themed item text: completed dim, in-progress accented, pending muted. */
export function todoLabel(todo: Todo, theme: Theme): string {
	return paint(theme, todoLabelRole(todo), sanitizeLine(labelOf(todo)));
}

/** "2/5" — completed over total. */
export function progressCount(todos: Todo[]): string {
	const progress = progressOf(todos);
	return `${progress.done}/${progress.total}`;
}

/** "2/5 completed", or a note when the list is empty. */
export function progressSummary(todos: Todo[]): string {
	if (todos.length === 0) return "No todos";
	return `${progressCount(todos)} completed`;
}

/** Numbered checklist, one item per line, using the shared status glyphs. */
export function formatTodoList(todos: Todo[]): string {
	if (todos.length === 0) return "No todos.";
	return todos.map((todo, i) => `${i + 1}. ${STATUS_GLYPH[todo.status]} ${todo.content}`).join("\n");
}

/**
 * The model-facing result: a compact progress summary and the current item.
 *
 * The model just sent the full list, so echoing the checklist back only spends
 * context. The complete list lives in the tool-result `details` (for branch
 * reconstruction and rendering) and is shown by `/todos`.
 */
export function formatTodoText(todos: Todo[]): string {
	if (todos.length === 0) return "Todo list cleared.";

	const lines = [progressSummary(todos)];
	const current = currentItem(todos);
	if (current) {
		const label = current.status === "in_progress" ? "In progress" : "Next";
		lines.push(`${label}: ${labelOf(current)}`);
	}
	return lines.join("\n");
}

/**
 * One-line body for the transcript call renderer.
 *
 * The renderer owns the styled `todo ` title and the streaming marker, so this
 * returns only the complete body. Progress is the summary; the result rail lists
 * the items (active work first), so the call line does not repeat the current item.
 * A missing or empty list on `replace` is the clear signal; an incremental action
 * counts the rows it sends instead of drawing progress over a partial list.
 */
export function formatCallText(todos: Todo[] | undefined, action: TodoAction = "replace"): string {
	const count = todos?.length ?? 0;
	if (action === "add") return `${ARROW} add ${count}`;
	if (action === "update") return `${ARROW} update ${count}`;
	if (todos === undefined || count === 0) return `${ARROW} clear list`;
	return `${ARROW} ${progressCount(todos)}`;
}

/** Rows and footer for the transcript result rail. */
export interface TodoRailInput {
	/** Rows to draw, already ordered and capped by the caller. */
	rows: Todo[];
	/** Omitted row count, or 0 when nothing was capped. */
	omitted?: number;
}

/**
 * Transcript result rail: each row is led by its status glyph, and its label
 * wrapped with continuation rows aligned under the text. A trailing `… N more`
 * follows when rows were capped. Progress lives on the call line, so the rail
 * carries no footer. Every line is clipped to `width`.
 *
 * The rail draws at its own left edge; the tool-block frame supplies
 * `BODY_INDENT`, so the rail must not add it again.
 */
export function todoRailLines(input: TodoRailInput, theme: Theme, width: number): string[] {
	const w = Math.max(1, width);
	// All three status glyphs are single-column, so the text column is fixed.
	const textColumn = 1 + GLYPH_GAP;
	const inner = Math.max(1, w - textColumn);
	const gap = " ".repeat(GLYPH_GAP);
	const continuation = " ".repeat(textColumn);
	const lines: string[] = [];
	for (const todo of input.rows) {
		const glyph = todoGlyph(todo, theme);
		const wrapped = wrapTextWithAnsi(todoLabel(todo, theme), inner);
		wrapped.forEach((line, index) => {
			lines.push(index === 0 ? `${glyph}${gap}${line}` : `${continuation}${line}`);
		});
	}
	if ((input.omitted ?? 0) > 0) lines.push(paint(theme, "faint", `… ${input.omitted} more`));
	return lines.map((line) => truncateToWidth(line, w, "…"));
}
