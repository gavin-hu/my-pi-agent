/**
 * The settings list's own state: the text editor and the writes. Everything it
 * draws comes from `tui.ts` and `tui/facts.ts`.
 *
 * The component owns the filter and the active write layer; this class owns what
 * only the settings rows have. The focused row is passed in rather than derived
 * here: the list on screen is the component's, and a second lookup would disagree
 * with it.
 *
 * A pair is read in both layers for the screen; a write, an editor seed and a reset
 * all act on the active write layer (`surface.scope()`).
 */

import type { ListCursor } from "@gavin-hu/pi-bytefly/lib/surface/tui/cursor.ts";
import { settingMatches, type PanelFilter } from "../filter.ts";
import type { SettingsSurface } from "../../settings/runtime.ts";
import { SETTING_ROWS } from "../../settings/catalogue.ts";
import type { WriteScope } from "../../settings/store.ts";
import { applyEditKey, type EditingState } from "./editing.ts";
import { settingEntries, settingPairs, type PanelEntry, type SettingPair } from "./entries.ts";

/** What the settings list needs from the component that hosts it. */
export interface SettingsSectionDeps {
	/** The settings rows, values, active layer, and writes. */
	surface: SettingsSurface;
	/** The filter the component owns. */
	filter(): PanelFilter;
	cursor: ListCursor;
	notify(message: string): void;
	requestRender(): void;
}

/** The settings list's state. */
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

	/** The active write scope. */
	private scope(): WriteScope {
		return this.deps.surface.scope();
	}

	/** The rows both layers show, after the filter. */
	views(): SettingPair[] {
		const filter = this.deps.filter();
		const projectAvailable = this.deps.surface.projectAvailable();
		const pairs = settingPairs(this.deps.surface.views("global"), this.deps.surface.views("project"));
		return pairs.filter((pair) => settingMatches(pair, filter, projectAvailable));
	}

	/** Those rows as display entries, grouped under their headings. */
	entries(): PanelEntry[] {
		return settingEntries(this.views());
	}

	/** The value a layer's cell shows, which is also what an editor opens on. */
	private layerValue(pair: SettingPair, scope: WriteScope): string {
		return scope === "global" ? pair.global.value : pair.project.value;
	}

	/** Change a setting: cycle it, or open the editor for a text row. */
	changeSetting(pair: SettingPair): void {
		const view = pair.global;
		if (view.kind === "text") {
			const value = this.layerValue(pair, this.scope());
			this.editing = { id: view.id, buffer: value, caret: value.length };
			this.deps.requestRender();
			return;
		}
		const scope = this.scope();
		this.write(() => this.deps.surface.change(scope, view.id));
	}

	/** Delete a setting's leaf in the active layer, so its default applies again. */
	resetSetting(pair: SettingPair): void {
		const scope = this.scope();
		this.write(() => this.deps.surface.reset(scope, pair.global.id));
	}

	/** Store the editor's buffer; a refusal keeps it open with the reason shown. */
	commitEdit(): void {
		const editing = this.editing;
		if (!editing) return;
		const scope = this.scope();
		this.write(
			() => this.deps.surface.setValue(scope, editing.id, editing.buffer),
			(saved) => {
				if (saved === true) this.editing = undefined;
			},
		);
	}

	/**
	 * Editor keys. `Esc`/`Ctrl+C` cancel the edit rather than closing the screen,
	 * and everything else the screen binds is inert until the editor closes.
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
