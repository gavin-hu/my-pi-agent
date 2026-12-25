/**
 * web-access — model-facing web access for Pi.
 *
 * One extension registering two tools:
 *
 *   - `web_search`: general web search through DuckDuckGo's keyless API.
 *   - `web_fetch`: fetch a URL and return readable text, pageable and
 *     searchable, with a page cache per registration. PDF extraction uses an
 *     optional package when installed.
 *
 * Both are registered `deferred` behind `tool_search`, and read the `search` / `fetch`
 * sections of `bytefly.json` (the `web-access` section; global + project). The fetch cache is cleared
 * on `session_start` and `session_shutdown` by `registerFetchTool`.
 *
 * Load with:  pi --extension ./extensions/web-access
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { ensureDeferredToolSearch } from "@gavin-hu/pi-bytefly/lib/host/tool-search.ts";
import { registerFetchTool } from "./fetch/tool.ts";
import { registerSearchTool } from "./search/tool.ts";

export default function webAccess(pi: ExtensionAPI): void {
	if (!isExtensionEnabled("web-access")) return;
	registerSearchTool(pi);
	registerFetchTool(pi);
	pi.on("session_start", () => ensureDeferredToolSearch(pi));
}
