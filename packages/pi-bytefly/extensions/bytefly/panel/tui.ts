/**
 * The control center: three places around one frame.
 *
 * Extensions lists every resolved extension with its enable checkbox, Skills the same with what its
 * `SKILL.md` declares, and Settings the curated preferences with their values — plus one row above
 * them that states, and flips, the scope a change is written to. All three are drawn by
 * `DockListScreen`'s frame — rule, strip, a shared body height, the focused row's two facts — so the
 * screen does not change shape when the place does, at any width.
 *
 * The component owns the place, the filter, the pending toggle chain, the settings editor and the
 * merged models. It is derived: every render rebuilds from the picker runtime, the skill index or the
 * settings surface, and the base keeps the cursor on its row by id. There is no pointer path and no
 * help body: seven keys, and the hint row names them.
 *
 * Two carets are the screen's own and never the field's: the `/` query and the value a setting is
 * being typed into. Both edit **inside** the list — the row stays drawn — so `onKey` claims every key
 * while one is open, before navigation and before `Esc`. The field is for a screen that collects an
 * answer with the list out of the way; a row owns its own caret.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { ListCursor } from "@gavin-hu/pi-bytefly/lib/surface/tui/cursor.ts";
import { type DetailContents, DockListScreen } from "@gavin-hu/pi-bytefly/lib/surface/tui/dock-screen.ts";
import type { ScreenHint, ViewportRowsSource } from "@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts";
import { stepPlace, type TabPlace } from "@gavin-hu/pi-bytefly/lib/surface/tui/strip.ts";
import type { PendingWrite } from "../resources/pending.ts";
import type { PickerRuntime } from "../resources/runtime.ts";
import type { ResourceKind } from "../resources/types.ts";
import { NO_FILTER, isFiltering, type PanelFilter } from "./filter.ts";
import { UNTRUSTED_SETTINGS_NOTE, type SettingView } from "../settings/catalogue.ts";
import type { SettingsSurface } from "../settings/runtime.ts";
import { PANEL_PLACES, panelPlaces, panelTitle, tabCounts, tabEmpty } from "./tabs.ts";
import type { PanelModel, PanelRow, PanelSection, SkillInfo } from "./types.ts";
import { FilterEditor } from "./tui/editing.ts";
import { SCOPE_ENTRY, entriesOf, entryKey, type PanelEntry } from "./tui/entries.ts";
import { factRows } from "./tui/facts.ts";
import { hintsFor, keyFor, type PanelKeyId } from "./tui/keys.ts";
import { groupLine, resourceRow, verdictColumn } from "./tui/list-view.ts";
import { attentionFor, modelFor, tallestBody, type ViewSource } from "./tui/section-view.ts";
import { SettingsSection } from "./tui/settings-section.ts";
import { editHints, scopeRow, settingLabelColumn, settingRow } from "./tui/settings-view.ts";

/** A section that draws a resource list rather than the settings table. */
type ListSection = ResourceKind;

/** Host seams for the control center, injected by the command runner. */
export interface PanelComponentOptions {
	/** The session's picker runtime: items, scope, toggles, dirty flag. */
	runtime: PickerRuntime;
	/** The Settings section's rows, values, and writes. */
	settings: SettingsSurface;
	/**
	 * The extension directories the install resolved: what a Settings heading is checked
	 * against. Required, because a screen that was not told would qualify nothing and say
	 * nothing about it.
	 */
	installed: ReadonlySet<string>;
	/** Narrow to one extension directory, when the command named one. */
	filter?: string;
	/** The active section to open on; Extensions by default. */
	section?: PanelSection;
	theme: Theme;
	agentDir: string;
	/** The session working directory, for the file the fact block names. */
	cwd: string;
	/** Where the project document lives: the repository's checkout, when it is not the cwd. */
	settingsRoot?: string;
	/** Live terminal height, for the row budget. */
	viewportRows?: ViewportRowsSource;
	requestRender: () => void;
	/** Read every resolved skill's metadata; called once, when Skills first needs it. */
	skills: () => ReadonlyMap<string, SkillInfo>;
	onClose: () => void;
}

/** The control center's screen: three places over one store, one row at a time. */
export class PanelComponent extends DockListScreen<PanelEntry> {
	/** Serialises toggles so a rapid double press applies twice, not once. */
	private chain: Promise<void> = Promise.resolve();
	/** Skill metadata, read once when the Skills section first needs it. */
	private skillIndex: ReadonlyMap<string, SkillInfo> | undefined;
	/** What the reader narrowed the rows to. */
	private filter: PanelFilter = NO_FILTER;
	/** The `/` editor: what is typed, and the query it opened on. */
	private readonly filterEditor: FilterEditor;
	/** The label column and the verdict column the current frame measured, in columns. */
	private labelColumn = 0;
	private verdicts = 0;
	/** The caret the Settings section edits with: a row's own, not the screen's. */
	private readonly caret = new ListCursor(() => this.panel.requestRender());
	/** The Settings section's editor and writes. */
	private readonly settingsSection: SettingsSection;
	/** The visible section. */
	private section: PanelSection;

