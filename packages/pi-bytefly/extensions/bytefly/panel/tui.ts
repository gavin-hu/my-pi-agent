/**
 * The bytefly settings center: one settings list in the shared dock frame.
 *
 * Settings is one flat list of the curated preferences, grouped under four headings,
 * with one row above them that states, and flips, the scope a change is written to.
 * The frame is `DockListScreen`'s — rule, the shared body height, the focused row's
 * two facts, the hint row — and a row is a checkbox for a boolean, its label and its
 * value in a measured column.
 *
 * The component owns the filter, the settings editor and the list rows. It is
 * derived: every render rebuilds from the settings surface, and the base keeps the
 * cursor on its row by id. There is no pointer path and no help body: five keys, and
 * the hint row names them.
 *
 * Two carets are the screen's own and never the field's: the `/` query and the value a
 * setting is being typed into. Both edit **inside** the list — the row stays drawn — so
 * `onKey` claims every key while one is open, before navigation and before `Esc`.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { ListCursor } from "@gavin-hu/pi-bytefly/lib/surface/tui/cursor.ts";
import { type DetailContents, DockListScreen } from "@gavin-hu/pi-bytefly/lib/surface/tui/dock-screen.ts";
import type { ScreenHint, ViewportRowsSource } from "@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts";
import type { PendingWrite } from "../settings/pending.ts";
import type { SettingsSurface } from "../settings/runtime.ts";
import { NO_FILTER, isFiltering, type PanelFilter } from "./filter.ts";
import { FilterEditor } from "./tui/editing.ts";
import { SCOPE_ENTRY, entryKey, type PanelEntry } from "./tui/entries.ts";
import { factRows } from "./tui/facts.ts";
import { hintsFor, keyFor, type PanelKeyId } from "./tui/keys.ts";
import { attentionFor, tallestBody, type ViewSource } from "./tui/section-view.ts";
import { SettingsSection } from "./tui/settings-section.ts";
import { editHints, groupLine, scopeRow, settingLabelColumn, settingRow } from "./tui/settings-view.ts";

/** Host seams for the settings center, injected by the command runner. */
export interface PanelComponentOptions {
	/** The settings rows, values, active scope, and writes. */
	settings: SettingsSurface;
	theme: Theme;
	agentDir: string;
	/** The session working directory, for the file the fact block names. */
	cwd: string;
	/** Where the project document lives: the repository's checkout, when it is not the cwd. */
	settingsRoot?: string;
	/** Live terminal height, for the row budget. */
	viewportRows?: ViewportRowsSource;
	requestRender: () => void;
	onClose: () => void;
}

/** The settings center's screen: one settings list over one surface, one row at a time. */
export class PanelComponent extends DockListScreen<PanelEntry> {
	/** What the reader narrowed the rows to. */
	private filter: PanelFilter = NO_FILTER;
	/** The `/` editor: what is typed, and the query it opened on. */
	private readonly filterEditor: FilterEditor;
	/** The label column the current frame measured, in columns. */
	private labelColumn = 0;
	/** The caret the settings list edits with: a row's own, not the screen's. */
	private readonly caret = new ListCursor(() => this.panel.requestRender());
	/** The settings list's editor and writes. */
	private readonly settingsSection: SettingsSection;

	constructor(private readonly panel: PanelComponentOptions) {
		super({
			theme: panel.theme,
			title: "Bytefly",
			detailTitle: "Bytefly",
			emptyList: "No settings found.",
			emptyDetail: "Nothing recorded for this row.",
			requestRender: panel.requestRender,
			// `Esc` backs out of the filter before it leaves the screen: the query is the innermost
			// thing open, so the first press widens the list and the second closes.
			onClose: () => {
				if (isFiltering(this.filter)) {
					this.filter = NO_FILTER;
					panel.requestRender();
					return;
				}
				panel.onClose();
			},
			viewportRowsSource: panel.viewportRows,
			// The body is padded to its unfiltered entry count, so filtering does not resize the dock.
			minRows: () => tallestBody(this.source()) + (this.rows().length === 0 ? 2 : 0),
			fallback: 14,
		});
		this.filterEditor = new FilterEditor({
			query: () => this.filter,
			apply: (filter) => {
				this.filter = filter;
			},
			requestRender: () => panel.requestRender(),
		});
		this.settingsSection = new SettingsSection({
			surface: panel.settings,
			filter: () => this.filter,
			cursor: this.caret,
			notify: (message) => this.notify(message),
			requestRender: () => panel.requestRender(),
		});
	}

	/** The write waiting for the setting on screen, when there is one. */
	private pendingFor(setting: PanelEntry & { kind: "setting" } | undefined): PendingWrite | undefined {
		if (setting === undefined) return undefined;
		return this.panel.settings.pending().find((write) => write.key === setting.setting.id);
	}

	/** The sources the screen's content is derived from. */
	private source(): ViewSource {
		return {
			scope: this.panel.settings.scope(),
			settings: this.panel.settings,
			filter: this.filter,
			pending: this.panel.settings.pending(),
		};
	}

	/** The settings entries, the scope row first: it is screen state, not a preference. */
	private settingsEntries(): PanelEntry[] {
		return [SCOPE_ENTRY, ...this.settingsSection.entries()];
	}

	/** The entries of the list. */
	protected rows(): readonly PanelEntry[] {
		return this.settingsEntries();
	}

