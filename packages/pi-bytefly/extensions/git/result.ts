/**
 * Structured output for the `git` tool.
 *
 * `structuredContent` mirrors `details` for codemode callers: the verb, the built argv, the exit
 * code, and the moved ref when a write reported one.
 */

import type { JsonValue } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { GIT_ACTIONS } from "@gavin-hu/pi-bytefly/lib/record/workflow/actions.ts";
import type { GitDetails } from "./tool.ts";

/** Structured result returned as `structuredContent`, mirroring `details`. */
export const GitToolResult = Type.Object({
	action: StringEnum(GIT_ACTIONS),
	argv: Type.Array(Type.String()),
	exitCode: Type.Integer(),
	sha: Type.Optional(Type.String()),
	branch: Type.Optional(Type.String()),
});

/** JSON-safe mirror of the details for `structuredContent`. */
export function toGitStructured(details: GitDetails): Record<string, JsonValue> {
	const content: Record<string, JsonValue> = {
		action: details.action,
		argv: details.argv,
		exitCode: details.exitCode,
	};
	if (details.sha !== undefined) content.sha = details.sha;
	if (details.branch !== undefined) content.branch = details.branch;
	return content;
}
