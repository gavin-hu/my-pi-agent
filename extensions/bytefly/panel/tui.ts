/**
 * The control center: three sections around one frame.
 *
 * Extensions lists every resolved extension with its enable checkbox, Skills the
 * same with what its `SKILL.md` declares, and Settings the curated preferences with
 * their values — plus one row above them that states, and flips, the scope a change
 * is written to. All three are drawn by one frame — header, tabs, a shared body
 * height, the focused row's two facts — so the screen does not change shape when the
 * section does, at any width.
 *
 * The component owns the section, the cursors, the focused row key per section, the
 * filter, the notice and the pending toggle chain. It is derived: every render
 * rebuilds from the picker runtime, the skill index, or the settings surface, and
 * keeps the focused row's key across rebuilds. There is no pointer path and no help
 * body: six keys, and the hint row names them.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import { headerLine, type ViewportRowsSource } from "../../../lib/surface/tui/frame.ts";
import { stepPlace, tabRow } from "../../../lib/surface/tui/strip.ts";
import { BODY_INDENT } from "../../../lib/surface/tui/fit.ts";
import { ListCursor } from "../../../lib/surface/tui/cursor.ts";
import type { PickerRuntime } from "../picker/runtime.ts";
import type { ResourceKind } from "../picker/types.ts";
import type { PendingWrite } from "../picker/pending.ts";
import { NO_FILTER, isFiltering, type PanelFilter } from "./filter.ts";
import type { SettingsSurface } from "./settings-runtime.ts";
import { UNTRUSTED_SETTINGS_NOTE, type SettingView } from "./settings.ts";
import { PANEL_PLACES, panelPlaces, panelTitle, tabCounts, tabEmpty } from "./tabs.ts";
import type { PanelModel, PanelRow, PanelSection, SkillInfo } from "./types.ts";
import { FilterEditor } from "./tui/editing.ts";
import { SCOPE_ENTRY, entriesOf, entryKey, type PanelEntry } from "./tui/entries.ts";
import { factRows } from "./tui/facts.ts";
import { groupLine, panelFrame } from "./tui/frame.ts";
import { hintRow, keyFor, type PanelKeyId } from "./tui/keys.ts";
import { resourceRow, verdictColumn } from "./tui/list-view.ts";
import { clampSelection, navigateEntries, retainFocus } from "./tui/nav.ts";
import { attentionFor, modelFor, tallestBody, type ViewSource } from "./tui/section-view.ts";
import { SettingsSection } from "./tui/settings-section.ts";
import { scopeRow, settingLabelColumn, settingRow } from "./tui/settings-view.ts";

/** A section that draws a resource list rather than the settings table. */
type ListSection = ResourceKind;

/** Host seams for the control center, injected by the command runner. */
export interface PanelComponentOptions {
	/** The session's picker runtime: items, scope, toggles, dirty flag. */
	runtime: PickerRuntime;
	/** The Settings section's rows, values, and writes. */
	settings: SettingsSurface;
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

/** The control center's screen. */
export class PanelComponent implements Component {
	private readonly cursors: Record<PanelSection, ListCursor>;
	/** Serialises toggles so a rapid double press applies twice, not once. */
	private chain: Promise<void> = Promise.resolve();
	/** Focused row key per section, so it survives a rebuild that reorders rows. */
	private readonly focusedKeys: Record<PanelSection, string | undefined> = {
		extensions: undefined,
		skills: undefined,
		settings: undefined,
	};
	/** Skill metadata, read once when the Skills section first needs it. */
	private skillIndex: ReadonlyMap<string, SkillInfo> | undefined;
	/** Transient feedback (a refusal or a failed write), shown in the hint row. */
	private notice: string | undefined;
	/** What the reader narrowed the rows to. */
	private filter: PanelFilter = NO_FILTER;
	/** The `/` editor: what is typed, and the query it opened on. */
	private readonly filterEditor: FilterEditor;
	/** The label column the last Settings render used, in columns. */
	private labelColumn = 0;
	/** The Settings section's editor and writes. */
	private readonly settingsSection: SettingsSection;
	/** The visible section. */
	private section: PanelSection;

