/**
 * The code pack's policy contribution: `code_review`'s record effect, plan-mode deny rule and route
 * exemption.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { buildPolicyTable, effectOf } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { createPlanPolicy } from "@gavin-hu/pi-bytefly/extensions/plan/policy.ts";
import { CODEBASE_POLICY } from "./contribution.ts";
import { TOOL_NAME } from "./schema.ts";

const TABLE = buildPolicyTable([CODEBASE_POLICY]);

const pi = {
	getAllTools: () => [
		{ name: "subagent", parameters: { type: "object", properties: { readOnly: { type: "boolean" } } } },
	],
} as unknown as ExtensionAPI;

describe("the codebase policy contribution", () => {
	test("contributes code_review's record effect, plan deny rule and route exemption", () => {
		expect(effectOf(TOOL_NAME)).toBeUndefined();
		expect(effectOf(TOOL_NAME, undefined, TABLE)).toBe("record");
		expect(CODEBASE_POLICY.planRules?.map((rule) => rule.tool)).toContain(TOOL_NAME);
		expect((CODEBASE_POLICY.routeExempt?.[TOOL_NAME] ?? "").trim()).not.toBe("");
	});

	test("keeps plan mode's code_review verdict unchanged when the contribution is loaded", () => {
		expect(createPlanPolicy(pi).verdict(TOOL_NAME, { action: "open" }).why).not.toContain("runs a review command");
		const loaded = createPlanPolicy(pi, [CODEBASE_POLICY]).verdict(TOOL_NAME, { action: "open" });
		expect(loaded.tier).toBe("deny");
		expect(loaded.why).toContain("`code_review` runs a review command in a worktree.");
	});
});
