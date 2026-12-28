/**
 * The code pack's policy contribution: `code_review`'s effect, plan-mode deny rule and route exemption.
 *
 * Base refuses unknown tools conservatively; when this pack is loaded, the row, rule and exemption
 * describe `code_review` exactly as plan mode and routing always did.
 */

import type { PolicyContribution } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { TOOL_NAME } from "./schema.ts";

export const CODEBASE_POLICY: PolicyContribution = {
	effects: {
		[TOOL_NAME]: { class: "record" },
	},
	planRules: [
		{
			tool: TOOL_NAME,
			tier: "deny",
			clause: "`code_review` runs a review command in a worktree.",
		},
	],
	routeExempt: {
		[TOOL_NAME]:
			"plan mode refuses it, so a rule injected while it is inactive would contradict the mode; its own guideline reaches the model once tool_search loads it.",
	},
};
