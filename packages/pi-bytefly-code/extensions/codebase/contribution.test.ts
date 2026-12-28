/**
 * The code pack's policy contribution: `code_review`'s session effect, plan-mode deny rule and route
 * exemption, asserted through base's public policy contribution contract.
 */

import { describe, expect, test } from "bun:test";
import { buildPolicyTable, effectOf } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { CODEBASE_POLICY } from "./contribution.ts";
import { TOOL_NAME } from "./schema.ts";

const TABLE = buildPolicyTable([CODEBASE_POLICY]);

describe("the codebase policy contribution", () => {
	test("contributes code_review's session effect, plan deny rule and route exemption", () => {
		expect(effectOf(TOOL_NAME)).toBeUndefined();
		expect(effectOf(TOOL_NAME, undefined, TABLE)).toBe("session");
		expect((CODEBASE_POLICY.routeExempt?.[TOOL_NAME] ?? "").trim()).not.toBe("");
	});

	test("declares the plan-mode deny rule and the sentence plan mode reads", () => {
		expect(CODEBASE_POLICY.planRules).toEqual([
			{
				tool: TOOL_NAME,
				tier: "deny",
				clause: "`code_review` serves a review page that writes only this session's state.",
			},
		]);
	});
});
