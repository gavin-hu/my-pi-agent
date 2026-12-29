/**
 * question — a structured "ask the user" tool for Pi.
 *
 * Registers `question` (exposure `model-only`): one to four questions,
 * each with labelled options and a free-form "Other" answer, answered through a
 * tabbed TUI, forwarded RPC dialogs, or refused cleanly when there is no UI.
 *
 * Registered active in every session, like every tool this pack ships (#1621): a `print`/`json` run
 * that calls it is answered with the sentence saying no person is reachable, which is a better answer
 * than a tool that silently was not there — the description says so, and the call keeps its word.
 *
 * Load with:  pi --extension ./extensions/question
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import { registerTools } from "./tools.ts";

export default function question(pi: ExtensionAPI): void {
	if (!isExtensionEnabled("question")) return;
	registerTools(pi);
}
