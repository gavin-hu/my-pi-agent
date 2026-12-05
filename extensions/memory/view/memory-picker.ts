/**
 * Terminal UI for the memory extension: the `/memory` picker.
 *
 * `MemoryPickerComponent` is a derived dock screen. It reads the live notes on
 * every render (`entries()` refreshes from disk first) and asks for a repaint
 * after an action settles, so an external edit or a mutation is reflected
 * without the component owning any authoritative state. Navigation and scroll
 * math come from `lib/surface/tui/cursor.ts` and the screen chrome from `lib/surface/tui/frame.ts`;
 * the inline note editor is the shared `Editor` from `@earendil-works/pi-tui`.
 *
 * The screen shows one scope at a time (`All`, `Project`, `Global`), chosen by the strip on the
 * summary row (`./tabs.ts`) — which is also where each scope's count lives, so a scope that is not
 * showing still says how much it holds. Every act is one key on the row the cursor is on: `e` edits
 * the note, `d` forgets it, and `x` clears the store it lives in after a confirmation naming the
 * count. No key asks for a second row, which is why merge and move are not here: the model's
 * `merge`, a `key` on the note, and the store's markdown are the doors they left.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import {
	Editor,
	Key,
	matchesKey,
	type Component,
	type TUI,
	type TuiMouseEvent,
	type TuiMouseEventResult,
} from "@earendil-works/pi-tui";
import { sanitizeLine } from "../../../lib/kernel/core/text.ts";
import { overLimit } from "../../../lib/kernel/core/copy.ts";
import { ConfirmState } from "../../../lib/surface/tui/confirm.ts";
import {
	formatRange,
	isCloseKey,
	isShiftTab,
	ListCursor,
	navigateList,
	scrollList,
} from "../../../lib/surface/tui/cursor.ts";
import { frameRows, screenFrame, screenHint, type ViewportRowsSource } from "../../../lib/surface/tui/frame.ts";
import { editorTheme } from "../../../lib/surface/tui/tokens.ts";
import { cells, clip } from "../../../lib/surface/tui/fit.ts";
import { emptyState, listRow } from "../../../lib/surface/tui/rows.ts";
import { paint } from "../../../lib/surface/tui/tokens.ts";
import { messageOf } from "../errors.ts";
import { mutationNotice, scopeLabel, type MemoryEntries } from "../format.ts";
import { daysUntil, isExpired, kindOf } from "../record.ts";
import { MAX_ENTRY_CHARS } from "../schema.ts";
import { noteLabel } from "../types.ts";
import type { MemoryScope } from "../types.ts";
import { GLYPHS, SEPARATORS } from "../../../lib/surface/tui/glyphs.ts";
import { type MemoryTab, nextTab, tabCells, tabEmpty, tabLabel, tabsFor, writeScope } from "./tabs.ts";

/** Rows the screen shows when the terminal height is unknown. */
const SCREEN_DEFAULT_ROWS = 14;

/** The live store and the mutations the picker drives. */
export interface MemoryPickerCallbacks {
	/** Current notes, refreshed from disk first. */
	entries(): MemoryEntries;
	/** Whether the project store may be read and written. */
	trusted(): boolean;
	/** The moment a status's remaining days are counted from; absent reads the wall clock. */
	now?(): number;
	add(scope: MemoryScope, text: string): Promise<{ changed: boolean; existing?: string }>;
	update(scope: MemoryScope, from: string, to: string): Promise<boolean>;
	forget(scope: MemoryScope, entry: string): Promise<boolean>;
	/** Empty one store; returns whether it held anything to remove. */
	clear(scope: MemoryScope): Promise<boolean>;
}

/** One note in the flat, filtered list. */
interface Note {
	scope: MemoryScope;
	text: string;
	/** Six lower-case hex, minted on first write; absent on a line nothing has rewritten. */
	id?: string;
	/** The belief this note is the live value of; absent on a loose note. */
	key?: string;
	/** Where recall puts it. */
	kind?: "policy" | "fact" | "status";
	/** When a `status` stops being recalled. */
	expires?: string;
	/** The session label that wrote it, when the store records one. */
	by?: string;
}

