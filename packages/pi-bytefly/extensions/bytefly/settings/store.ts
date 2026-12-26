/**
 * The settings documents the screen reads and writes: Pi's own settings store,
 * the write scope, and the two store factories.
 *
 * Pi's `SettingsManager` is wrapped in a narrow `SettingsStore` surface so tests
 * can supply in-memory doubles instead of touching real settings files. The
 * constants and types here are the two documents' vocabulary — `Settings` is the
 * merged shape Pi writes, `WriteScope` names the layer a change lands in, and
 * `SettingsFailure` is the one failure shape a write reports.
 */

import { SettingsManager } from "@earendil-works/pi-coding-agent";
import type { PackageSource, QuietStartup } from "@earendil-works/pi-coding-agent";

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
	projectSettings(): Settings;
	setExtensionPaths(paths: string[]): void;
	setSkillPaths(paths: string[]): void;
	setPackages(packages: PackageSource[]): void;
	setProjectExtensionPaths(paths: string[]): void;
	setProjectSkillPaths(paths: string[]): void;
	setProjectPackages(packages: PackageSource[]): void;
	/** App preferences are written to the personal settings file. */
	setQuietStartup(quiet: QuietStartup): void;
	/** Pi's theme setting is a personal-file preference. */
	setTheme(theme: string): void;
	isProjectTrusted(): boolean;
	flush(): Promise<void>;
	/**
	 * Re-read both documents from their files, and say why they cannot be read.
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
 * whether a file can be read now: it parses both files, records what it could not,
 * and leaves the document a failed read was about exactly as it was.
 */
export function createSettingsStore(manager: SettingsManager): SettingsStore {
	return {
		globalSettings: () => manager.getGlobalSettings(),
		projectSettings: () => manager.getProjectSettings(),
		setExtensionPaths: (paths) => manager.setExtensionPaths(paths),
		setSkillPaths: (paths) => manager.setSkillPaths(paths),
		setPackages: (packages) => manager.setPackages(packages),
		setProjectExtensionPaths: (paths) => manager.setProjectExtensionPaths(paths),
		setProjectSkillPaths: (paths) => manager.setProjectSkillPaths(paths),
		setProjectPackages: (packages) => manager.setProjectPackages(packages),
		setQuietStartup: (quiet) => manager.setQuietStartup(quiet),
		setTheme: (theme) => manager.setTheme(theme),
		isProjectTrusted: () => manager.isProjectTrusted(),
		flush: () => manager.flush(),
		reload: async () => {
			await manager.reload();
			return manager.drainErrors();
		},
		drainErrors: () => manager.drainErrors(),
	};
}

/**
 * The two settings stores the Settings section writes through, without resolving
 * packages: the personal file, plus the project file when the project is
 * trusted (otherwise both point at the personal one).
 */
export function createSettingsStores(
	cwd: string,
	agentDir: string,
	trusted: boolean,
): { global: SettingsStore; project: SettingsStore } {
	const global = createSettingsStore(SettingsManager.create(cwd, agentDir, { projectTrusted: false }));
	const project = trusted
		? createSettingsStore(SettingsManager.create(cwd, agentDir, { projectTrusted: true }))
		: global;
	return { global, project };
}
