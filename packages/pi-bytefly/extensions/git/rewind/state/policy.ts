/**
 * Decide which tool calls are worth a snapshot.
 *
 * The question is per call, not per tool: `effectOf(toolName, input, table)` reads the
 * action a verbs tool names, so `git status` is a reader while `git restore` is a tree
 * write, and `memory`/`plan` session writes or `send_wechat` remote calls do not pay for
 * a working-tree snapshot. A `record` write stays conservative because the same class
 * carries a lifecycle write that can touch a tree. A tool the table does not know is
 * covered by its own `readOnlyHint` beside a path-free schema. `watch` forces a tool to
 * count, and `ignore` never snapshots.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	buildPolicyTable,
	effectOf,
	takesPath,
	type PolicyTable,
} from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { QUESTION_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import type { RewindConfig } from "../config/config.ts";

/** The interactive tool: it prompts the user and never touches the working tree. */
const SESSION_TOOLS = [QUESTION_TOOL];

export interface SnapshotPolicy {
	/** Whether a call to `toolName` with this input should be preceded by a snapshot. */
	shouldSnapshot(toolName: string, input?: unknown): boolean;
}

export function createSnapshotPolicy(pi: ExtensionAPI, config: RewindConfig, table?: PolicyTable): SnapshotPolicy {
	const effects = table ?? buildPolicyTable();
	const toolOf = (name: string) => pi.getAllTools().find((tool) => tool.name === name);
	const watch = new Set(config.watch);
	const ignore = new Set([...config.ignore, ...SESSION_TOOLS]);

	return {
		shouldSnapshot(toolName: string, input?: unknown): boolean {
			if (!toolName || ignore.has(toolName)) return false;
			if (watch.has(toolName)) return true;
			const kind = effectOf(toolName, input, effects);
			if (kind === undefined) {
				const tool = toolOf(toolName);
				const readOnly = tool?.annotations?.readOnlyHint === true && !takesPath(tool.parameters);
				return !readOnly;
			}
			return kind === "tree" || kind === "process" || kind === "record";
		},
	};
}
