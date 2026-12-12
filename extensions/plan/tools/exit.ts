/**
 * The `exit` action of the `plan` tool.
 *
 * This is the escape hatch that does not need a plan file or a review dialog:
 * when the user asks to leave planning, the model can restore write access
 * without approving anything. The plan store is untouched; a later `/plan` can
 * still review the saved artifact.
 *
 * It pairs with `enter` — one verb opens the mode, one leaves it — and it promises
 * only that: an exit, not an undo. The refusal below says so when there is no mode
 * to leave.
 */

import type { AgentToolResult, ExtensionToolContext, Theme } from "@earendil-works/pi-coding-agent";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { callLine, type ToolCallText } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { PLAN_TOOL, type PlanRuntime } from "../runtime.ts";
import type { ExitPlanModeDetails, PlanDetails } from "../types.ts";
import { planRefusal } from "./refusal.ts";

const EXITED_TEXT =
	"Plan mode is off and write access is restored. The plan was not approved; no todo items or goal were recorded. " +
	"Any saved plan file remains for a later review.";

export async function executeExit(
	runtime: PlanRuntime,
	ctx: ExtensionToolContext,
): Promise<AgentToolResult<PlanDetails>> {
	if (!runtime.isEnabled()) {
		return planRefusal("exit", "Not in plan mode; there is nothing to exit.");
	}
	runtime.disable(ctx);
	return {
		content: [{ type: "text", text: EXITED_TEXT }],
		details: { action: "exit", exited: true } satisfies ExitPlanModeDetails,
	};
}

export function callExit(theme: Theme, last: unknown): ToolCallText {
	return callLine(theme, last, PLAN_TOOL, "exit");
}

export function textExit(details: ExitPlanModeDetails, theme: Theme): string {
	return details.exited
		? paint(theme, "warn", "Plan mode off — plan not approved")
		: paint(theme, "meta", "Not in plan mode");
}
