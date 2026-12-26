/**
 * The settings documents the screen reads and writes: Pi's own app-settings store,
 * the write scope, and the store factory.
 *
 * Pi's `SettingsManager` is wrapped in a narrow `SettingsStore` surface so tests
 * can supply in-memory doubles instead of touching real settings files. Only the
 * app-settings half is wrapped: the curated rows write `bytefly.json` through the
 * per-key writers, so the resource setters the old picker used are gone.
 */

import { SettingsManager } from "@earendil-works/pi-coding-agent";
import type { QuietStartup } from "@earendil-works/pi-coding-agent";

/** Pi's personal settings file, the document an app preference lands in. */
export const PI_SETTINGS_FILE = "settings.json";

/** The merged settings shape Pi writes; not re-exported as a named type. */
export type Settings = ReturnType<SettingsManager["getSettings"]>;

/** Which settings file a write lands in. */
export type WriteScope = "global" | "project";

/** One settings-file failure, with the file it was about when the store knows it. */
export interface SettingsFailure {
	error: Error;
	path?: string;
}

/** The settings-file surface the panel reads and writes. */
export interface SettingsStore {
	globalSettings(): Settings;
	/** App preferences are written to the personal settings file. */
	setQuietStartup(quiet: QuietStartup): void;
	/** Pi's theme setting is a personal-file preference. */
	setTheme(theme: string): void;
	flush(): Promise<void>;
	/**
	 * Re-read the settings documents from their files, and say why they cannot be read.
	 *
	 * A write asks this first, so a file that stopped being readable is refused before
	 * a setter touches the document — and asks it again afterwards, because Pi's setters
	 * change the document before the queued write can fail.
	 */
	reload(): Promise<SettingsFailure[]>;
	/** A write Pi recorded instead of throwing; drained, so each report is read once. */
	drainErrors(): SettingsFailure[];
}

/**
 * Adapt Pi's `SettingsManager` to the narrow `SettingsStore` surface.
 *
 * The seam re-reads through Pi's own `reload()`, which is the only public way to ask
 * whether a file can be read now: it parses the files, records what it could not,
 * and leaves the document a failed read was about exactly as it was.
 */
export function createSettingsStore(manager: SettingsManager): SettingsStore {
	return {
		globalSettings: () => manager.getGlobalSettings(),
		setQuietStartup: (quiet) => manager.setQuietStartup(quiet),
		setTheme: (theme) => manager.setTheme(theme),
		flush: () => manager.flush(),
		reload: async () => {
			await manager.reload();
			return manager.drainErrors();
		},
		drainErrors: () => manager.drainErrors(),
	};
}

/** The personal app-settings store: the only store the settings center writes through. */
export function createAppStore(cwd: string, agentDir: string): SettingsStore {
	return createSettingsStore(SettingsManager.create(cwd, agentDir, { projectTrusted: false }));
}
