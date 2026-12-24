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
import { withPending, writeFileLabel, type PendingWrite } from "../resources/pending.ts";
import {
	configSection,
	configValueAt,
	SHARED_CONFIG_FILE,
	unsetConfigValueAt,
	writeConfigValuesAt,
} from "@gavin-hu/pi-bytefly/lib/host/config.ts";
import type { SettingsStore, WriteScope } from "../resources/types.ts";
import {
	type ConfigSectionName,
	nextValue,
	type SettingDescriptor,
	type SettingsSnapshot,
	type SettingView,
	SETTING_ROWS,
	settingViews,
	storedValue,
	textError,
	UNTRUSTED_SETTINGS_NOTE,
} from "./catalogue.ts";

/** Host seams for the Settings runtime. */
export interface SettingsRuntimeDeps {
	/** The personal store, and the project store when the project is trusted. */
	stores: { global: SettingsStore; project: SettingsStore };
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
	/** Report a refused or failed write to the screen. */
	onError?: (message: string) => void;
	/** Theme names for the Theme row, already narrowed to this package's palettes; empty outside the TUI. */
	themes?: readonly string[];
}

/** What the panel needs from the runtime. */
export interface SettingsSurface {
	views(scope: WriteScope): SettingView[];
	/** Cycle an enum or toggle a boolean. */
	change(scope: WriteScope, id: string): Promise<void>;
	/** Store a value the user typed; `false` when the row refused it. */
	setValue(scope: WriteScope, id: string, raw: string): Promise<boolean>;
	/** Delete the focused row's leaf so its default applies; `false` when nothing changed. */
	reset(scope: WriteScope, id: string): Promise<boolean>;
	/** The raw `bytefly.json` section for `scope`, for the JSON pane. */
	sectionDocument(scope: WriteScope, section: ConfigSectionName): unknown;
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
		? join(deps.agentDir, "settings.json")
		: join(projectRoot(deps), CONFIG_DIR_NAME, "settings.json");
}

/** Read the current personal settings and both config documents. */
function readSnapshot(deps: SettingsRuntimeDeps): SettingsSnapshot {
	return {
		app: deps.stores.global.globalSettings(),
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
	/** The writes waiting for a reload, oldest first: the set of unapplied changes, not a log. */
	let pending: PendingWrite[] = [];
	const listeners = new Set<() => void>();

	const emit = (): void => {
		for (const listener of listeners) listener();
	};

	/**
	 * Write one row's value, including the extra leaves the row declares. Throws
	 * with the reason a write failed; the caller formats it and leaves the
	 * displayed value alone.
	 */
	const write = async (scope: WriteScope, row: SettingDescriptor, raw: string): Promise<void> => {
		if (row.source === "app") {
			// The store is re-read first: Pi takes a write in memory and then drops it on
			// the way to a file it cannot parse, and it records a failed write instead of
			// rejecting, so both are checked rather than awaited. Re-reading afterwards
			// undoes a setter that ran before the queued write failed.
			const unreadable = (await deps.stores.global.reload())[0];
			if (unreadable) throw unreadable.error;
			applyAppSetting(deps.stores.global, row, raw);
			await deps.stores.global.flush();
			const first = deps.stores.global.drainErrors()[0];
			if (first) {
				await deps.stores.global.reload();
				throw first.error;
			}
			return;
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
		const row = SETTING_ROWS.find((entry) => entry.id === id);
		const view = settingViews(snapshot, scope).find((entry) => entry.id === id);
		pending = withPending(pending, {
			key: id,
			section: "settings",
			label: view?.label ?? row?.label ?? id,
			scope,
			file: writeFileLabel(scope, settingFile(scope, row, deps), projectRoot(deps)),
			from,
			to: view?.valueLabel ?? from,
		});
		emit();
	};

	return {
		views: (scope) => settingViews(snapshot, scope),
		change: async (scope, id) => {
			const row = SETTING_ROWS.find((entry) => entry.id === id);
			if (!row) return;
			// Only a boolean or an enum cycles; a text row is stored from its editor,
			// so refusing here keeps `nextValue`'s cycle contract honest.
			if (row.kind === "text") {
				deps.onError?.(`${row.label} is edited as text, not cycled.`);
				return;
			}
			const refused = settingsRefusal(row, scope, deps.trusted);
			if (refused !== undefined) {
				deps.onError?.(refused);
				return;
			}
			const current = settingViews(snapshot, scope).find((entry) => entry.id === id);
			if (!current) return;
			// Use the view's options: the Theme row's list comes from the host, not
			// from the static descriptor.
			const next = nextValue(current, current.value);
			try {
				await write(scope, row, next.value);
			} catch (error) {
				deps.onError?.(`Could not save ${row.label}: ${error instanceof Error ? error.message : String(error)}`);
				return;
			}
			await committed(scope, id, current.valueLabel);
		},
		async setValue(scope, id, raw) {
			const row = SETTING_ROWS.find((entry) => entry.id === id);
			if (!row) {
				deps.onError?.(`${id} is not a setting.`);
				return false;
			}
			const refused = settingsRefusal(row, scope, deps.trusted);
			if (refused !== undefined) {
				deps.onError?.(refused);
				return false;
			}
			const invalid = textError(row, raw);
			if (invalid !== undefined) {
				deps.onError?.(invalid);
				return false;
			}
			const before = settingViews(snapshot, scope).find((entry) => entry.id === id);
			try {
				await write(scope, row, raw);
			} catch (error) {
				deps.onError?.(`Could not save ${row.label}: ${error instanceof Error ? error.message : String(error)}`);
				return false;
			}
			await committed(scope, id, before?.valueLabel ?? raw);
			return true;
		},
		async reset(scope, id) {
			const row = SETTING_ROWS.find((entry) => entry.id === id);
			if (!row) {
				deps.onError?.(`${id} is not a setting.`);
				return false;
			}
			if (row.source === "app") {
				deps.onError?.(`${row.label} is a Pi setting; Pi has no unset, so set the value instead.`);
				return false;
			}
			const refused = settingsRefusal(row, scope, deps.trusted);
			if (refused !== undefined) {
				deps.onError?.(refused);
				return false;
			}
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
			const before = settingViews(snapshot, scope).find((entry) => entry.id === id);
			try {
				unsetConfigValueAt(configPath(scope, deps.cwd, deps.agentDir, projectRoot(deps)), config.section, config.path);
			} catch (error) {
				deps.onError?.(`Could not reset ${row.label}: ${error instanceof Error ? error.message : String(error)}`);
				return false;
			}
			await committed(scope, id, before?.valueLabel ?? "");
			return true;
		},
		sectionDocument: (scope, section) =>
			configSection(scope === "global" ? snapshot.global : snapshot.project, section),
		isDirty: () => pending.length > 0,
		pending: () => pending,
		markApplied: () => {
			pending = [];
			emit();
		},
		onChange: (listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
}
