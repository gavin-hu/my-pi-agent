/**
 * Configuration for the jobs extension: two sections of the shared `bytefly.json`, each layered
 * global then project, each clamped to a safe range.
 *
 * `job` and `watch` read two sections of one document and both start their load at the same
 * session start, so the document module is deferred **once here** rather than once per half.
 * Two `import()`s of one module in one tick are how a half-initialised namespace gets read:
 * `loadConfigSection` is hoisted and answers while the module's own `const`s are still
 * uninitialised, so `/jobs` died with "Cannot access 'SHARED_CONFIG_FILE' before
 * initialization" (card #1193). `test/deferrals.test.ts` fails a second site.
 */

import { clampInteger, cleanString } from "../../lib/kernel/core/value.ts";

export interface JobsConfig {
	/** Track jobs at all. Default: true. */
	enabled: boolean;
	/** Show the status chips while jobs run or a failure is unreported. */
	showStatus: boolean;
	/** Wake the agent with one triggered turn when any job finishes. */
	wakeOnFinish: boolean;
	/** Leave jobs running when the session ends unless a job opts out. */
	detachedByDefault: boolean;
	/** Finished jobs kept in the registry before the oldest are pruned. */
	maxJobs: number;
	/** Log lines returned to the model by the `logs` action. */
	maxLogLines: number;
	/** Bytes a log segment may reach before it rotates; 0 keeps logs unbounded. */
	maxLogBytes: number;
	/** Grace period before a SIGTERM escalates to SIGKILL. */
	killGraceMs: number;
	/** Live jobs at which the store's daemon refuses a new one. */
	maxRunning: number;
	/** Quiet time with no job and no live session before the store's daemon exits. */
	daemonIdleMs: number;
	/** Status-chip refresh interval while jobs run. */
	repaintMs: number;
	/** Override for the registry directory; defaults under the agent dir. */
	registryDir: string | undefined;
}

export const DEFAULT_CONFIG: JobsConfig = {
	enabled: true,
	showStatus: true,
	wakeOnFinish: false,
	detachedByDefault: false,
	maxJobs: 20,
	maxLogLines: 100,
	maxLogBytes: 8 * 1024 * 1024,
	killGraceMs: 5000,
	maxRunning: 8,
	daemonIdleMs: 60_000,
	repaintMs: 1000,
	registryDir: undefined,
};

/** The subset of the section the daemon runs with, as its launcher hands it over. */
export function daemonLimitsOf(config: JobsConfig): Record<string, number> {
	return {
		maxRunning: config.maxRunning,
		maxJobs: config.maxJobs,
		maxLogBytes: config.maxLogBytes,
		killGraceMs: config.killGraceMs,
		daemonIdleMs: config.daemonIdleMs,
	};
}

/** Normalize one merged config object over the running base. */
export function normalizeConfig(raw: Record<string, unknown> | undefined, base: JobsConfig): JobsConfig {
	if (!raw) return base;
	const registryDir = cleanString(raw.registryDir, "");
	return {
		enabled: typeof raw.enabled === "boolean" ? raw.enabled : base.enabled,
		showStatus: typeof raw.showStatus === "boolean" ? raw.showStatus : base.showStatus,
		wakeOnFinish: typeof raw.wakeOnFinish === "boolean" ? raw.wakeOnFinish : base.wakeOnFinish,
		detachedByDefault: typeof raw.detachedByDefault === "boolean" ? raw.detachedByDefault : base.detachedByDefault,
		maxJobs: clampInteger(raw.maxJobs, base.maxJobs, 1, 500),
		maxLogLines: clampInteger(raw.maxLogLines, base.maxLogLines, 1, 5000),
		maxLogBytes: clampInteger(raw.maxLogBytes, base.maxLogBytes, 0, 1024 * 1024 * 1024),
		killGraceMs: clampInteger(raw.killGraceMs, base.killGraceMs, 0, 60_000),
		maxRunning: clampInteger(raw.maxRunning, base.maxRunning, 1, 32),
		daemonIdleMs: clampInteger(raw.daemonIdleMs, base.daemonIdleMs, 5_000, 600_000),
		repaintMs: clampInteger(raw.repaintMs, base.repaintMs, 100, 10_000),
		registryDir: registryDir || undefined,
	};
}

/** What a half needs of the shared document: the one section reader it calls. */
export interface ConfigModule {
	/** The layered read itself, as `lib/kernel/host/config.ts` exports it. */
	loadConfigSection: <T>(
		cwd: string,
		section: string,
		base: T,
		normalize: (raw: Record<string, unknown> | undefined, base: T) => T,
	) => T;
}

/** How a half reaches the document module; a suite stands in through it. */
export type ConfigLoader = () => Promise<ConfigModule>;

/**
 * A load run at most once: the entry's deferral, and why a second caller is not a second import.
 *
 * A failed load is not remembered — the next caller tries again — because one bad read of a
 * module should not be permanent for the process. `lib/kernel/core/lazy.ts` holds this rule for a
 * *value* a command opens; the memo is here rather than there because importing that module
 * would cost the entry a static module it has no room for (card #1193).
 */
export function deferredLoad(load: () => Promise<ConfigModule>): ConfigLoader {
	let pending: Promise<ConfigModule> | undefined;
	return () => {
		pending ??= load().catch((error: unknown) => {
			pending = undefined;
			throw error;
		});
		return pending;
	};
}

/** The shared document, deferred once for the whole entry: both halves await this promise. */
export const loadConfigModule: ConfigLoader = deferredLoad(() => import("../../lib/kernel/host/config.ts"));

/** One section of the shared document, from the module `load` answers. */
export async function loadSection<T>(
	cwd: string,
	section: string,
	base: T,
	normalize: (raw: Record<string, unknown> | undefined, base: T) => T,
	load: ConfigLoader = loadConfigModule,
): Promise<T> {
	const { loadConfigSection } = await load();
	return loadConfigSection(cwd, section, base, normalize);
}

/** Load the effective `job` config for a working directory. */
export const loadConfig = (cwd: string, load?: ConfigLoader): Promise<JobsConfig> =>
	loadSection(cwd, "job", DEFAULT_CONFIG, normalizeConfig, load);
