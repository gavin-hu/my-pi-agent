/**
 * Configuration for the jobs extension: one section of the shared `bytefly.json`, layered
 * global then project, and clamped to a safe range.
 *
 * The document module is deferred here rather than imported at the entry's module scope, so the
 * extension registers cheaply and `/jobs` still answers while the config module loads.
 */

import { clampInteger, cleanString } from "@gavin-hu/pi-bytefly/lib/base/value.ts";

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
	/** Override for the registry directory; defaults under the agent dir. */
	registryDir: string | undefined;
}

/** One bound of a numeric job limit, shared by the section clamp and the daemon envelope parser. */
export interface LimitBound {
	min: number;
	max: number;
}

/** The bounds every numeric job limit is clamped to, in the order the section states them. */
export const LIMIT_BOUNDS = {
	maxRunning: { min: 1, max: 32 },
	maxJobs: { min: 1, max: 500 },
	maxLogLines: { min: 1, max: 5000 },
	maxLogBytes: { min: 0, max: 1024 * 1024 * 1024 },
	killGraceMs: { min: 0, max: 60_000 },
	daemonIdleMs: { min: 5_000, max: 600_000 },
} as const satisfies Record<string, LimitBound>;

export type NumericLimit = keyof typeof LIMIT_BOUNDS;

/** The boolean job limits the daemon reads from the envelope. */
export const LIMIT_FLAGS = ["detachedByDefault", "wakeOnFinish"] as const;

/** The policy one daemon applies to its store. */
export type DaemonLimits = Pick<JobsConfig, NumericLimit | (typeof LIMIT_FLAGS)[number]>;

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
	registryDir: undefined,
};

/** Clamp one numeric limit into its shared bounds, keeping the base when the value is absent. */
export function clampLimit(key: NumericLimit, value: unknown, fallback: number): number {
	const { min, max } = LIMIT_BOUNDS[key];
	return clampInteger(value, fallback, min, max);
}

/** A valid integer inside a limit's shared bounds, or undefined when the envelope value is unusable. */
export function validLimit(key: NumericLimit, value: unknown): number | undefined {
	const { min, max } = LIMIT_BOUNDS[key];
	if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) return undefined;
	return value;
}

/** The subset of the section the daemon runs with, as its launcher hands it over. */
export function daemonLimitsOf(config: JobsConfig): DaemonLimits {
	return {
		maxRunning: config.maxRunning,
		maxJobs: config.maxJobs,
		maxLogLines: config.maxLogLines,
		maxLogBytes: config.maxLogBytes,
		killGraceMs: config.killGraceMs,
		daemonIdleMs: config.daemonIdleMs,
		detachedByDefault: config.detachedByDefault,
		wakeOnFinish: config.wakeOnFinish,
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
		maxJobs: clampLimit("maxJobs", raw.maxJobs, base.maxJobs),
		maxLogLines: clampLimit("maxLogLines", raw.maxLogLines, base.maxLogLines),
		maxLogBytes: clampLimit("maxLogBytes", raw.maxLogBytes, base.maxLogBytes),
		killGraceMs: clampLimit("killGraceMs", raw.killGraceMs, base.killGraceMs),
		maxRunning: clampLimit("maxRunning", raw.maxRunning, base.maxRunning),
		daemonIdleMs: clampLimit("daemonIdleMs", raw.daemonIdleMs, base.daemonIdleMs),
		registryDir: registryDir || undefined,
	};
}

/** What a half needs of the shared document: the one section reader it calls. */
export interface ConfigModule {
	/** The layered read itself, as `lib/host/config.ts` exports it. */
	loadConfigSection: <T>(
		cwd: string,
		section: string,
		base: T,
		normalize: (raw: Record<string, unknown> | undefined, base: T) => T,
	) => T;
}

/** How a reader reaches the document module; a suite stands in through it. */
export type ConfigLoader = () => Promise<ConfigModule>;

/**
 * A load run at most once: the entry's deferral, and why a second caller is not a second import.
 *
 * A failed load is not remembered — the next caller tries again — because one bad read of a
 * module should not be permanent for the process. `lib/host/lazy.ts` holds this rule for a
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

/** The shared document, deferred once for the whole entry. */
export const loadConfigModule: ConfigLoader = deferredLoad(() => import("@gavin-hu/pi-bytefly/lib/host/config.ts"));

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
