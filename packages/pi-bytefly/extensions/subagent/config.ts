/**
 * Config-file support for subagent runs.
 *
 * The `subagent` section of the shared `bytefly.json` (global then project,
 * project wins). Only the container is configurable — a run's deadline — never
 * an agent's prompt or tools.
 */

import { clampInteger } from "@gavin-hu/pi-bytefly/lib/base/value.ts";
import { loadConfigSection } from "@gavin-hu/pi-bytefly/lib/host/config.ts";

export interface SubagentConfig {
	/**
	 * Wall-clock limit for one child run in ms; `0` disables it. Five minutes by default,
	 * because a foreground child holds the turn: a run that needs longer is one the config
	 * raises rather than what every delegation starts with.
	 */
	timeoutMs: number;
}

export const DEFAULT_SUBAGENT_CONFIG: SubagentConfig = {
	timeoutMs: 300_000,
};

/** Validate a raw config object over `base`. */
export function normalizeSubagentConfig(
	raw: Record<string, unknown> | undefined,
	base: SubagentConfig,
): SubagentConfig {
	if (!raw) return base;
	return {
		timeoutMs: clampInteger(raw.timeoutMs, base.timeoutMs, 0, 3_600_000),
	};
}

/** Effective subagent config from the shared `subagent` section. */
export function loadSubagentConfig(cwd: string): SubagentConfig {
	return loadConfigSection(cwd, "subagent", DEFAULT_SUBAGENT_CONFIG, normalizeSubagentConfig);
}
