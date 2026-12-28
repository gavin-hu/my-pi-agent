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
		// `session` in the effect vocabulary: a review, its comments and its page live in this
		// session's store and its loopback page; no agent-directory record or working tree is written.
		[TOOL_NAME]: { class: "session" },
	},
	planRules: [
		{
			tool: TOOL_NAME,
			tier: "deny",
			clause: "`code_review` serves a review page that writes only this session's state.",
		},
	],
	routeExempt: {
		[TOOL_NAME]:
			"plan mode refuses it, so a rule injected while it is inactive would contradict the mode; its own guideline reaches the model once tool_search loads it.",
	},
};