/** Identity of a note: its handle when it has one, else its scope and exact text. */
function noteKey(note: Note): string {
	return `${note.scope}\u0000${note.id ?? note.text}`;
}

/** The name a mutation uses for a note: its handle, its belief, then its text. */
function selectorOf(note: Note): string {
	return note.id ?? note.key ?? note.text;
}

/** Dismissible `/memory` screen: a scope-filtered note list with inline actions. */
export class MemoryPickerComponent implements Component {
	private readonly cursor: ListCursor;
	private readonly editor: Editor;

	private tab: MemoryTab = "all";
	private mode: "list" | "edit" | "add" = "list";
	/** Scope the inline editor writes to. */
	private editorScope: MemoryScope = "project";
	/** Note being edited, or undefined while adding. */
	private editing: Note | undefined;
	/** The y/N confirmation, shared with the other destructive screens. */
	private readonly confirm = new ConfirmState();
	/** Transient feedback shown in place of the hint. */
	private notice: string | undefined;
	private componentFocused = false;
	/**
	 * The row each scope returns to, keyed by note identity. One map rather than a field per scope,
	 * and one writer ({@link focus}) rather than the six assignments a single `selectedKey` needed —
	 * which is what stopped a switch quietly returning the reader to row 0.
	 */
	private readonly focusByTab = new Map<MemoryTab, string>();
	/** Serialises mutations so a rapid double press cannot interleave writes. */
	private chain: Promise<void> = Promise.resolve();

	constructor(
		tui: TUI,
		private readonly theme: Theme,
		private readonly callbacks: MemoryPickerCallbacks,
		private readonly onClose: () => void,
		private readonly requestRender: () => void,
		private readonly viewportRowsSource?: ViewportRowsSource,
	) {
		this.cursor = new ListCursor(() => this.requestRender());
		this.editor = new Editor(tui, editorTheme(theme));
		this.editor.onSubmit = (value) => this.submitEditor(value);
	}

	/** The flat, filtered note list, in project-then-global order. */
	private notes(): Note[] {
		const entries = this.callbacks.entries();
		// `All` lists both stores; a scope tab lists its own. A store this session may not read is not
		// on the strip at all, so it cannot be asked for here either.
		const scopes: readonly MemoryScope[] =
			this.tab === "all"
				? tabsFor(this.callbacks.trusted()).filter((tab): tab is MemoryScope => tab !== "all")
				: [this.tab];
		const notes: Note[] = [];
		for (const scope of scopes) {
			for (const note of entries[scope]) {
				notes.push({
					scope,
					text: note.text,
					...(note.id === undefined ? {} : { id: note.id }),
					...(note.key === undefined ? {} : { key: note.key }),
					...(note.kind === undefined ? {} : { kind: note.kind }),
					...(note.expires === undefined ? {} : { expires: note.expires }),
					...(note.by === undefined ? {} : { by: note.by }),
				});
			}
		}
		return notes;
	}

	/** The selected note's key in the scope on screen, or undefined for a scope with no place yet. */
	private focusKey(): string | undefined {
		return this.focusByTab.get(this.tab);
	}

	/** Record `note` as the row this scope returns to; an absent note forgets the scope's place. */
	private focus(note: Note | undefined): void {
		if (note === undefined) this.focusByTab.delete(this.tab);
		else this.focusByTab.set(this.tab, noteKey(note));
	}

	/** Index of the selected note in `notes`, re-derived from its key. */
	private focusIndex(notes: Note[]): number {
		if (notes.length === 0) return 0;
		const key = this.focusKey();
		const found = key ? notes.findIndex((note) => noteKey(note) === key) : -1;
		return found >= 0 ? found : 0;
	}

	/** Move the focus to `index`, recording the note's key. Never repaints. */
	private focusIndexNow(index: number, notes: Note[]): void {
		if (notes.length === 0) {
			this.focus(undefined);
			return;
		}
		const clamped = Math.min(Math.max(0, index), notes.length - 1);
		this.focus(notes[clamped]);
		this.cursor.selected = clamped;
		this.cursor.sync(notes.length);
	}