	constructor(private readonly options: PanelComponentOptions) {
		this.filterEditor = new FilterEditor({
			query: () => this.filter,
			apply: (filter) => {
				this.filter = filter;
			},
			requestRender: () => this.options.requestRender(),
		});
		const requestRender = (): void => this.options.requestRender();
		this.cursors = {
			extensions: new ListCursor(requestRender),
			skills: new ListCursor(requestRender),
			settings: new ListCursor(requestRender),
		};
		this.section = options.section ?? "extensions";
		this.settingsSection = new SettingsSection({
			surface: options.settings,
			scope: () => this.options.runtime.scope(),
			filter: () => this.filter,
			cursor: this.cursors.settings,
			notify: (message) => this.notify(message),
			requestRender,
		});
	}

	/** The active section's cursor. */
	private get cursor(): ListCursor {
		return this.cursors[this.section];
	}

	/** The active theme, read live on every render. */
	private get theme(): Theme {
		return this.options.theme;
	}

	/** Every write waiting for a reload, from the two runtimes that make them. */
	private pendingWrites(): readonly PendingWrite[] {
		return [...this.options.runtime.pending(), ...this.options.settings.pending()];
	}

	/** The write waiting for the row or setting on screen, when there is one. */
	private pendingFor(row: PanelRow | undefined, setting: SettingView | undefined): PendingWrite | undefined {
		const writes = this.pendingWrites();
		if (row !== undefined) return writes.find((write) => write.key === row.key);
		if (setting !== undefined) return writes.find((write) => write.section === "settings" && write.key === setting.id);
		return undefined;
	}

	invalidate(): void {
		// Everything is rebuilt from live state on each render.
	}

	/** The sources the screen's content is derived from. */
	private source(): ViewSource {
		return {
			scope: this.options.runtime.scope(),
			items: (kind) => this.options.runtime.items(kind),
			settings: this.options.settings,
			agentDir: this.options.agentDir,
			filter: this.filter,
			commandFilter: this.options.filter,
			pending: this.pendingWrites(),
		};
	}

	/** The merged model for a list section, filtered unless `filtered` is off. */
	private model(kind: ListSection, filtered = true): PanelModel {
		return modelFor(this.source(), kind, () => this.skills(), filtered);
	}

	/** Skill metadata, loaded on first use and kept for the screen's lifetime. */
	private skills(): ReadonlyMap<string, SkillInfo> {
		this.skillIndex ??= this.options.skills();
		return this.skillIndex;
	}

	/** The Settings entries, the scope row first: it is screen state, not a preference. */
	private settingsEntries(): PanelEntry[] {
		return [SCOPE_ENTRY, ...this.settingsSection.entries()];
	}

	/** The entries of the visible section. */
	private activeEntries(): PanelEntry[] {
		if (this.section === "settings") return this.settingsEntries();
		return entriesOf(this.model(this.section));
	}

	/** Flip the scope a change is written to, keeping the focused row where it can. */
	private switchScope(): void {
		const next = this.options.runtime.scope() === "global" ? "project" : "global";
		if (next === "project" && !this.options.runtime.projectAvailable()) {
			this.notify(
				this.section === "settings"
					? UNTRUSTED_SETTINGS_NOTE
					: `Project is not trusted; manage ${this.section} in Global scope only.`,
			);
			return;
		}
		const focused = entryKey(this.activeEntries()[this.cursor.selected]);
		this.options.runtime.setScope(next);
		// Keep the row under the cursor across the layer switch; the two scopes do
		// not share entry indices because Project drops the app rows, so the render's
		// focus retention and clamp land on the nearest row when it cannot.
		if (focused !== undefined) {
			const index = this.activeEntries().findIndex((entry) => entryKey(entry) === focused);
			if (index >= 0) this.cursor.selected = index;
		}
		this.options.requestRender();
	}

