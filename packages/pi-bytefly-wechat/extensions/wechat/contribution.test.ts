/**
 * The wechat pack's policy contribution: `send_wechat`'s remote effect and route exemption,
 * asserted through base's public policy contribution contract.
 */

import { describe, expect, test } from "bun:test";
import { buildPolicyTable, effectOf } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { WECHAT_POLICY } from "./contribution.ts";
import { TOOL_NAME } from "./tools.ts";

const TABLE = buildPolicyTable([WECHAT_POLICY]);

describe("the wechat policy contribution", () => {
	test("contributes send_wechat's remote effect and route exemption", () => {
		expect(effectOf(TOOL_NAME)).toBeUndefined();
		expect(effectOf(TOOL_NAME, undefined, TABLE)).toBe("remote");
		expect((WECHAT_POLICY.routeExempt?.[TOOL_NAME] ?? "").trim()).not.toBe("");
	});

	test("declares no plan-mode rule, so plan mode denies it by its remote class", () => {
		expect(WECHAT_POLICY.planRules).toBeUndefined();
	});
});