	/**
	 * Move to the neighbouring scope, the ring wrapping at both ends.
	 *
	 * Each scope files its own row as it is left, so coming back is coming back to a place: the key
	 * is re-derived against the new list on the next render, and a scope with no place yet opens on
	 * its first row.
	 */
	private switchTab(delta: number): void {
		const next = nextTab(this.tab, delta, this.callbacks.trusted());
		if (next === this.tab) return;
		const notes = this.notes();
		this.focus(notes[this.cursor.selected]);
		this.tab = next;
		this.requestRender();
	}

	private startEdit(note: Note | undefined): void {
		if (!note) return;
		if (note.scope === "project" && !this.callbacks.trusted()) {
			this.notice = "Project memory is unavailable for an untrusted project.";
			this.requestRender();
			return;
		}
		this.mode = "edit";
		this.editing = note;
		this.editorScope = note.scope;
		this.editor.setText(note.text);
		this.syncEditorFocus();
		this.requestRender();
	}

	private startAdd(focused: Note | undefined): void {
		this.mode = "add";
		this.editing = undefined;
		this.editorScope = writeScope(this.tab, focused?.scope, this.callbacks.trusted());
		this.editor.setText("");
		this.syncEditorFocus();
		this.requestRender();
	}

	private cancelEditor(): void {
		this.mode = "list";
		this.editing = undefined;
		this.syncEditorFocus();
		this.notice = undefined;
		this.requestRender();
	}

	private submitEditor(value: string): void {
		const text = sanitizeLine(value).trim();
		const editing = this.editing;
		const scope = this.editorScope;
		this.mode = "list";
		this.editing = undefined;
		this.syncEditorFocus();

		if (text.length === 0) {
			this.notice = "A note cannot be blank.";
			this.requestRender();
			return;
		}
		if (text.length > MAX_ENTRY_CHARS) {
			this.notice = overLimit("The note", text.length, MAX_ENTRY_CHARS);
			this.requestRender();
			return;
		}

		this.run(async () => {
			if (editing) {
				if (text === editing.text) {
					this.notice = "Unchanged.";
					return;
				}
				const changed = await this.callbacks.update(scope, selectorOf(editing), text);
				this.notice = mutationNotice("update", changed, scope);
				if (changed) this.focus({ scope, text });
				return;
			}
			const result = await this.callbacks.add(scope, text);
			if (result.changed) {
				this.notice = `Added ${scopeLabel(scope)} note.`;
				this.focus({ scope, text });
			} else {
				this.notice = `Already remembered: ${result.existing ?? text}`;
			}
		});
	}

	private forgetNote(note: Note): void {
		// Capture the neighbour before the write so the focus lands on it after.
		const before = this.notes();
		const at = before.findIndex((item) => noteKey(item) === noteKey(note));
		const neighbour = before[at + 1] ?? before[at - 1];
		this.run(async () => {
			const changed = await this.callbacks.forget(note.scope, selectorOf(note));
			this.notice = mutationNotice("forget", changed, note.scope);
			// Only a note that left the store hands the focus to its neighbour; one that was
			// already gone is still on screen, and the cursor stays on it.
			if (changed) this.focus(neighbour);
			else this.focus(note);
		});
	}

	/** `x`: empty the store the focused note lives in, after a confirmation that names the count. */
	private clearScope(scope: MemoryScope): void {
		this.run(async () => {
			const cleared = await this.callbacks.clear(scope);
			this.notice = cleared ? `Cleared ${scopeLabel(scope)} memory.` : `No ${scopeLabel(scope)} memory to clear.`;
		});
	}

	/** The confirmation `x` shows: the store, what it holds, and how much of that is already dead. */
	private clearPrompt(scope: MemoryScope): string {
		const notes = this.callbacks.entries()[scope];
		const now = this.callbacks.now?.() ?? Date.now();
		const expired = notes.filter((note) => kindOf(note) === "status" && isExpired(note, now)).length;
		const count = `${notes.length} note${notes.length === 1 ? "" : "s"}`;
		const stale = expired === 0 ? "" : `, ${expired} expired`;
		return `Clear ${scopeLabel(scope)} memory? ${count}${stale}. This cannot be undone. y/N`;
	}

