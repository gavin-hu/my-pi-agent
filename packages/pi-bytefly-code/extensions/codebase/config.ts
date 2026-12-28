/**
 * The one `codebase` section of the shared `bytefly.json`.
 *
 * Two doors, two blocks: `browse` holds the tree's caps and its live cadence,
 * `review` the comparison a page reads and the diff's caps. A document that still
 * names the old `file-browse` or `code-review` section is read block by block, so
 * nobody's configuration has to move — `codebase.browse` wins over `file-browse`,
 * `codebase.review` over `code-review`, each key by key. Both sections come from
 * one read of the document.
 */

import { configSection, loadConfigFile, SHARED_CONFIG_FILE } from "@gavin-hu/pi-bytefly/lib/host/config.ts";

/** One block of the `codebase` section in a raw document, or undefined when it names none. */
function blockIn(
	raw: Record<string, unknown> | undefined,
	block: "browse" | "review",
): Record<string, unknown> | undefined {
	const value = configSection(raw, "codebase")?.[block];
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

/**
 * Load one codebase block over its legacy section, reading each document once.
 *
 * A document contributes its legacy keys first and the new block over them, so the
 * new block wins key by key while every key it omits still falls through; the
 * project document then wins over the global one the same way.
 */
export function loadCodebase<T>(
	cwd: string,
	block: "browse" | "review",
	legacy: string,
	base: T,
	normalize: (raw: Record<string, unknown> | undefined, base: T) => T,
	agentDir?: string,
): T {
	return loadConfigFile(
		cwd,
		SHARED_CONFIG_FILE,
		base,
		(raw, running) =>
			normalize({ ...(configSection(raw, legacy) ?? {}), ...(blockIn(raw, block) ?? {}) }, running),
		agentDir,
	);
}
