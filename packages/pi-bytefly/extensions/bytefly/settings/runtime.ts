/**
 * The stateful Settings section: one snapshot of the two config documents and
 * the personal settings, the dirty flag, and the writes it offers.
 *
 * App rows are written through Pi's `SettingsStore` (personal file only), and
 * `bytefly.json` rows through the per-key writers, so an edit cannot disturb a
 * sibling key or another extension's section. A reset deletes one leaf through the
 * same path, and the JSON pane reads the section the row belongs to. A failed
 * write leaves the snapshot untouched and reports through `onError`; the screen
 * never shows a value the file did not accept.
 */

import { join } from "node:path";
import { CONFIG_DIR_NAME, type QuietStartup } from "@earendil-works/pi-coding-agent";
import { readJson } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { writeFileLabel, type PendingWrite } from "./pending.ts";
import { createPendingStore } from "./pending-store.ts";
import { landStore } from "./store-write.ts";
import { openingScope } from "./scope.ts";
import {
	configSection,
	configValueAt,
	SHARED_CONFIG_FILE,
	unsetConfigValueAt,
	writeConfigValuesAt,
} from "@gavin-hu/pi-bytefly/lib/host/config.ts";
import { PI_SETTINGS_FILE, type SettingsStore, type WriteScope } from "./store.ts";
import type { SettingsContribution } from "@gavin-hu/pi-bytefly/lib/host/settings.ts";
import {
	nextValue,
	type SettingDescriptor,
	type SettingsSnapshot,
	type SettingView,
	settingRows,
	settingViews,
	storedValue,
	textError,
	UNTRUSTED_SETTINGS_NOTE,
} from "./catalogue.ts";

/** Host seams for the Settings runtime. */
export interface SettingsRuntimeDeps {
	/** The personal app-settings store. */
	store: SettingsStore;
	cwd: string;
	agentDir: string;
	/**
	 * Where the repository keeps its project document: the checkout.
	 *
	 * A worktree session's `cwd` is the worktree, where `.pi/bytefly.json` is not tracked, so the
	 * settings it edits are the checkout's. Defaults to `cwd` — a directory outside a repository has
	 * nowhere else to go.
	 */
	settingsRoot?: string;
	trusted: boolean;
	/** The scope the last invocation left, when the screen has a record of one. */
	remembered?: WriteScope;
	/** Record a flip, so the next `/bytefly` opens on it. */
	remember?: (scope: WriteScope) => void;
	/** Report a refused or failed write to the screen. */
	onError?: (message: string) => void;
	/** Theme names for the Theme row, already narrowed to this package's palettes; empty outside the TUI. */
	themes?: readonly string[];
	/** Rows contributed by loaded facet packs. */
	contributions?: readonly SettingsContribution[];
}

/** What the panel needs from the runtime. */
export interface SettingsSurface {
	/** The active write layer: space, text edits and reset land here. */
	scope(): WriteScope;
	/** Flip the active write layer; refuses Project while the project is untrusted. */
	setScope(next: WriteScope): void;
	/** Whether the project layer can be written in this session. */
	projectAvailable(): boolean;
	views(scope: WriteScope): SettingView[];
	/** Cycle an enum or toggle a boolean. */
	change(scope: WriteScope, id: string): Promise<void>;
	/** Store a value the user typed; `false` when the row refused it. */
	setValue(scope: WriteScope, id: string, raw: string): Promise<boolean>;
	/** Delete the focused row's leaf so its default applies; `false` when nothing changed. */
	reset(scope: WriteScope, id: string): Promise<boolean>;
	/** The raw `bytefly.json` section for `scope`, for the JSON pane. */
	sectionDocument(scope: WriteScope, section: string): unknown;
	isDirty(): boolean;
	/** The writes that landed in a file and are waiting for a reload, in the order they were made. */
	pending(): readonly PendingWrite[];
	/** Forget them: the reload applied every one. */
	markApplied(): void;
}

/** A {@link SettingsSurface} that also notifies the screen after a change. */
export interface SettingsRuntime extends SettingsSurface {
	onChange(listener: () => void): () => void;
}

/** The shared document for a write scope. */
export function configPath(scope: WriteScope, cwd: string, agentDir: string, settingsRoot: string = cwd): string {
	return scope === "global"
		? join(agentDir, SHARED_CONFIG_FILE)
		: join(settingsRoot, CONFIG_DIR_NAME, SHARED_CONFIG_FILE);
}