	/** Run a mutation off the shared chain, then repaint from the new state. */
	private run(action: () => Promise<void>): void {
		this.chain = this.chain
			.then(action)
			.catch((error: unknown) => {
				this.notice = `Memory not saved: ${messageOf(error)}`;
			})
			.then(() => {
				this.requestRender();
			});
	}

	private syncEditorFocus(): void {
		this.editor.focused = this.componentFocused && this.mode !== "list";
	}

	private handleConfirm(data: string): void {
		if (this.confirm.resolve(data) !== undefined) this.requestRender();
	}

	handleInput(data: string): void {
		if (this.mode !== "list") {
			if (isCloseKey(data) || matchesKey(data, Key.escape)) {
				this.cancelEditor();
				return;
			}
			this.editor.handleInput(data);
			this.requestRender();
			return;
		}
		if (this.confirm.pending) {
			this.handleConfirm(data);
			return;
		}
		if (isCloseKey(data) || data === "q") {
			this.onClose();
			return;
		}
		if (this.notice !== undefined) this.notice = undefined;

		const notes = this.notes();
		this.focusIndexNow(this.focusIndex(notes), notes);
		if (navigateList(data, this.cursor, notes.length)) {
			this.focus(notes[this.cursor.selected]);
			this.requestRender();
			return;
		}
		const focused = notes[this.cursor.selected];
		if (matchesKey(data, Key.tab) || isShiftTab(data)) this.switchTab(matchesKey(data, Key.tab) ? 1 : -1);
		else if (matchesKey(data, Key.enter) || data === "e") this.startEdit(focused);
		else if (data === "a") this.startAdd(focused);
		else if (data === "d") {
			if (!focused) return;
			this.confirm.ask(this.confirmPrompt(focused), () => this.forgetNote(focused));
			this.requestRender();
		} else if (data === "x") {
			if (!focused) return;
			this.confirm.ask(this.clearPrompt(focused.scope), () => this.clearScope(focused.scope));
			this.requestRender();
		}
	}

