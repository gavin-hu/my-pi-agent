/**
 * The note composer: one note, at one place, with a kind.
 *
 * The terminal cannot select words, so the place a note is filed under is a *section* — the one the
 * review screen is showing when `c` is pressed — and the composer exists to let the reader change it
 * without a picker: `Tab` walks the three fields, `←`/`→` change the focused one's value. A plan that
 * fits one screen has one scroll position, so "the section you are looking at" cannot reach the rest
 * of it; this header is what makes every section reachable at any terminal height.
 *
 * Two exits, both named in the footer: `Enter` adds the note (an empty body deletes a draft — a note
 * with no words is not a note), and `Esc` puts the pen down and keeps the words, so `c` reopens them.
 * `Ctrl+C` is the one key that leaves the review itself: it hands back `interrupt`, whatever layer
 * holds the keyboard, exactly as the screen does.
 *
 * Value-only: it draws rows and returns a note. Where the note is stored, and whether a draft is a
 * ledger record yet, belongs to the screen.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import {
	type Component,
	Editor,
	Key,
	matchesKey,
	type TUI,
	truncateToWidth,
	wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import { isCloseKey, isInterruptKey } from "@gavin-hu/pi-bytefly/lib/surface/tui/cursor.ts";
import { screenHint } from "@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts";
import { editorTheme, paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { NOTE_KINDS, type NoteIntent } from "../doc/notes.ts";

/** One place a note may be filed at: the section's id, and the name the screen prints. */
export interface NotePlace {
	id: string;
	title: string;
}

/** The note as the composer hands it back. */
export interface NoteDraft {
	place: string;
	kind: NoteIntent;
	body: string;
}

/**
 * How the composer was left.
 *
 * `add` is `Enter`, `hold` is `Esc` — the words are kept and `c` reopens them — and `interrupt` is
 * `Ctrl+C`, which is the review's own ending and not the note's.
 */
export interface NoteComposerResult {
	action: "add" | "hold" | "interrupt";
	note: NoteDraft;
}

export interface NoteComposerOptions {
	theme: Theme;
	/** The sections at all, in document order: the only places a note may name. */
	places: readonly NotePlace[];
	/** Where it opens: the section the screen showed, or the place of the draft being edited. */
	place: string;
	/** The kind a draft already carries; a new note is the web's default, `note`. */
	kind?: NoteIntent;
	/** The words a draft already holds, so `c` on an open note edits it rather than twinning it. */
	text?: string;
	/** The handle the body's cursor draws through. Without one the body is a plain buffer. */
	tui?: TUI;
	requestRender(): void;
	onClose(result: NoteComposerResult): void;
}

/** The focus ring, in the order `Tab` walks it: the words first, because that is what a reader types. */
export const NOTE_FIELDS = ["body", "place", "kind"] as const;
export type NoteField = (typeof NOTE_FIELDS)[number];

/** Body rows drawn before the top of a long note scrolls away: a composer, not a page. */
const MAX_BODY_ROWS = 6;
/** Columns the body hangs at, so it reads as the block it is about. */
const BODY_COLUMN = 4;

/** One step around a list, in either direction. */
function wrap(index: number, length: number): number {
	if (length <= 0) return 0;
	return ((index % length) + length) % length;
}

/** This note's composer. */
export class NoteComposer implements Component {
	private field: NoteField = "body";
	private placeIndex: number;
	private kindIndex: number;
	/** The body's cursor, when the terminal offers a handle to draw one through. */
	private readonly editor: Editor | null;
	/** The body without a handle: `Tab` and `Esc` are still its keys, typing still appends. */
	private buffer: string;

	constructor(private readonly options: NoteComposerOptions) {
		const places = options.places;
		this.placeIndex = Math.max(
			0,
			places.findIndex((entry) => entry.id === options.place),
		);
		this.kindIndex = Math.max(
			0,
			NOTE_KINDS.findIndex((entry) => entry.id === (options.kind ?? "note")),
		);
		this.buffer = options.text ?? "";
		if (!options.tui) {
			this.editor = null;
			return;
		}
		const editor = new Editor(options.tui, editorTheme(options.theme));
		editor.setText(this.buffer);
		editor.focused = true;
		editor.onSubmit = () => this.close("add");
		this.editor = editor;
	}

	/** The place the note will be filed under; the first section when the screen named none. */
	private place(): NotePlace {
		return this.options.places[this.placeIndex] ?? { id: "", title: "" };
	}

	/** The kind, as the record spells it. */
	private kind(): NoteIntent {
		return NOTE_KINDS[this.kindIndex]?.id ?? "note";
	}