/** Where this panel's project document lives: the repository's settings root, or the cwd. */
function projectRoot(deps: SettingsRuntimeDeps): string {
	return deps.settingsRoot ?? deps.cwd;
}

/**
 * The global document, as a notice spells it.
 *
 * A refusal that sends the reader to another scope owes them the file they will be editing and the
 * key that gets there; the row's own fact block says the same path, in the same spelling.
 */
function globalFile(deps: SettingsRuntimeDeps): string {
	return writeFileLabel("global", configPath("global", deps.cwd, deps.agentDir), projectRoot(deps));
}

/** The file a setting's write landed in: Pi's own settings for an app row, the shared document for the rest. */
function settingFile(scope: WriteScope, row: SettingDescriptor | undefined, deps: SettingsRuntimeDeps): string {
	if (row?.source !== "app") return configPath(scope, deps.cwd, deps.agentDir, projectRoot(deps));
	return scope === "global"
		? join(deps.agentDir, PI_SETTINGS_FILE)
		: join(projectRoot(deps), CONFIG_DIR_NAME, PI_SETTINGS_FILE);
}

/** Read the current personal settings and both config documents. */
function readSnapshot(deps: SettingsRuntimeDeps): SettingsSnapshot {
	return {
		app: deps.store.globalSettings(),
		global: readJson(configPath("global", deps.cwd, deps.agentDir)) ?? {},
		project: deps.trusted ? (readJson(configPath("project", deps.cwd, deps.agentDir, projectRoot(deps))) ?? {}) : {},
		themes: deps.themes ?? [],
	};
}

/** Apply one app row through the typed Pi setter. */
function applyAppSetting(store: SettingsStore, row: SettingDescriptor, raw: string): void {
	const value = storedValue(row, raw);
	switch (row.id) {
		case "byteflyUi":
			store.setQuietStartup(value as QuietStartup);
			return;
		case "theme":
			store.setTheme(value as string);
			return;
		default:
			throw new Error(`Unknown app setting ${row.id}`);
	}
}

/** Why `row` cannot be written in `scope`, or `undefined` when it can. */
function settingsRefusal(row: SettingDescriptor, scope: WriteScope, trusted: boolean): string | undefined {
	if (scope === "project" && !trusted) {
		return UNTRUSTED_SETTINGS_NOTE;
	}
	if (row.globalOnly === true && scope !== "global") return `${row.label} is a Global setting.`;
	return undefined;
}

