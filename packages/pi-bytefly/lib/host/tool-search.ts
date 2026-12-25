/**
 * The deferred-tool door: keep a deferred tool list reachable.
 *
 * Pi registers `tool_search` inactive. A tool with `exposure: "deferred"` is registered and
 * callable, but is not declared to the model until `tool_search` loads it, so a session that
 * registers one has to activate `tool_search` itself. A host that does not register `tool_search`
 * (an SDK session without the built-in extension, or a child launched with a narrow `--tools`
 * allowlist) cannot load one, so the deferred tools are activated directly instead.
 *
 * Only the live active set is read or written, and nothing is written when the names are already
 * active. Callers invoke this from `session_start`, where the host's own activation rules keep the
 * write beside plan-mode narrowing and team membership sync.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { TOOL_SEARCH_TOOL } from "./tool-names.ts";

/** The host calls the helper reads and writes, so a case can hand in a plain record. */
export type ToolDiscoveryHost = Pick<ExtensionAPI, "getAllTools" | "getActiveTools" | "setActiveTools">;

/** The names a session needs active so every registered deferred tool stays reachable. */
function discoveryNames(host: ToolDiscoveryHost): string[] {
	const tools = host.getAllTools();
	const deferred = tools.filter((tool) => tool.exposure === "deferred").map((tool) => tool.name);
	if (deferred.length === 0) return [];
	return tools.some((tool) => tool.name === TOOL_SEARCH_TOOL) ? [TOOL_SEARCH_TOOL] : deferred;
}

/**
 * Activate `tool_search`, or the deferred tools themselves when the host has no `tool_search`.
 *
 * A host with no deferred tools is untouched, and a host whose needed names are already active
 * gets no write at all.
 */
export function ensureDeferredToolSearch(host: ToolDiscoveryHost): void {
	const wanted = discoveryNames(host);
	if (wanted.length === 0) return;
	const active = host.getActiveTools();
	const missing = wanted.filter((name) => !active.includes(name));
	if (missing.length === 0) return;
	host.setActiveTools([...active, ...missing]);
}
