/**
 * The tool-call gate while planning: the policy record's tier, and the ask tier's dialog.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	notReadOnly,
	type AskGate,
	type Policy,
} from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { PLAN_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { PLAN_REFUSAL_PREFIX, planAskSubject } from "./policy.ts";
import type { PlanRuntime } from "./runtime.ts";

/** The custom entry a plan-mode session yes has always been recorded in. */
export const PLAN_ASK_ENTRY = "plan-mode-ask";

/** The one blocking decision a tool call gets while plan mode is on. */
export interface ToolGate {
	blockedReason(toolName: string, input: unknown, ctx: ExtensionContext): Promise<string | undefined>;
}

export function createToolGate(
	pi: ExtensionAPI,
	runtime: PlanRuntime,
	policy: () => Pick<Policy, "verdict" | "hatch">,
): ToolGate {
	// The ask tier's own gate: one dialog per call, a no that holds for the turn, and a yes a person may
	// make outlive it. Loaded on the first call that needs it, so a session that never reaches the ask
	// tier pays nothing for the dialog and the extension's static graph keeps its budget.
	let askGate: Promise<AskGate> | undefined;
	const ask = (): Promise<AskGate> =>
		(askGate ??= import("@gavin-hu/pi-bytefly/lib/host/policy.ts").then((module) =>
			module.createAskGate(pi, {
				entry: PLAN_ASK_ENTRY,
				title: (call) => `Planning: ${call}`,
			}),
		));

	/**
	 * Why a tool call is blocked while planning, or undefined when it may proceed. One answer: the
	 * record's tier — the classes, the door read beside the tool's own schema, the rules a class cannot
	 * express — and, for `ask`, the human's.
	 */
	const blockedReason = async (
		toolName: string,
		input: unknown,
		ctx: ExtensionContext,
	): Promise<string | undefined> => {
		// Plan's own tool stays sanctioned: its actions decide for themselves whether they apply, and each
		// refuses outside its mode. The record answers `allow` for the name, and this check is the identity
		// that makes the answer this extension's — a same-named tool from another entry borrows nothing.
		if (runtime.isOwnTool(toolName)) return undefined;
		const record = policy();
		if (toolName === PLAN_TOOL) return `${PLAN_REFUSAL_PREFIX}${notReadOnly(toolName)} ${record.hatch()}`;
		const verdict = record.verdict(toolName, input);
		if (verdict.tier === "allow") return undefined;
		if (verdict.tier === "deny") return `${PLAN_REFUSAL_PREFIX}${verdict.why}`;
		const declined = await (await ask()).allow(ctx, planAskSubject(toolName, input), verdict);
		return declined === undefined ? undefined : `${PLAN_REFUSAL_PREFIX}${declined}`;
	};

	return { blockedReason };
}