/** Create the Settings runtime for one screen invocation. */
export function createSettingsRuntime(deps: SettingsRuntimeDeps): SettingsRuntime {
	let snapshot = readSnapshot(deps);
	let scope = openingScope(deps.remembered, deps.trusted);
	const rows = settingRows(deps.contributions ?? []);
	const writes = createPendingStore();

	/**
	 * Write one row's value, including the extra leaves the row declares. Throws
	 * with the reason a write failed; the caller formats it and leaves the
	 * displayed value alone.
	 */
	const write = async (scope: WriteScope, row: SettingDescriptor, raw: string): Promise<void> => {
		if (row.source === "app") {
			// One store write through the shared protocol: the store reports a failure
			// instead of rejecting, so only its answer says whether the write landed.
			const failure = await landStore(deps.store, () => applyAppSetting(deps.store, row, raw));
			if (failure === undefined) return;
			throw failure.kind === "thrown" ? failure.error : failure.failure.error;
		}
		const config = row.config;
		if (!config) throw new Error(`Setting ${row.id} has no config section`);
		const path = configPath(scope, deps.cwd, deps.agentDir, projectRoot(deps));
		// One document pass for the row and every companion leaf it declares, so a
		// failure cannot leave the row written and its companion not.
		writeConfigValuesAt(path, [
			{ section: config.section, path: config.path, value: storedValue(row, raw) },
			...(row.also?.(raw) ?? []),
		]);
	};

	/**
	 * Take a completed write: re-read the snapshot, record the change with the value the
	 * file now reads, and repaint.
	 */
	const committed = async (scope: WriteScope, id: string, from: string): Promise<void> => {
		snapshot = readSnapshot(deps);
		const row = rows.find((entry) => entry.id === id);
		const view = settingViews(snapshot, scope, rows).find((entry) => entry.id === id);
		writes.record({
			key: id,
			label: view?.label ?? row?.label ?? id,
			scope,
			file: writeFileLabel(scope, settingFile(scope, row, deps), projectRoot(deps)),
			from,
			to: view?.valueLabel ?? from,
		});
	};

	/**
	 * The row a write names, its current view, and the refusals every verb reports:
	 * an unknown id where the verb names it, the text row a cycle must refuse before
	 * the scope check, the app row a reset cannot unset, and the scope itself. Returns
	 * `undefined` after reporting the reason.
	 */
	const target = (
		scope: WriteScope,
		id: string,
		options: {
			missing?: string;
			cycle?: boolean;
			beforeRefusal?: (row: SettingDescriptor) => boolean;
		} = {},
	): { row: SettingDescriptor; current: SettingView } | undefined => {
		const row = rows.find((entry) => entry.id === id);
		if (!row) {
			if (options.missing !== undefined) deps.onError?.(options.missing);
			return undefined;
		}
		// Only a boolean or an enum cycles; a text row is stored from its editor,
		// so refusing here keeps `nextValue`'s cycle contract honest.
		if (options.cycle === true && row.kind === "text") {
			deps.onError?.(`${row.label} is edited as text, not cycled.`);
			return undefined;
		}
		if (options.beforeRefusal !== undefined && !options.beforeRefusal(row)) return undefined;
		const refused = settingsRefusal(row, scope, deps.trusted);
		if (refused !== undefined) {
			deps.onError?.(refused);
			return undefined;
		}
		const current = settingViews(snapshot, scope, rows).find((entry) => entry.id === id);
		if (current === undefined) return undefined;
		return { row, current };
	};

	/** Report a failed save or reset with the row's name in front. */
	const failWrite = (verb: "save" | "reset", row: SettingDescriptor, error: unknown): void => {
		deps.onError?.(`Could not ${verb} ${row.label}: ${error instanceof Error ? error.message : String(error)}`);
	};

	return {
		scope: () => scope,
		setScope: (next) => {
			if (next === "project" && !deps.trusted) {
				deps.onError?.(UNTRUSTED_SETTINGS_NOTE);
				return;
			}
			if (next === scope) return;
			scope = next;
			deps.remember?.(next);
			writes.notify();
		},
		projectAvailable: () => deps.trusted,
		views: (scope) => settingViews(snapshot, scope, rows),
		change: async (scope, id) => {
			const found = target(scope, id, { cycle: true });
			if (found === undefined) return;
			const { row, current } = found;
			// Use the view's options: the Theme row's list comes from the host, not
			// from the static descriptor.
			const next = nextValue(current, current.value);
			try {
				await write(scope, row, next.value);
			} catch (error) {
				failWrite("save", row, error);
				return;
			}
			await committed(scope, id, current.valueLabel);
		},
		async setValue(scope, id, raw) {
			const found = target(scope, id, { missing: `${id} is not a setting.` });
			if (found === undefined) return false;
			const { row, current } = found;
			const invalid = textError(row, raw);
			if (invalid !== undefined) {
				deps.onError?.(invalid);
				return false;
			}
			try {
				await write(scope, row, raw);
			} catch (error) {
				failWrite("save", row, error);
				return false;
			}
			await committed(scope, id, current.valueLabel);
			return true;
		},
		async reset(scope, id) {
			const found = target(scope, id, {
				missing: `${id} is not a setting.`,
				beforeRefusal: (row) => {
					if (row.source !== "app") return true;
					deps.onError?.(`${row.label} is a Pi setting; Pi has no unset, so set the value instead.`);
					return false;
				},
			});
			if (found === undefined) return false;
			const { row, current } = found;
			const config = row.config;
			if (!config) return false;
			const document = scope === "global" ? snapshot.global : snapshot.project;
			if (configValueAt(configSection(document, config.section), config.path) === undefined) {
				const inherited =
					scope === "project" &&
					configValueAt(configSection(snapshot.global, config.section), config.path) !== undefined;
				deps.onError?.(
					inherited
						? `${row.label} is set in Global (${globalFile(deps)}); press s to change or reset it there.`
						: `${row.label} is already at its default.`,
				);
				return false;
			}
			try {
				unsetConfigValueAt(configPath(scope, deps.cwd, deps.agentDir, projectRoot(deps)), config.section, config.path);
			} catch (error) {
				failWrite("reset", row, error);
				return false;
			}
			await committed(scope, id, current.valueLabel);
			return true;
		},
		sectionDocument: (scope, section) =>
			configSection(scope === "global" ? snapshot.global : snapshot.project, section),
		isDirty: () => writes.isDirty(),
		pending: () => writes.pending(),
		markApplied: () => writes.markApplied(),
		onChange: (listener) => writes.onChange(listener),
	};
}
