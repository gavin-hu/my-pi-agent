/**
 * The one `codebase` section of the shared `bytefly.json`.
 *
 * Two doors, two blocks: `browse` holds the tree's caps and its live cadence,
 * `review` the comparison a page reads and the diff's caps. A document that still
 * names the old `file-browse` or `code-review` section is read block by block, so
 * nobody's configuration has to move — `codebase.browse` wins over `file-browse`,
 * `codebase.review` over `code-review`, each key by key.
 */

import { loadConfigSection } from "@gavin-hu/pi-bytefly/lib/host/config.ts";

/** One block of the `codebase` section, or undefined when the document names none. */
export function codebaseBlock(
	block: "browse" | "review",
	cwd: string,
	agentDir?: string,
): Record<string, unknown> | undefined {
	const section = loadConfigSection<Record<string, unknown>>(cwd, "codebase", {}, (raw) => raw ?? {}, {
		...(agentDir === undefined ? {} : { agentDir }),
	});
	const value = section[block];
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}
