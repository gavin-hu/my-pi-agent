/**
 * The `git` extension entrypoint.
 *
 * Registers the read-only `git` tool, which registers inactive: the board's envelope offers it to a
 * narrowed session, and plan mode asks for it so a mode with no shell still reads the repository.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "../../lib/kernel/host/env.ts";
import { registerGitTool } from "./tool.ts";

export default function git(pi: ExtensionAPI): void {
	if (!isExtensionEnabled("git")) return;
	registerGitTool(pi);
}