	constructor(private readonly panel: PanelComponentOptions) {
		super({
			theme: panel.theme,
			title: "Bytefly",
			detailTitle: "Bytefly",
			emptyList: "Nothing here.",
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
			// Every place is padded to the tallest, and an empty place stands in the fact block it
			// does not draw with two body rows, so `Tab` never resizes the dock.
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
		this.section = panel.section ?? "extensions";
		this.settingsSection = new SettingsSection({
			surface: panel.settings,
			installed: panel.installed,
			scope: () => panel.runtime.scope(),
			filter: () => this.filter,
			cursor: this.caret,
			notify: (message) => this.notify(message),
			requestRender: () => panel.requestRender(),
		});
	}

	/** Every write waiting for a reload, from the two runtimes that make them. */
	private pendingWrites(): readonly PendingWrite[] {
		return [...this.panel.runtime.pending(), ...this.panel.settings.pending()];
	}

	/** The write waiting for the row or setting on screen, when there is one. */
	private pendingFor(row: PanelRow | undefined, setting: SettingView | undefined): PendingWrite | undefined {
		const writes = this.pendingWrites();
		if (row !== undefined) return writes.find((write) => write.key === row.key);
		if (setting !== undefined) return writes.find((write) => write.section === "settings" && write.key === setting.id);
		return undefined;
	}

	/** The sources the screen's content is derived from. */
	private source(): ViewSource {
		return {
			scope: this.panel.runtime.scope(),
			items: (kind) => this.panel.runtime.items(kind),
			settings: this.panel.settings,
			installed: this.panel.installed,
			agentDir: this.panel.agentDir,
			filter: this.filter,
			commandFilter: this.panel.filter,
			pending: this.pendingWrites(),
		};
	}

	/** The merged model for a list section, filtered unless `filtered` is off. */
	private model(kind: ListSection, filtered = true): PanelModel {
		return modelFor(this.source(), kind, () => this.skills(), filtered);
	}

	/** Skill metadata, loaded on first use and kept for the screen's lifetime. */
	private skills(): ReadonlyMap<string, SkillInfo> {
		this.skillIndex ??= this.panel.skills();
		return this.skillIndex;
	}

	/** The Settings entries, the scope row first: it is screen state, not a preference. */
	private settingsEntries(): PanelEntry[] {
		return [SCOPE_ENTRY, ...this.settingsSection.entries()];
	}

	/** The entries of the visible place. */
	protected rows(): readonly PanelEntry[] {
		if (this.section === "settings") return this.settingsEntries();
		return entriesOf(this.model(this.section));
	}

	/** A group heading is drawn to be read: the cursor steps over it. */
	protected selectable(entry: PanelEntry): boolean {
		return entryKey(entry) !== undefined;
	}

	protected idOf(entry: PanelEntry): string {
		return entryKey(entry) ?? "";
	}

	/** One body line, in the place's own row grammar. */
	protected rowLine(entry: PanelEntry, width: number, selected: boolean): string {
		if (entry.kind === "group") return groupLine(this.theme, width, entry);
		if (entry.kind === "scope") return scopeRow(this.theme, width, this.panel.runtime.scope(), selected);
		if (entry.kind === "row") return resourceRow(this.theme, width, entry.row, selected, this.verdicts);
		const editing =
			this.settingsSection.editingState?.id === entry.setting.id ? this.settingsSection.editingState : undefined;
		const write = this.pendingFor(undefined, entry.setting);
		return settingRow(this.theme, width, entry.setting, selected, editing, this.labelColumn, write !== undefined);
	}

	/**
	 * Whether the fact block fits beside three body rows. On a short terminal the list is what the
	 * screen is for, so the block is the first thing to give way — the same order the frame keeps.
	 */
	private factsFit(): boolean {
		const rows = typeof this.panel.viewportRows === "function" ? this.panel.viewportRows() : this.panel.viewportRows;
		// The rule, the strip and its blank, and the footer are six rows; the block costs three more.
		return rows === undefined || rows - 9 >= 3;
	}

	/** The focused row's two facts: where it lives, and what the key writes. */
	protected detailBlock(entry: PanelEntry, width: number): readonly (string | ScreenHint)[] {
		if (!this.factsFit()) return [];
		return factRows({
			width,
			section: this.section,
			row: entry.kind === "row" ? entry.row : undefined,
			setting: entry.kind === "setting" ? entry.setting : undefined,
			scopeRow: entry.kind === "scope",
			pending: this.pendingFor(
				entry.kind === "row" ? entry.row : undefined,
				entry.kind === "setting" ? entry.setting : undefined,
			),
			paths: {
				scope: this.panel.runtime.scope(),
				cwd: this.panel.cwd,
				agentDir: this.panel.agentDir,
				settingsRoot: this.panel.settingsRoot,
			},
		});
	}

	/** The strip: one place per section, whatever its count. */
	protected strip(): { places: readonly TabPlace<string>[]; active: string } {
		return { places: panelPlaces(tabCounts(this.source())), active: this.section };
	}

	/** The rule names the place, so the strip reads as a position rather than three labels. */
	protected headerLabel(): string {
		return panelTitle(this.section);
	}

	/** A place with no row says what is missing, and the door its rows come from. */
	protected emptyLabel(): string | { label: string; hint?: string } {
		return tabEmpty(this.section, isFiltering(this.filter));
	}

	/** The rule's right edge: what the store owes a reader, never a strip cell. */
	protected attention(): ScreenHint[] {
		return attentionFor(this.source());
	}

	protected listHints(): ScreenHint[] {
		// An open editor owns the hint row: its own keys, and nothing that cannot work while typing.
		if (this.settingsSection.isEditing || this.filterEditor.isEditing) return editHints();
		return hintsFor(this.section, {
			filtering: isFiltering(this.filter),
			scope: this.panel.runtime.scope(),
			commandFilter: this.panel.filter,
		});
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
		if (this.section === "settings" && this.settingsSection.isEditing) {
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

	/** Step to the next place, wrapping: the tabs read as a ring, so the last one continues. */
	protected onTab(delta: number): boolean {
		this.filePlace();
		this.section = stepPlace(PANEL_PLACES, this.section, delta);
		this.settingsSection.reset();
		this.prime();
		this.restorePlace();
		this.resort();
		return true;
	}

	/** One key, read against the table: `Space`, `u`, `/` and the close key are the screen's. */
	protected handleVerb(data: string): void {
		const key = keyFor(data);
		if (key !== undefined) this.act(key);
	}

	/** Toggle the focused resource, writing the entry its source needs. */
	private toggle(row: PanelRow): void {
		const item = row.item;
		if (!item) {
			// A `Not resolved` row has no settings pattern to write, so say why the key did nothing
			// instead of swallowing it.
			this.notify(`${row.label} is not resolved; manage it with pi config.`, "warn");
			return;
		}
		const kind = this.section === "skills" ? "skills" : "extensions";
		this.chain = this.chain
			.then(() => this.panel.runtime.toggle(kind, item))
			.catch(() => undefined)
			.then(() => this.panel.requestRender());
	}

	/** Drop the focused resource's project override, restoring the inherited row. */
	private clearOverride(row: PanelRow): void {
		const item = row.item;
		if (!item) {
			this.notify(`${row.label} is not resolved; there is no override to clear.`, "warn");
			return;
		}
		const kind = this.section === "skills" ? "skills" : "extensions";
		this.chain = this.chain
			.then(() => this.panel.runtime.clearOverride(kind, item))
			.catch(() => undefined)
			.then(() => this.panel.requestRender());
	}

	/** Flip the scope a change is written to, keeping the focus on the nearest row the new one holds. */
	private switchScope(): void {
		const next = this.panel.runtime.scope() === "global" ? "project" : "global";
		if (next === "project" && !this.panel.runtime.projectAvailable()) {
			this.notify(
				this.section === "settings"
					? UNTRUSTED_SETTINGS_NOTE
					: `Project is not trusted; manage ${this.section} in Global scope only.`,
				"warn",
			);
			return;
		}
		this.panel.runtime.setScope(next);
		this.resort();
	}

	/** Ask for the work the newly visible place needs: the Skills view reads its metadata once. */
	prime(): void {
		if (this.section === "skills") this.skills();
	}

	/** Run the action a key table row names. */
	private act(key: PanelKeyId): void {
		switch (key) {
			case "close":
				this.options.onClose();
				return;
			case "nextSection":
				this.onTab(1);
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

	/** `Space`: the focused entry's own verb — a toggle, a value, or the scope. */
	private activate(): void {
		const entry = this.focusedRow;
		if (entry === undefined) return;
		if (entry.kind === "scope") {
			this.switchScope();
			return;
		}
		if (entry.kind === "setting") {
			this.settingsSection.changeSetting(entry.setting);
			return;
		}
		if (entry.kind === "row") this.toggle(entry.row);
	}

	/**
	 * `u`: a setting goes back to its default, a resource row loses the Project override so the
	 * inherited one applies again. Only Project can hold an override and only Settings has a default,
	 * so the key does nothing elsewhere — which is why the hint row offers it in exactly those two
	 * states.
	 */
	private resetFocused(): void {
		const entry = this.focusedRow;
		if (entry?.kind === "setting") {
			this.settingsSection.resetSetting(entry.setting);
			return;
		}
		if (entry?.kind !== "row") return;
		if (this.panel.runtime.scope() === "project") this.clearOverride(entry.row);
	}

	/** Measures the two columns the place's rows need before the frame draws any of them. */
	render(width: number): string[] {
		if (this.section === "settings") this.labelColumn = settingLabelColumn(this.settingsSection.views(), width);
		this.verdicts = verdictColumn(this.rows().flatMap((entry) => (entry.kind === "row" ? [entry.row] : [])));
		return super.render(width);
	}
}
