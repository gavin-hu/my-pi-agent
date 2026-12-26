/**
 * The bytefly settings center: one settings list in the shared dock frame, showing
 * Global and Project side by side.
 *
 * Settings is one list of the curated preferences, grouped under four headings, with
 * a pinned header line over the two value columns that names each layer's write
 * target, and an active write layer that `s` flips. The frame is `DockListScreen`'s —
 * rule, lead header, the shared body height, the focused row's two facts, the hint
 * row — and a row is the marker, the label and the two layer cells.
 *
 * The component owns the filter, the settings editor and the list rows. It is
 * derived: every render rebuilds from the settings surface, and the base keeps the
 * cursor on its row by id. Five keys plus Enter's detail pane, and the hint row names
 * them.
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
import { entryKey, type PanelEntry } from "./tui/entries.ts";
import { factRows, layerFacts, type FactPaths } from "./tui/facts.ts";
import { hintsFor, keyFor, type PanelKeyId } from "./tui/keys.ts";
import { attentionFor, tallestBody, type ViewSource } from "./tui/section-view.ts";
import { SettingsSection } from "./tui/settings-section.ts";
import {
	columnHeader,
	editHints,
	groupLine,
	settingColumns,
	settingRow,
	type SettingColumns,
} from "./tui/settings-view.ts";

/** Host seams for the settings center, injected by the command runner. */
export interface PanelComponentOptions {
	/** The settings rows, values, active layer, and writes. */
	settings: SettingsSurface;
	theme: Theme;
	agentDir: string;
	/** The session working directory, for the file the header names. */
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
	/** The label and value-cell widths the current frame measured, in columns. */
	private columns: SettingColumns = { labelColumn: 0, cellWidth: 0 };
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
			minRows: () => tallestBody(this.source()),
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

	/** The writes waiting for the setting on screen, one per scope at most. */
	private pendingFor(entry: PanelEntry | undefined): readonly PendingWrite[] {
		if (entry?.kind !== "setting") return [];
		const key = entry.setting.global.id;
		return this.panel.settings.pending().filter((write) => write.key === key);
	}

	/** The paths the header and the Enter pane name. */
	private paths(): FactPaths {
		return {
			scope: this.panel.settings.scope(),
			cwd: this.panel.cwd,
			agentDir: this.panel.agentDir,
			settingsRoot: this.panel.settingsRoot,
		};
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

	/** The entries of the list. */
	protected rows(): readonly PanelEntry[] {
		return this.settingsSection.entries();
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
		const editing =
			this.settingsSection.editingState?.id === entry.setting.global.id ? this.settingsSection.editingState : undefined;
		return settingRow(
			this.theme,
			width,
			entry.setting,
			selected,
			editing,
			this.columns,
			this.panel.settings.scope(),
			this.panel.settings.projectAvailable(),
			this.pendingFor(entry),
		);
	}

	/** The lead line: the two layer headers, at the cells' own columns. */
	protected leadLines(width: number): readonly string[] {
		return [
			columnHeader(
				this.theme,
				width,
				this.columns,
				this.panel.settings.scope(),
				this.panel.settings.projectAvailable(),
				this.paths(),
			),
		];
	}

	/**
	 * Whether the fact block fits beside three body rows. On a short terminal the list is what the
	 * screen is for, so the block is the first thing to give way — the same order the frame keeps.
	 */
	private factsFit(): boolean {
		const rows = typeof this.panel.viewportRows === "function" ? this.panel.viewportRows() : this.panel.viewportRows;
		// The rule, the lead header and the footer are five rows; the block costs three more.
		return rows === undefined || rows - 8 >= 3;
	}

	/** The focused row's two facts: the wrapped About or the pending writes. */
	protected detailBlock(entry: PanelEntry | undefined, width: number): readonly (string | ScreenHint)[] {
		if (entry?.kind !== "setting" || !this.factsFit()) return [];
		return factRows({
			width,
			setting: entry.setting,
			pending: this.pendingFor(entry),
			projectAvailable: this.panel.settings.projectAvailable(),
			paths: this.paths(),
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

	/** The detail pane's footer names the one key that returns to the list. */
	protected detailHints(): ScreenHint[] {
		return [{ text: "Esc back", color: "accent" }];
	}

	/** What Enter opens: the full description with both layers' values, origins and paths. */
	protected detailFor(entry: PanelEntry): DetailContents {
		if (entry.kind !== "setting") return { title: entryKey(entry) ?? "", lines: [] };
		const pair = entry.setting;
		return {
			title: pair.global.label,
			subtitle: pair.global.id,
			facts: () => layerFacts(pair, this.panel.settings.projectAvailable(), this.paths()),
			text: pair.global.description,
			tail: false,
		};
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

	/** One key, read against the table: `Space`, `s`, `u`, `/` and the close key are the screen's. */
	protected handleVerb(data: string): void {
		const key = keyFor(data);
		if (key !== undefined) this.act(key);
	}

	/** Flip the active write layer. */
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
			case "details":
				// The dock opens its pane on Enter before a list verb runs; nothing to do here.
				return;
		}
	}

	/** `Space`: change the focused setting in the active write layer. */
	private activate(): void {
		const entry = this.focusedRow;
		if (entry?.kind === "setting") this.settingsSection.changeSetting(entry.setting);
	}

	/** `u`: reset the focused setting's leaf in the active write layer. */
	private resetFocused(): void {
		const entry = this.focusedRow;
		if (entry?.kind === "setting") this.settingsSection.resetSetting(entry.setting);
	}

	/** Measures the label and value columns before the frame draws any row or the header. */
	render(width: number): string[] {
		this.columns = settingColumns(this.settingsSection.views(), width);
		return super.render(width);
	}
}