	/** Wheel scrolling moves the selection, matching the other list screens. */
	handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
		if (this.mode !== "list" || this.confirm.pending) return undefined;
		const notes = this.notes();
		const handled = scrollList(event, this.cursor, notes.length);
		if (handled) this.focus(notes[this.cursor.selected]);
		return handled;
	}

	invalidate(): void {
		this.editor.invalidate();
	}

	dispose(): void {
		this.editor.focused = false;
	}

	get focused(): boolean {
		return this.componentFocused;
	}

	set focused(value: boolean) {
		if (this.componentFocused === value) return;
		this.componentFocused = value;
		this.syncEditorFocus();
		this.requestRender();
	}

	/**
	 * The summary row: the strip of scopes and their counts, fitted as cells so a narrow terminal
	 * drops a whole tab rather than cutting one in half. It is the row a summary already spent, so a
	 * scope costs no row of its own.
	 */
	private summary(width: number): string {
		const separator = paint(this.theme, "meta", SEPARATORS.item);
		const strip = cells(this.tabCells(), Math.max(1, width - 2), {
			align: "drop",
			separator,
			overflow: paint(this.theme, "faint", "…"),
		});
		return clip(`  ${strip}`, width);
	}

	/** Every scope with what it lists, the one on screen accented, and the reason a store is missing. */
	private tabCells(): string[] {
		return tabCells(this.theme, this.callbacks.entries(), this.tab, this.callbacks.trusted());
	}

	/**
	 * One note row: selection marker, the scope tag, the handle and text, and where recall puts it.
	 *
	 * The tag is drawn under `All` alone. A scope tab already says which store it is, and at the floor
	 * width the tag spends eleven of thirty-eight columns repeating it; under `All` it is the only
	 * thing that names the store a `d`, an `e` or an `x` is about to write.
	 */
	private noteRow(note: Note, selected: boolean, width: number): string {
		const tagged = this.tab === "all";
		const tag = tagged ? `${paint(this.theme, "meta", scopeLabel(note.scope))} ${paint(this.theme, "faint", "·")}` : "";
		const handle = note.id === undefined ? "" : `[${note.id}] `;
		return listRow(this.theme, width, {
			selected,
			leading: tag,
			label: sanitizeLine(`${handle}${noteLabel(note)}`),
			labelRole: selected ? "accent" : "label",
			// The row kit paints the trailing cell; painting here too nests two resets.
			trailing: this.kindCell(note),
			trailingRole: "meta",
		});
	}

	/** The trailing cell: the kind, and for a status how many days recall has left, or that it has none. */
	private kindCell(note: Note): string {
		const kind = kindOf(note);
		if (kind !== "status") return kind;
		const now = this.callbacks.now?.() ?? Date.now();
		// An expired status is still stored and no longer recalled: the row says so, which makes
		// `d` and `x` informed rather than a guess at a negative day count.
		if (isExpired(note, now)) return `${kind} expired`;
		const days = daysUntil(note, now);
		return days === undefined ? kind : `${kind} ${days}d`;
	}

	private confirmPrompt(note: Note): string {
		const label = sanitizeLine(noteLabel(note));
		const clipped = label.length > 40 ? `${label.slice(0, 39)}…` : label;
		return `Forget ${scopeLabel(note.scope)} note "${clipped}"? y/N`;
	}

	private renderEditor(width: number): string[] {
		const verb = this.mode === "edit" ? "Edit" : "Add";
		const scope = scopeLabel(this.editorScope);
		const pad = width > 1 ? " " : "";
		const summary = this.mode === "edit" ? "Editing the focused note" : `New ${scope} note`;
		const body: string[] = [];
		for (const line of this.editor.render(Math.max(1, width - 2))) body.push(`${pad}${line}`);
		return screenFrame({
			theme: this.theme,
			width,
			title: `Memory · ${verb} ${scope}`,
			summary: clip(`  ${paint(this.theme, "meta", summary)}`, width),
			body,
			hint: screenHint(this.theme, width, ["Enter save", "Esc cancel"]),
		}).lines;
	}

	render(width: number): string[] {
		const w = Math.max(1, width);
		this.syncEditorFocus();
		if (this.mode !== "list") return this.renderEditor(w);

		const notes = this.notes();
		this.cursor.visible = frameRows({ summary: true }, this.viewportRowsSource, notes.length, SCREEN_DEFAULT_ROWS);
		this.focusIndexNow(this.focusIndex(notes), notes);

		const body: string[] = [];
		if (notes.length === 0) {
			body.push(...emptyState(this.theme, w, tabEmpty(this.tab)));
		} else {
			const { start, end } = this.cursor.window(notes.length);
			for (let index = start; index < end; index++) {
				body.push(this.noteRow(notes[index], index === this.cursor.selected, w));
			}
		}

		const pending = this.confirm.pending;
		const hint = pending
			? clip(`  ${paint(this.theme, "warn", pending.prompt)}`, w)
			: this.notice !== undefined
				? clip(`  ${paint(this.theme, "meta", this.notice)}`, w)
				: screenHint(this.theme, w, [
						"Esc close",
						{ text: "Enter/e edit", color: "accent" },
						{ text: "a add", color: "accent" },
						{ text: "d forget", color: "warn" },
						{ text: "x clear", color: "warn" },
						"Tab scope",
						`${GLYPHS.update}/${GLYPHS.hintDown}`,
						"g/G",
					]);

		return screenFrame({
			theme: this.theme,
			width: w,
			title: `Memory${SEPARATORS.item}${tabLabel(this.tab)}`,
			summary: this.summary(w),
			body,
			range: this.cursor.clipped(notes.length)
				? formatRange(this.theme, w, { ...this.cursor.window(notes.length), total: notes.length })
				: undefined,
			hint,
		}).lines;
	}
}
