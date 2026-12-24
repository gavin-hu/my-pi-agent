/**
 * The Settings section's own state: the text editor and the writes. Everything it
 * draws comes from `tui.ts` and `tui/facts.ts`, because all three sections draw one
 * frame.
 *
 * The component owns the section switch, the write scope, the cursor, the filter
 * and the keys the three sections share; this class owns what only Settings has.
 * The focused row is passed in rather than derived here: the list on screen is the
 * component's, and a second lookup would disagree with it by one entry — the scope
 * row sits above the catalogue.
 */

import type { ListCursor } from "@gavin-hu/pi-bytefly/lib/surface/tui/cursor.ts";
import type { WriteScope } from "../../resources/types.ts";
import { settingMatches, type PanelFilter } from "../filter.ts";
import type { SettingsSurface } from "../../settings/runtime.ts";
import { SETTING_ROWS, type SettingView } from "../../settings/catalogue.ts";
import { applyEditKey, type EditingState } from "./editing.ts";
import { NOT_INSTALLED, settingEntries, unserved, type PanelEntry } from "./entries.ts";

/** What the Settings section needs from the component that hosts it. */
export interface SettingsSectionDeps {
	/** The Settings section's rows, values, and writes. */
	surface: SettingsSurface;
	/** The extension directories the install resolved, which the headings are checked against. */
	installed: ReadonlySet<string>;
	/** The write scope the component owns. */
	scope(): WriteScope;
	/** The filter the component owns. */
	filter(): PanelFilter;
	cursor: ListCursor;
	notify(message: string): void;
	requestRender(): void;
}

/** The Settings section's state. */
export class SettingsSection {
	private chain: Promise<void> = Promise.resolve();
	private editing: EditingState | undefined;

	constructor(private readonly deps: SettingsSectionDeps) {}

	/** Whether a text row is open in the editor, so the hint row and keys defer. */
	get isEditing(): boolean {
		return this.editing !== undefined;
	}

	/** The editor's buffer and caret, for the row that is being typed into. */
	get editingState(): EditingState | undefined {
		return this.editing;
	}

	/** Run `task` after the previous write, then repaint once. */
	private write(task: () => Promise<unknown>, onSettled?: (result: unknown) => void): void {
		this.chain = this.chain
			.then(task)
			.then(onSettled)
			.catch((error: unknown) => this.deps.notify(error instanceof Error ? error.message : String(error)))
			.then(() => this.deps.requestRender());
	}

	/** The rows the active scope shows, after the filter. */
	views(): SettingView[] {
		const filter = this.deps.filter();
		const { installed } = this.deps;
		// The qualifier is the heading's own, read from the same set and word: the filter and
		// the heading cannot disagree about whether a group is served.
		return this.deps.surface
			.views(this.deps.scope())
			.filter((view) => settingMatches(view, filter, unserved(view.group, installed) ? NOT_INSTALLED : undefined));
	}

	/** Those rows as display entries, grouped under their headings. */
	entries(): PanelEntry[] {
		return settingEntries(this.views(), this.deps.installed);
	}

	/** Drop the editor when another section takes over. */
	reset(): void {
		this.editing = undefined;
	}

	/** Change a setting: cycle it, or open the editor for a text row. */
	changeSetting(view: SettingView): void {
		if (view.kind === "text") {
			this.editing = { id: view.id, buffer: view.value, caret: view.value.length };
			this.deps.requestRender();
			return;
		}
		const scope = this.deps.scope();
		this.write(() => this.deps.surface.change(scope, view.id));
	}

	/** Delete a setting's leaf, so its default applies again. */
	resetSetting(view: SettingView): void {
		const scope = this.deps.scope();
		this.write(() => this.deps.surface.reset(scope, view.id));
	}

	/** Store the editor's buffer; a refusal keeps it open with the reason shown. */
	commitEdit(): void {
		const editing = this.editing;
		if (!editing) return;
		const scope = this.deps.scope();
		this.write(
			() => this.deps.surface.setValue(scope, editing.id, editing.buffer),
			(saved) => {
				if (saved === true) this.editing = undefined;
			},
		);
	}

	/**
	 * Editor keys. `Esc`/`Ctrl+C` cancel the edit rather than closing the screen,
	 * and everything else the section binds is inert until the editor closes.
	 */
	handleEditingInput(data: string): void {
		const editing = this.editing;
		if (!editing) return;
		const max = SETTING_ROWS.find((row) => row.id === editing.id)?.text?.maxLength;
		const action = applyEditKey(data, editing, max);
		if (action.kind === "commit") {
			this.commitEdit();
			return;
		}
		if (action.kind === "cancel") {
			this.editing = undefined;
			this.deps.requestRender();
			return;
		}
		if (!action.changed) return;
		this.editing = action.state;
		this.deps.requestRender();
	}
}
