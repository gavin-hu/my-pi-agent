/**
 * Decide which tool calls are worth a snapshot.
 *
 * The gate is a mode like the seat's and plan's, read through `stack`: a tool is mutating unless its
 * effect class is `none`, or it carries the MCP `readOnlyHint` beside a schema that takes no path — so
 * a tool whose mutation happens out of process (a subagent, a future MCP server) is covered without
 * naming it. The door is `ask` here and this gate never asks: what it needs is the answer to "may this
 * run at all", which is `allows`, and an ask-tier tool may. `watch` forces a tool to count, and
 * `ignore` never snapshots.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { type Mode, type PolicyTable, stack } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { QUESTION_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import type { RewindConfig } from "../config/config.ts";

/** The interactive tool: it prompts the user and never touches the working tree. */
const SESSION_TOOLS = [QUESTION_TOOL];

/**
 * The snapshot gate's record: every reader is `none`-class, the door admits anything whose own hint sits
 * beside a path-free schema, and no class is named `allow` beyond that, so a tool the table cannot
 * classify stays mutating. The hatch is empty because this gate refuses nothing — it decides whether a
 * call is worth a snapshot before it runs, never what the model is told.
 */
const readingMode: Mode = { name: "rewind", tiers: { none: "allow" }, door: "ask", hatch: "" };

export interface SnapshotPolicy {
	/** Whether a call to `toolName` should be preceded by a snapshot. */
	shouldSnapshot(toolName: string): boolean;
}

export function createSnapshotPolicy(pi: ExtensionAPI, config: RewindConfig, table?: PolicyTable): SnapshotPolicy {
	const policy = stack([readingMode], {
		tools: (name) => pi.getAllTools().find((tool) => tool.name === name),
		...(table === undefined ? {} : { table }),
	});
	const watch = new Set(config.watch);
	const ignore = new Set([...config.ignore, ...SESSION_TOOLS]);

	return {
		shouldSnapshot(toolName: string): boolean {
			if (!toolName || ignore.has(toolName)) return false;
			if (watch.has(toolName)) return true;
			return !policy.allows(toolName);
		},
	};
}
