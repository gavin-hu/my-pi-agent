/**
 * The `file-read` extension entrypoint.
 *
 * Registers `read_doc`, which extracts text from a local document or workbook
 * under the effective working root using in-process parsers in a worker thread.
 * The factory only registers; a parser library loads lazily in the worker on the
 * first read of its format, so the extension costs nothing at startup.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import { ensureDeferredToolSearch } from "@gavin-hu/pi-bytefly/lib/host/tool-search.ts";
import { registerReadTool } from "./tool.ts";

export default function fileRead(pi: ExtensionAPI): void {
	if (!isExtensionEnabled("file-read")) return;
	registerReadTool(pi);
	pi.on("session_start", () => ensureDeferredToolSearch(pi));
}