	/** The body as it stands, from the cursor or the buffer. */
	private body(): string {
		return (this.editor ? this.editor.getText() : this.buffer).trim();
	}

	/** Hand the note back, with how the composer was left. */
	private close(action: NoteComposerResult["action"]): void {
		this.options.onClose({ action, note: { place: this.place().id, kind: this.kind(), body: this.body() } });
	}

	/** Move the focus ring, drawing the new field as focused. */
	private focus(field: NoteField): void {
		this.field = field;
		if (this.editor) this.editor.focused = field === "body";
		this.options.requestRender();
	}

	/** Change the focused field's value by one step. */
	private cycle(delta: number): void {
		if (this.field === "place") this.placeIndex = wrap(this.placeIndex + delta, this.options.places.length);
		else if (this.field === "kind") this.kindIndex = wrap(this.kindIndex + delta, NOTE_KINDS.length);
		this.options.requestRender();
	}

	/** The body without an editor: append what was typed, and let `Enter` finish the note. */
	private type(data: string): void {
		if (matchesKey(data, Key.backspace)) {
			this.buffer = this.buffer.slice(0, -1);
			this.options.requestRender();
			return;
		}
		// Control keys are not text, and a paste arrives as its own bytes.
		if (data.length === 1 && data >= " ") this.buffer += data;
		else if (data.length > 1 && !data.startsWith("\u001b")) this.buffer += data.replace(/\r?\n/g, " ");
		this.options.requestRender();
	}

	handleInput(data: string): void {
		// The review's one absolute key: a reader asking for the turn to stop is not asking for a note.
		if (isInterruptKey(data)) {
			this.close("interrupt");
			return;
		}
		if (isCloseKey(data)) {
			// Esc peels the composer's own layers first: a header field returns to the words, and only
			// the words put the pen down.
			if (this.field === "body") this.close("hold");
			else this.focus("body");
			return;
		}
		if (matchesKey(data, Key.tab)) {
			this.focus(NOTE_FIELDS[(NOTE_FIELDS.indexOf(this.field) + 1) % NOTE_FIELDS.length] ?? "body");
			return;
		}
		// Enter finishes the note from any field: the header is a caption on the words, and a reader who
		// stepped into it to change the place should not have to step back out to add the note.
		if (matchesKey(data, Key.enter)) {
			this.close("add");
			return;
		}
		if (this.field !== "body") {
			if (matchesKey(data, Key.left) || data === "h") this.cycle(-1);
			else if (matchesKey(data, Key.right) || data === "l") this.cycle(1);
			return;
		}
		if (this.editor) {
			this.editor.handleInput(data);
			this.options.requestRender();
			return;
		}
		this.type(data);
	}

	/** One header field: its name, its value between the arrows, and whether it has the focus. */
	private fieldRow(field: "place" | "kind", name: string, value: string): string {
		const theme = this.options.theme;
		const focused = this.field === field;
		const lead = paint(theme, focused ? "label" : "faint", name);
		const arrow = paint(theme, "faint", "\u2039");
		const right = paint(theme, "faint", "\u203a");
		const shown = paint(theme, focused ? "accent" : "meta", value);
		return `${lead} ${arrow} ${shown} ${right}`;
	}

	/** The body's rows, from the end, so a long note keeps its cursor on screen. */
	private bodyRows(width: number): string[] {
		const room = Math.max(1, width - BODY_COLUMN);
		const text = this.editor ? null : `${this.buffer}\u258f`;
		const lines =
			text === null
				? (this.editor?.render(room) ?? [])
				: wrapTextWithAnsi(paint(this.options.theme, "label", text), room);
		const shown = lines.slice(-MAX_BODY_ROWS);
		const indent = " ".repeat(BODY_COLUMN);
		return shown.map((line) => truncateToWidth(`${indent}${line}`, Math.max(1, width)));
	}

	render(width: number): string[] {
		const theme = this.options.theme;
		const w = Math.max(1, width);
		const dot = paint(theme, "faint", "\u00b7");
		const head = `  ${paint(theme, "meta", "Note")} ${dot} ${this.fieldRow("place", "place", this.place().title)} ${dot} ${this.fieldRow("kind", "kind", this.kind())}`;
		const lines: string[] = [truncateToWidth(head, w), ...this.bodyRows(w)];
		lines.push(
			screenHint(theme, w, [
				{ text: "Enter add", color: "ok" },
				"Tab field",
				"\u2190/\u2192 value",
				"Esc back to plan",
			]),
		);
		return lines;
	}

	invalidate(): void {
		this.editor?.invalidate();
	}
}
