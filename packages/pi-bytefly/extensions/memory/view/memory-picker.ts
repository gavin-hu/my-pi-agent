/**
 * Terminal UI for the memory extension: the `/memory` picker.
 *
 * `MemoryPickerComponent` is a derived dock screen. It reads the live notes on every render
 * (`entries()` refreshes from disk first) and asks for a repaint after an action settles, so an
 * external edit or a mutation is reflected without the component owning any authoritative state. The
 * frame, the cursor, the strip, the confirmation and the row each scope returns to are
 * `DockListScreen`'s; the inline note editor is the host's `Editor`, whose keyboard the field owns
 * while it is open ([`field.ts`](../../../packages/pi-bytefly/lib/surface/tui/field.ts)).
 *
 * The screen shows one scope at a time (`All`, `Project`, `Global`), chosen by the strip on the
 * summary row (`./tabs.ts`) — which is also where each scope's count lives, so a scope that is not
 * showing still says how much it holds. Every act is one key on the row the cursor is on: `e` edits
 * the note, `d` forgets it, and `x` clears the store it lives in after a confirmation naming the
 * count. No key asks for a second row, which is why merge and move are not here: the model's
 * `merge`, a `key` on the note, and the store's markdown are the doors they left.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { Editor, type TUI } from "@earendil-works/pi-tui";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { overLimit } from "@gavin-hu/pi-bytefly/lib/base/copy.ts";
import { type DetailContents, DockListScreen } from "@gavin-hu/pi-bytefly/lib/surface/tui/dock-screen.ts";
import { screenHint, type ScreenHint, type ViewportRowsSource } from "@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts";
import { placeScreen } from "@gavin-hu/pi-bytefly/lib/surface/tui/screen.ts";
import { clip } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import { listRow, type EmptyState } from "@gavin-hu/pi-bytefly/lib/surface/tui/rows.ts";
import { placeLabel, stepPlace, TAB_HINT, type TabPlace } from "@gavin-hu/pi-bytefly/lib/surface/tui/strip.ts";
import { editorTheme, paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { GLYPHS, SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { mutationNotice, scopeLabel, type MemoryEntries } from "../format.ts";
import { daysUntil, isExpired, kindOf } from "../record.ts";
import { MAX_ENTRY_CHARS } from "../schema.ts";
import { noteLabel } from "../types.ts";
import type { MemoryScope } from "../types.ts";
import { type MemoryTab, memoryPlaces, tabEmpty, tabsFor, untrustedAttention, writeScope } from "./tabs.ts";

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

/** Docked `/memory` board: a scope-filtered note list with its acts on the row under the cursor. */
export class MemoryPickerComponent extends DockListScreen<Note> {
	private readonly editor: Editor;
	private tab: MemoryTab = "all";
	/** Scope the inline editor writes to. */
	private editorScope: MemoryScope = "project";
	/** Note being edited, or undefined while adding. */
	private editing: Note | undefined;
	private componentFocused = false;
	/** Serialises mutations so a rapid double press cannot interleave writes. */
	private chain: Promise<void> = Promise.resolve();

