/**
 * The wechat pack's policy contribution: `send_wechat`'s remote effect and route exemption.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { buildPolicyTable, effectOf } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { createPlanPolicy } from "@gavin-hu/pi-bytefly/extensions/plan/policy.ts";
import { WECHAT_POLICY } from "./contribution.ts";
import { TOOL_NAME } from "./tools.ts";

const TABLE = buildPolicyTable([WECHAT_POLICY]);

const pi = {
	getAllTools: () => [
		{ name: "subagent", parameters: { type: "object", properties: { readOnly: { type: "boolean" } } } },
	],
} as unknown as ExtensionAPI;

describe("the wechat policy contribution", () => {
	test("contributes send_wechat's remote effect and route exemption", () => {
		expect(effectOf(TOOL_NAME)).toBeUndefined();
		expect(effectOf(TOOL_NAME, undefined, TABLE)).toBe("remote");
		expect((WECHAT_POLICY.routeExempt?.[TOOL_NAME] ?? "").trim()).not.toBe("");
	});

	test("keeps plan mode's send_wechat verdict unchanged when the contribution is loaded", () => {
		const loaded = createPlanPolicy(pi, [WECHAT_POLICY]).verdict(TOOL_NAME);
		expect(loaded.tier).toBe("deny");
		expect(loaded.why).toContain(`"${TOOL_NAME}" is not read-only.`);
	});
});
