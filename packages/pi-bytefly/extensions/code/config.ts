/**
 * Configuration for the `code` extension.
 *
 * The `code` section of the shared `bytefly.json` decides how the index is managed:
 * `autoIndex` (`ask` by default, `on`, or `off`) gates building a missing index, and
 * `autoSync` gates refreshing an existing one before a query. Global and project
 * documents are read through `loadConfigSection`; project wins.
 */

import { loadConfigSection } from "@gavin-hu/pi-bytefly/lib/host/config.ts";

/** How a missing CodeGraph index is handled on the first query. */
export type AutoIndex = "ask" | "on" | "off";

export interface CodeConfig {
	/** Whether a missing index may be built: ask once per root/session, always, or never. */
	autoIndex: AutoIndex;
	/** Whether an existing index is synced before a query when the manager marks it stale. */
	autoSync: boolean;
}

export const DEFAULT_CONFIG: CodeConfig = {
	autoIndex: "ask",
	autoSync: true,
};

const AUTO_INDEX_VALUES: ReadonlySet<unknown> = new Set(["ask", "on", "off"]);

/** Validate and clamp a raw config object over the running base. */
export function normalizeConfig(
	raw: Record<string, unknown> | undefined,
	base: CodeConfig = DEFAULT_CONFIG,
): CodeConfig {
	if (!raw) return base;
	return {
		autoIndex: AUTO_INDEX_VALUES.has(raw.autoIndex) ? (raw.autoIndex as AutoIndex) : base.autoIndex,
		autoSync: typeof raw.autoSync === "boolean" ? raw.autoSync : base.autoSync,
	};
}

/** Effective config from the shared `code` section (defaults, global, project). */
export function loadConfig(cwd: string, options: { agentDir?: string } = {}): CodeConfig {
	return loadConfigSection(cwd, "code", DEFAULT_CONFIG, normalizeConfig, options);
}
