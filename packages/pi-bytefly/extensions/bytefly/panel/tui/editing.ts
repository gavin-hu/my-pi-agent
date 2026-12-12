/**
 * The panel's text-editing state machine.
 *
 * One key in, the next editing state out; the component owns the settings write,
 * the write chain, and the repaint. Esc cancels the edit instead of closing the
 * screen, Enter asks the caller to commit, and everything else the screen binds is
 * inert until the editor closes.
 *
 * The key set is deliberately small — cancel, commit, backspace, a caret, and text —
 * because a screen that types into one row is not an editor: the filter's clear and
 * the value's default are the screen's own `Esc` and `u`, one layer up.
 */

import { Key, matchesKey } from "@earendil-works/pi-tui";
import { isCloseKey } from "@gavin-hu/pi-bytefly/lib/surface/tui/cursor.ts";
import type { PanelFilter } from "../filter.ts";

/** The filter editor's identity, so it can share the settings editor's key map. */
const FILTER_EDIT_ID = "filter";

/** The longest filter query the editor accepts. */
const FILTER_MAX = 60;

/** Bracketed-paste markers a terminal wraps around pasted text. */
const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";

/** The text row being edited: its id, the buffer, and the caret offset. */
export interface EditingState {
	id: string;
	buffer: string;
	caret: number;
}

/** What one editing key asked for. */
export type EditAction =
	| { kind: "cancel" }
	| { kind: "commit" }
	| { kind: "update"; state: EditingState; changed: boolean };

/**
 * Apply one key to the editing state.
 *
 * `maxLength` comes from the setting's text rule; an undefined limit means the
 * row has no text rule, so typed characters are refused rather than stored
 * unvalidated. A key that changes nothing (Backspace at the start, a refused
 * character) reports `changed: false`, so the caller does not ask for a frame.
 */
export function applyEditKey(data: string, state: EditingState, maxLength: number | undefined): EditAction {
	if (isCloseKey(data)) return { kind: "cancel" };
	if (matchesKey(data, Key.enter)) return { kind: "commit" };

	const { buffer, caret } = state;
	let next = state;
	if (matchesKey(data, Key.backspace)) {
		if (caret > 0) next = { ...state, buffer: buffer.slice(0, caret - 1) + buffer.slice(caret), caret: caret - 1 };
	} else if (matchesKey(data, Key.left)) {
		next = { ...state, caret: Math.max(0, caret - 1) };
	} else if (matchesKey(data, Key.right)) {
		next = { ...state, caret: Math.min(buffer.length, caret + 1) };
	} else {
		// A pasted chunk arrives wrapped in bracketed-paste markers. Its ESC is
		// dropped by the filter below, which would leave `[200~` in the value, so
		// strip the markers first, the way Pi's own Input and Editor do.
		const text = data.replaceAll(PASTE_START, "").replaceAll(PASTE_END, "");
		// An escape sequence this map does not bind is not text: Delete, Home, a chord
		// the terminal spells its own way. Its printable tail must not land in the buffer.
		const printable = text.includes("\u001b") ? "" : text;
		// Anything else must be printable; control sequences are not text.
		const typed = [...printable].filter((char) => char >= " " && char !== "\u007f").join("");
		if (typed && maxLength !== undefined && buffer.length + typed.length <= maxLength) {
			next = {
				...state,
				buffer: buffer.slice(0, caret) + typed + buffer.slice(caret),
				caret: caret + typed.length,
			};
		}
	}
	return { kind: "update", state: next, changed: next.buffer !== buffer || next.caret !== caret };
}

/** What the filter editor needs from the screen that owns it. */
export interface FilterEditorDeps {
	/** The filter as it is applied right now. */
	query(): PanelFilter;
	/** Apply a filter to the list. */
	apply(filter: PanelFilter): void;
	requestRender(): void;
}

/**
 * The `/` editor: the query as it is typed, and the one `Esc` puts back.
 *
 * The query applies as it is typed — a filter that only took effect on `Enter` would
 * make the reader wait to see it work — which is why the editor remembers the filter it
 * opened on: by the time `Esc` arrives, the applied one is the typed one. `Enter`
 * commits what is already applied; the screen's own `Esc`, one layer up, is what
 * clears a filter.
 */
export class FilterEditor {
	private editing: EditingState | undefined;
	private before: PanelFilter | undefined;

	constructor(private readonly deps: FilterEditorDeps) {}

	/** The typed state, while the editor is open. */
	get state(): EditingState | undefined {
		return this.editing;
	}

	/** Whether a query is being typed, so the panel's own keys defer. */
	get isEditing(): boolean {
		return this.editing !== undefined;
	}

	/** Open the editor on the applied query, remembering it. */
	open(): void {
		const filter = this.deps.query();
		this.before = filter;
		this.editing = { id: FILTER_EDIT_ID, buffer: filter.query, caret: filter.query.length };
		this.deps.requestRender();
	}

	/** One key, against the shared editor map. */
	handle(data: string): void {
		const editing = this.editing;
		if (editing === undefined) return;
		const action = applyEditKey(data, editing, FILTER_MAX);
		if (action.kind === "commit") {
			this.reset();
			this.deps.requestRender();
			return;
		}
		if (action.kind === "cancel") {
			// `Esc` puts back the query `/` was pressed with.
			const before = this.before;
			this.reset();
			if (before !== undefined) this.deps.apply(before);
			this.deps.requestRender();
			return;
		}
		if (!action.changed) return;
		this.editing = action.state;
		this.deps.apply({ ...this.deps.query(), query: action.state.buffer });
		this.deps.requestRender();
	}

	/** Close the editor, forgetting the query it opened on. */
	reset(): void {
		this.editing = undefined;
		this.before = undefined;
	}
}