	/** Toggle the focused resource, writing the entry its source needs. */
	private toggle(row: PanelRow): void {
		const item = row.item;
		if (!item) {
			// A `Not resolved` row has no settings pattern to write, so say why the
			// key did nothing instead of swallowing it.
			this.notify(`${row.label} is not resolved; manage it with pi config.`);
			return;
		}
		const kind = this.section === "skills" ? "skills" : "extensions";
		this.chain = this.chain
			.then(() => this.options.runtime.toggle(kind, item))
			.catch(() => undefined)
			.then(() => this.options.requestRender());
	}

	/** Drop the focused resource's project override, restoring the inherited row. */
	private clearOverride(row: PanelRow): void {
		const item = row.item;
		if (!item) {
			this.notify(`${row.label} is not resolved; there is no override to clear.`);
			return;
		}
		const kind = this.section === "skills" ? "skills" : "extensions";
		this.chain = this.chain
			.then(() => this.options.runtime.clearOverride(kind, item))
			.catch(() => undefined)
			.then(() => this.options.requestRender());
	}

	/** Ask for the work the newly visible section needs: the Skills view reads its metadata once. */
	prime(): void {
		if (this.section === "skills") this.skills();
	}

	/**
	 * Show a message in the screen's hint row until the next key. The panel is the
	 * only place a refusal or a failed write can be seen, so these messages stay
	 * in the frame instead of landing behind it in the transcript.
	 */
	notify(message: string): void {
		this.notice = message;
		this.options.requestRender();
	}

	/** Step to the next section, wrapping: the tabs read as a ring, so the last one continues. */
	private nextSection(): void {
		const next = stepPlace(PANEL_PLACES, this.section, 1);
		if (next === this.section) return;
		this.section = next;
		this.settingsSection.reset();
		this.prime();
		this.options.requestRender();
	}

	/** Read one navigation key against the visible section. */
	private navigate(data: string): void {
		navigateEntries(this.activeEntries(), this.cursor, data);
	}

	/** Keep the focus on the same row key when the list shape changes. */
	private retainFocus(entries: PanelEntry[]): void {
		const before = entryKey(entries[this.cursor.selected]);
		retainFocus(entries, this.cursor, this.focusedKeys[this.section]);
		const after = entryKey(entries[this.cursor.selected]);
		if (after !== undefined) this.focusedKeys[this.section] = after;
		else if (before !== undefined) this.focusedKeys[this.section] = before;
	}

	/** Move onto the nearest selectable row when the focus is not already on one. */
	private clampSelection(entries: PanelEntry[]): void {
		clampSelection(entries, this.cursor);
	}

	/**
	 * The focused entry, with the cursor clamped onto a row first: a key can arrive
	 * before the first render, when the cursor still sits on a group heading.
	 */
	private focusedEntry(): PanelEntry | undefined {
		const entries = this.activeEntries();
		this.clampSelection(entries);
		return entries[this.cursor.selected];
	}

	/** Retain the focus across a rebuild and return the entry it landed on. */
	private retain(entries: PanelEntry[]): PanelEntry | undefined {
		this.retainFocus(entries);
		this.clampSelection(entries);
		return entries[this.cursor.selected];
	}

	/** One key, read against the table, with navigation as the fallback. */
	handleInput(data: string): void {
		// The editor takes every key, `Esc` included: it cancels the edit rather than
		// closing the screen. The filter editor does the same with the query.
		if (this.section === "settings" && this.settingsSection.isEditing) {
			this.settingsSection.handleEditingInput(data);
			return;
		}
		if (this.filterEditor.isEditing) {
			this.filterEditor.handle(data);
			return;
		}
		// Any key dismisses the last notice and still does its own work.
		if (this.notice !== undefined) {
			this.notice = undefined;
			this.options.requestRender();
		}
		const key = keyFor(data);
		if (key !== undefined) {
			this.act(key);
			return;
		}
		// An input can arrive before the first render; put the focus on a row.
		this.clampSelection(this.activeEntries());
		this.navigate(data);
	}