	constructor(
		tui: TUI,
		theme: Theme,
		private readonly callbacks: MemoryPickerCallbacks,
		onClose: () => void,
		requestRender: () => void,
		viewportRowsSource?: ViewportRowsSource,
	) {
		super({
			theme,
			title: "Memory",
			detailTitle: "Memory",
			emptyList: "No notes stored yet.",
			emptyDetail: "Nothing recorded for this note.",
			requestRender,
			onClose,
			viewportRowsSource,
		});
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
				? tabsFor(this.callbacks.trusted()).keys.filter((tab): tab is MemoryScope => tab !== "all")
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

	/** Put the cursor back on a note the store still holds, after a write moved the list. */
	private refocus(note: Note | undefined): void {
		if (note === undefined) return;
		this.cursor.id = noteKey(note);
		this.resort();
	}

	protected rows(): readonly Note[] {
		return this.notes();
	}

	protected idOf(note: Note): string {
		return noteKey(note);
	}

	/**
	 * One note row: selection marker, the scope tag, the handle and text, and where recall puts it.
	 *
	 * The tag is drawn under `All` alone. A scope tab already says which store it is, and at the floor
	 * width the tag spends eleven of thirty-eight columns repeating it; under `All` it is the only
	 * thing that names the store a `d`, an `e` or an `x` is about to write.
	 */
	protected rowLine(note: Note, width: number, selected: boolean): string {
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

	/** There is no focus block: the row carries the handle, the text and the kind already. */
	protected detailBlock(): string[] {
		return [];
	}

	/** The summary row: the strip of scopes and their counts, one ink per cell. */
	protected strip(): { places: readonly TabPlace<string>[]; active: string } {
		return { places: memoryPlaces(this.callbacks.entries(), this.callbacks.trusted()), active: this.tab };
	}

	/** The rule names the screen and the scope, so the accent is not the only mark. */
	protected headerLabel(): string {
		return `Memory${SEPARATORS.item}${placeLabel(tabsFor(this.callbacks.trusted()), this.tab)}`;
	}

	/** The reason a store is missing, which the rule says instead of a cell in the strip. */
	protected attention(): ScreenHint[] {
		return untrustedAttention(this.callbacks.trusted());
	}

	/** What an empty scope says: what is missing, and the one key that fills it. */
	protected emptyLabel(): string | EmptyState {
		return tabEmpty(this.tab);
	}

	protected listHints(): ScreenHint[] {
		return [
			"Esc close",
			{ text: "Enter/e edit", color: "accent" },
			{ text: "a add", color: "accent" },
			{ text: "d forget", color: "warn" },
			{ text: "x clear", color: "warn" },
			TAB_HINT,
			`${GLYPHS.update}/${GLYPHS.hintDown}`,
			"g/G",
		];
	}

	/** There is no pane here: `Enter` opens the editor, so this row is never drawn. */
	protected detailHints(): ScreenHint[] {
		return this.listHints();
	}

	protected detailFor(note: Note): DetailContents {
		return { title: noteLabel(note), lines: [] };
	}

	/** `Enter`: the focused note opens in the inline editor, the way `e` does. */
	protected onEnter(note: Note): boolean {
		this.startEdit(note);
		return true;
	}

	/** `e` edits, `a` adds, `d` forgets after a y/N, `x` clears the store after one: one key per act. */
	protected handleVerb(key: string, note: Note | undefined): void {
		if (key === "e") {
			this.startEdit(note);
			return;
		}
		if (key === "a") {
			this.startAdd(note);
			return;
		}
		if (key === "d" && note !== undefined) {
			this.confirm(this.confirmPrompt(note), () => this.forgetNote(note));
			return;
		}
		if (key === "x" && note !== undefined)
			this.confirm(this.clearPrompt(note.scope), () => this.clearScope(note.scope));
	}

	/** Ring the scopes; the base files the row being left and restores the one it lands on. */
	protected onTab(delta: number): boolean {
		const next = stepPlace(tabsFor(this.callbacks.trusted()), this.tab, delta);
		if (next === this.tab) return false;
		this.filePlace();
		this.tab = next;
		this.restorePlace();
		this.resort();
		return true;
	}

	/**
	 * The editor's own frame, drawn by this screen because the words are its own: the verb and the
	 * scope in the rule, the note's state under it, and the buffer as the body at the width the frame
	 * leaves. The keyboard belongs to the field, which is why this method only renders.
	 */
	render(width: number): string[] {
		if (!this.field.editing) return super.render(width);
		this.syncEditorFocus();
		const w = Math.max(1, width);
		const verb = this.editing === undefined ? "Add" : "Edit";
		const scope = scopeLabel(this.editorScope);
		const pad = w > 1 ? " " : "";
		const summary = this.editing === undefined ? `New ${scope} note` : "Editing the focused note";
		const body: string[] = [];
		for (const line of this.field.openEditor?.render(Math.max(1, w - 2)) ?? []) body.push(`${pad}${line}`);
		return placeScreen(
			{
				title: `Memory · ${verb} ${scope}`,
				summaryLine: clip(`  ${paint(this.theme, "meta", summary)}`, w),
				body: { rows: body, line: (line) => line, empty: false },
				hint: screenHint(this.theme, w, ["Enter save", "Esc cancel"]),
			},
			{ theme: this.theme, width: w, height: this.options.viewportRowsSource },
		).lines;
	}

	private startEdit(note: Note | undefined): void {
		if (!note) return;
		if (note.scope === "project" && !this.callbacks.trusted()) {
			this.notify("Project memory is unavailable for an untrusted project.", "warn");
			return;
		}
		this.editing = note;
		this.editorScope = note.scope;
		this.editor.setText(note.text);
		this.field.edit(this.editor, () => this.cancelEditor());
		this.syncEditorFocus();
	}

	private startAdd(focused: Note | undefined): void {
		this.editing = undefined;
		this.editorScope = writeScope(this.tab, focused?.scope, this.callbacks.trusted());
		this.editor.setText("");
		this.field.edit(this.editor, () => this.cancelEditor());
		this.syncEditorFocus();
	}

	private cancelEditor(): void {
		this.editing = undefined;
		this.field.closeEdit();
		this.syncEditorFocus();
	}

	private submitEditor(value: string): void {
		const text = sanitizeLine(value).trim();
		const editing = this.editing;
		const scope = this.editorScope;
		this.editing = undefined;
		this.field.closeEdit();
		this.syncEditorFocus();

		if (text.length === 0) {
			this.notify("A note cannot be blank.");
			return;
		}
		if (text.length > MAX_ENTRY_CHARS) {
			this.notify(overLimit("The note", text.length, MAX_ENTRY_CHARS));
			return;
		}

		this.run(async () => {
			if (editing) {
				if (text === editing.text) {
					this.notify("Unchanged.");
					return;
				}
				const changed = await this.callbacks.update(scope, selectorOf(editing), text);
				this.notify(mutationNotice("update", changed, scope));
				if (changed) this.refocus({ scope, text });
				return;
			}
			const result = await this.callbacks.add(scope, text);
			if (result.changed) {
				this.notify(`Added ${scopeLabel(scope)} note.`);
				this.refocus({ scope, text });
			} else {
				this.notify(`Already remembered: ${result.existing ?? text}`);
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
			this.notify(mutationNotice("forget", changed, note.scope));
			// Only a note that left the store hands the focus to its neighbour; one that was already
			// gone is still on screen, and the cursor stays on it.
			this.refocus(changed ? neighbour : note);
		});
	}

	/** `x`: empty the store the focused note lives in, after a confirmation that names the count. */
	private clearScope(scope: MemoryScope): void {
		this.run(async () => {
			const cleared = await this.callbacks.clear(scope);
			this.notify(cleared ? `Cleared ${scopeLabel(scope)} memory.` : `No ${scopeLabel(scope)} memory to clear.`);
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
				this.notify(`Memory not saved: ${messageOf(error)}`, "bad");
			})
			.then(() => {
				this.options.requestRender();
			});
	}

	private syncEditorFocus(): void {
		this.editor.focused = this.componentFocused && this.field.editing;
	}

	/** The trailing cell: the kind, and for a status how many days recall has left, or that it has none. */
	private kindCell(note: Note): string {
		const kind = kindOf(note);
		if (kind !== "status") return kind;
		const now = this.callbacks.now?.() ?? Date.now();
		// An expired status is still stored and no longer recalled: the row says so, which makes `d`
		// and `x` informed rather than a guess at a negative day count.
		if (isExpired(note, now)) return `${kind} expired`;
		const days = daysUntil(note, now);
		return days === undefined ? kind : `${kind} ${days}d`;
	}

	private confirmPrompt(note: Note): string {
		const label = sanitizeLine(noteLabel(note));
		const clipped = label.length > 40 ? `${label.slice(0, 39)}…` : label;
		return `Forget ${scopeLabel(note.scope)} note "${clipped}"? y/N`;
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
		this.options.requestRender();
	}
}
