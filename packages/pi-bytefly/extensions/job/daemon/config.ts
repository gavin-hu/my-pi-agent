/**
 * The daemon's limits, seams and public options — the contract a launcher hands in and a suite
 * doubles, apart from the composition root that uses them.
 *
 * Value-only: no timer or child is created here. `defaultDaemonSeams` names the real ones; a suite
 * hands its own.
 */

import { defaultTimer, type ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { LIMITS_ENV } from "../protocol.ts";
import {
	type KillTreeFn,
	type LivenessFn,
	type SpawnFn,
	type StartTokenFn,
	defaultKillTree,
	defaultSpawn,
	isPidAlive,
	startTokenOf,
} from "@gavin-hu/pi-bytefly/lib/host/spawn.ts";

/** The numbers a daemon runs with when its launcher says nothing. */
export const DAEMON_LIMITS: DaemonLimits = {
	maxRunning: 8,
	maxJobs: 20,
	maxLogLines: 100,
	maxLogBytes: 8 * 1024 * 1024,
	killGraceMs: 5000,
	daemonIdleMs: 60_000,
	detachedByDefault: false,
	wakeOnFinish: false,
};

/** The policy one daemon applies to its store. */
export interface DaemonLimits {
	/** Live jobs at which a `start` is refused. */
	maxRunning: number;
	/** Settled jobs the store keeps before the oldest go. */
	maxJobs: number;
	/** Lines a `logs` reply carries when the request names no count. */
	maxLogLines: number;
	/** Bytes one log segment may reach before a trim; 0 keeps it unbounded. */
	maxLogBytes: number;
	/** Grace before a SIGTERM escalates to SIGKILL. */
	killGraceMs: number;
	/** Quiet time with no job and no connection, after which the daemon leaves. */
	daemonIdleMs: number;
	/** Whether a `start` that does not say outlives the session that asked for it. */
	detachedByDefault: boolean;
	/** Wake the agent with one triggered turn when a job finishes, unless the call says otherwise. */
	wakeOnFinish: boolean;
}

/** The fields a launcher may hand over through `LIMITS_ENV`, in the order the section states them. */
const LIMIT_KEYS = ["maxRunning", "maxJobs", "maxLogLines", "maxLogBytes", "killGraceMs", "daemonIdleMs"] as const;

/** The fields a launcher may hand over as booleans. */
const LIMIT_FLAGS = ["detachedByDefault", "wakeOnFinish"] as const;

/** The limits from a launcher's JSON: a field that is missing or unusable keeps `DAEMON_LIMITS`. */
export function limitsFromEnv(env: NodeJS.ProcessEnv): DaemonLimits {
	const limits: DaemonLimits = { ...DAEMON_LIMITS };
	const raw = env[LIMITS_ENV];
	if (raw === undefined || raw === "") return limits;
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return limits;
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return limits;
	const record = parsed as Record<string, unknown>;
	for (const key of LIMIT_KEYS) {
		const value = record[key];
		if (typeof value === "number" && Number.isInteger(value) && value >= 0) limits[key] = value;
	}
	for (const key of LIMIT_FLAGS) {
		const value = record[key];
		if (typeof value === "boolean") limits[key] = value;
	}
	return limits;
}

/** The seams a suite doubles: the spawn, the tree kill, the clock, the timer, and the daemon's own pid. */
export interface DaemonSeams {
	spawn: SpawnFn;
	killTree: KillTreeFn;
	now(): number;
	arm: ArmTimer;
	startToken: StartTokenFn;
	/** The environment a child is handed. */
	env: NodeJS.ProcessEnv;
	/** The daemon's working directory, used when a `start` names none. */
	cwd(): string;
	/** Whether a pid still runs, for a legacy record the import finds without one. */
	alive: LivenessFn;
}

/** The real seams, so a launcher needs no adapter. */
export function defaultDaemonSeams(): DaemonSeams {
	return {
		spawn: defaultSpawn,
		killTree: defaultKillTree,
		now: () => Date.now(),
		arm: defaultTimer,
		startToken: startTokenOf,
		env: process.env,
		cwd: () => process.cwd(),
		alive: isPidAlive,
	};
}

export interface DaemonOptions {
	/** The store directory the daemon owns. */
	dir: string;
	/** The build that answers, written to the pid file. */
	version: string;
	limits?: Partial<DaemonLimits>;
	seams?: Partial<DaemonSeams>;
	/** Override the address; defaults to this store's own. */
	socketPath?: string;
	/** Called once when the last connection and job have been gone for `daemonIdleMs`. */
	onIdle?: () => void;
}

export interface Daemon {
	readonly socketPath: string;
	readonly pidPath: string;
	/** Bind the socket and publish the pid file; throws when a daemon already answers there. */
	listen(): Promise<void>;
	/** Leave: stop accepting, end every connection, close every descriptor; idempotent. */
	close(): Promise<void>;
}