	/** Run the action a key table row names. */
	private act(key: PanelKeyId): void {
		switch (key) {
			case "close":
				// A filter is the innermost thing `Esc` backs out of: the first press
				// widens the list, the second closes the screen.
				if (isFiltering(this.filter)) {
					this.filter = NO_FILTER;
					this.options.requestRender();
					return;
				}
				this.options.onClose();
				return;
			case "nextSection":
				this.nextSection();
				return;
			case "filter":
				this.filterEditor.open();
				return;
			case "act":
				this.activate();
				return;
			case "reset":
				this.resetFocused();
				return;
		}
	}

	/** `Space`: the focused entry's own verb — a toggle, a value, or the scope. */
	private activate(): void {
		const entry = this.focusedEntry();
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
	 * `u`: a setting goes back to its default, a resource row loses the Project
	 * override so the inherited one applies again. Only Project can hold an override
	 * and only Settings has a default, so the key does nothing elsewhere — which is
	 * why the hint row offers it in exactly those two states.
	 */
	private resetFocused(): void {
		const entry = this.focusedEntry();
		if (entry?.kind === "setting") {
			this.settingsSection.resetSetting(entry.setting);
			return;
		}
		if (entry?.kind !== "row") return;
		if (this.options.runtime.scope() === "project") this.clearOverride(entry.row);
	}

	render(width: number): string[] {
		const w = Math.max(1, width);
		const section = this.section;
		const source = this.source();
		const model = section === "settings" ? undefined : this.model(section);
		const entries = model === undefined ? this.settingsEntries() : entriesOf(model);
		const focused = this.retain(entries);
		const row = focused?.kind === "row" ? focused.row : undefined;
		const setting = focused?.kind === "setting" ? focused.setting : undefined;
		const scope = this.options.runtime.scope();
		// The value column is measured from the labels on screen, so it is read before
		// the frame draws any of them.
		if (section === "settings") this.labelColumn = settingLabelColumn(this.settingsSection.views(), w);
		const { lines } = panelFrame({
			theme: this.theme,
			viewportRows: this.options.viewportRows,
			cursor: this.cursor,
			width: w,
			header: headerLine(this.theme, w, panelTitle(section), attentionFor(source)),
			tabs: tabRow(this.theme, w, panelPlaces(tabCounts(source)), section) ?? " ".repeat(BODY_INDENT),
			entries,
			facts: factRows({
				theme: this.theme,
				width: w,
				section,
				row,
				setting,
				scopeRow: focused?.kind === "scope",
				pending: this.pendingFor(row, setting),
				paths: {
					scope,
					cwd: this.options.cwd,
					agentDir: this.options.agentDir,
					settingsRoot: this.options.settingsRoot,
				},
			}),
			hint: hintRow({
				theme: this.theme,
				width: w,
				section,
				editing: this.settingsSection.isEditing || this.filterEditor.isEditing,
				notice: this.notice,
				state: { filtering: isFiltering(this.filter), scope, commandFilter: this.options.filter },
			}),
			empty: tabEmpty(section, isFiltering(this.filter)),
			tallest: tallestBody(source),
			draw: (entry, index) => this.drawRow(entry, index, w, model),
		});
		return lines;
	}

	/** One body line, in the section's own row grammar. */
	private drawRow(entry: PanelEntry, index: number, width: number, model: PanelModel | undefined): string | undefined {
		const selected = index === this.cursor.selected;
		if (entry.kind === "group") return groupLine(this.theme, width, entry);
		if (entry.kind === "scope") return scopeRow(this.theme, width, this.options.runtime.scope(), selected);
		if (entry.kind === "row") {
			return resourceRow(this.theme, width, entry.row, selected, model === undefined ? 0 : verdictColumn(model.rows));
		}
		const editing =
			this.settingsSection.editingState?.id === entry.setting.id ? this.settingsSection.editingState : undefined;
		const write = this.pendingFor(undefined, entry.setting);
		return settingRow(this.theme, width, entry.setting, selected, editing, this.labelColumn, write !== undefined);
	}
}
