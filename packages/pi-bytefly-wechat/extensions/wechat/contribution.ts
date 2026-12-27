/**
 * The wechat pack's policy contribution: `send_wechat`'s remote effect and its route exemption.
 */

import type { PolicyContribution } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { TOOL_NAME } from "./tools.ts";

export const WECHAT_POLICY: PolicyContribution = {
	effects: {
		[TOOL_NAME]: { class: "remote" },
	},
	routeExempt: {
		[TOOL_NAME]: "no shell command or built-in tool does its job.",
	},
};