	/** A group heading is drawn to be read: the cursor steps over it. */
	protected selectable(entry: PanelEntry): boolean {
		return entryKey(entry) !== undefined;
	}

	protected idOf(entry: PanelEntry): string {
		return entryKey(entry) ?? "";
	}

	/** One body line, in the list's own row grammar. */
	protected rowLine(entry: PanelEntry, width: number, selected: boolean): string {
		if (entry.kind === "group") return groupLine(this.theme, width, entry);
		if (entry.kind === "scope") return scopeRow(this.theme, width, this.panel.settings.scope(), selected);
		const editing =
			this.settingsSection.editingState?.id === entry.setting.id ? this.settingsSection.editingState : undefined;
		const write = this.pendingFor(entry);
		return settingRow(this.theme, width, entry.setting, selected, editing, this.labelColumn, write !== undefined);
	}

	/**
	 * Whether the fact block fits beside three body rows. On a short terminal the list is what the
	 * screen is for, so the block is the first thing to give way — the same order the frame keeps.
	 */
	private factsFit(): boolean {
		const rows = typeof this.panel.viewportRows === "function" ? this.panel.viewportRows() : this.panel.viewportRows;
		// The rule, the summary and its blank, and the footer are six rows; the block costs three more.
		return rows === undefined || rows - 9 >= 3;
	}

	/** The focused row's two facts: where it lives, and what the key writes. */
	protected detailBlock(entry: PanelEntry | undefined, width: number): readonly (string | ScreenHint)[] {
		if (entry === undefined || !this.factsFit()) return [];
		return factRows({
			width,
			setting: entry.kind === "setting" ? entry.setting : undefined,
			scopeRow: entry.kind === "scope",
			pending: entry.kind === "setting" ? this.pendingFor(entry) : undefined,
			paths: {
				scope: this.panel.settings.scope(),
				cwd: this.panel.cwd,
				agentDir: this.panel.agentDir,
				settingsRoot: this.panel.settingsRoot,
			},
		});
	}

	/** The rule names the screen. */
	protected headerLabel(): string {
		return "Bytefly · Settings";
	}

	/** An empty list says what is missing, and the way out of a filter. */
	protected emptyLabel(): string | { label: string; hint?: string } {
		if (isFiltering(this.filter)) return { label: "Nothing matches the filter.", hint: "Esc clears it." };
		return { label: "No settings found." };
	}

	/** The rule's right edge: what the store owes a reader, never a strip cell. */
	protected attention(): ScreenHint[] {
		return attentionFor(this.source());
	}

	protected listHints(): ScreenHint[] {
		// An open editor owns the hint row: its own keys, and nothing that cannot work while typing.
		if (this.settingsSection.isEditing || this.filterEditor.isEditing) return editHints();
		return hintsFor({ filtering: isFiltering(this.filter), scope: this.panel.settings.scope() });
	}

	/** There is no pane here: `Enter` is the row's own act, so this row is never drawn. */
	protected detailHints(): ScreenHint[] {
		return this.listHints();
	}

	protected detailFor(entry: PanelEntry): DetailContents {
		return { title: entryKey(entry) ?? "", lines: [] };
	}

	/**
	 * The two carets that live inside a row take every key while they are open: the list stays drawn,
	 * so navigation, the close key and the verbs must all wait for the edit to end.
	 */
	protected onKey(data: string): boolean {
		if (this.settingsSection.isEditing) {
			this.settingsSection.handleEditingInput(data);
			return true;
		}
		if (this.filterEditor.isEditing) {
			this.filterEditor.handle(data);
			return true;
		}
		return false;
	}

	/**
	 * `Enter` claims the press and does nothing: this screen has no pane to open, and `Space` is the
	 * one key that writes, so Enter stays out of the way rather than becoming a second toggle.
	 */
	protected onEnter(): boolean {
		return true;
	}

	/** One key, read against the table: `Space`, `s`, `u`, `/` and the close key are the screen's. */
	protected handleVerb(data: string): void {
		const key = keyFor(data);
		if (key !== undefined) this.act(key);
	}

	/** Flip the scope a change is written to. */
	private switchScope(): void {
		const next = this.panel.settings.scope() === "global" ? "project" : "global";
		this.panel.settings.setScope(next);
		this.resort();
	}

	/** Run the action a key table row names. */
	private act(key: PanelKeyId): void {
		switch (key) {
			case "close":
				this.options.onClose();
				return;
			case "filter":
				this.filterEditor.open();
				return;
			case "act":
				this.activate();
				return;
			case "scope":
				this.switchScope();
				return;
			case "reset":
				this.resetFocused();
				return;
		}
	}

	/** `Space`: the focused entry's own verb — a value, or the scope. */
	private activate(): void {
		const entry = this.focusedRow;
		if (entry === undefined) return;
		if (entry.kind === "scope") {
			this.switchScope();
			return;
		}
		if (entry.kind === "setting") this.settingsSection.changeSetting(entry.setting);
	}

	/** `u`: a setting goes back to its default. */
	private resetFocused(): void {
		const entry = this.focusedRow;
		if (entry?.kind === "setting") this.settingsSection.resetSetting(entry.setting);
	}

	/** Measures the value column the rows need before the frame draws any of them. */
	render(width: number): string[] {
		this.labelColumn = settingLabelColumn(this.settingsSection.views(), width);
		return super.render(width);
	}
}
