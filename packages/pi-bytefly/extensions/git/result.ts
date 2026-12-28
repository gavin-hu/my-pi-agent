/**
 * Structured output for the `git` tool.
 *
 * `structuredContent` mirrors `details` for codemode callers: the verb, the built argv, the exit
 * code, the capped stdout, the failure detail on a rejected call, and the moved ref when a write
 * reported one.
 */

import type { JsonValue } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { GIT_ACTIONS } from "@gavin-hu/pi-bytefly/lib/host/policy/verbs.ts";
import type { GitDetails } from "./schema.ts";

/** Structured result returned as `structuredContent`, mirroring `details`. */
export const GitToolResult = Type.Object({
	action: StringEnum(GIT_ACTIONS),
	argv: Type.Array(Type.String()),
	exitCode: Type.Integer(),
	output: Type.Optional(Type.String()),
	error: Type.Optional(Type.String()),
	hint: Type.Optional(Type.String()),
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
	if (details.output !== undefined) content.output = details.output;
	if (details.error !== undefined) content.error = details.error;
	if (details.hint !== undefined) content.hint = details.hint;
	if (details.sha !== undefined) content.sha = details.sha;
	if (details.branch !== undefined) content.branch = details.branch;
	return content;
}
