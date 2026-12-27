/**
 * The team pack's policy contribution: its effects and action tables, and the plan-mode verdicts
 * they restore for `card` and `team`.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { buildPolicyTable, effectOf, isWork } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { isPresentedRun, isReadAction, isWorkAction } from "@gavin-hu/pi-bytefly/lib/record/workflow/actions.ts";
import { createPlanPolicy } from "@gavin-hu/pi-bytefly/extensions/plan/policy.ts";
import { TEAM_POLICY } from "./contribution.ts";
import { CARD_TOOL, TEAM_TOOL } from "./names.ts";
import { CARD_ACTIONS, CARD_VERBS, TEAM_ACTIONS, TEAM_VERBS } from "./verbs.ts";

const TABLE = buildPolicyTable([TEAM_POLICY]);

/** A host with the one registration plan mode can admit. */
const pi = {
	getAllTools: () => [
		{ name: "subagent", parameters: { type: "object", properties: { readOnly: { type: "boolean" } } } },
	],
} as unknown as ExtensionAPI;

const plan = () => createPlanPolicy(pi, [TEAM_POLICY]);

describe("the team policy contribution", () => {
	test("contributes the card and team effects and both action tables", () => {
		expect(effectOf(CARD_TOOL, { action: "list" })).toBeUndefined();
		expect(effectOf(CARD_TOOL, { action: "list" }, TABLE)).toBe("none");
		expect(effectOf(CARD_TOOL, { action: "add" }, TABLE)).toBe("record");
		expect(effectOf(TEAM_TOOL, { action: "status" }, TABLE)).toBe("none");
		expect(effectOf(TEAM_TOOL, { action: "send" }, TABLE)).toBe("record");
		expect(TABLE.verbs.map((verbs) => verbs.tool)).toEqual(["git", CARD_TOOL, TEAM_TOOL]);
	});

	test("keeps plan mode's card and team verdicts unchanged", () => {
		expect(plan().verdict(CARD_TOOL, { action: "list" }).tier).toBe("allow");
		expect(plan().verdict(CARD_TOOL, { action: "show", id: "1" }).tier).toBe("allow");
		expect(plan().verdict(CARD_TOOL, { action: "add" }).tier).toBe("ask");
		expect(plan().verdict(CARD_TOOL, { action: "take", id: "1" }).tier).toBe("ask");
		expect(plan().verdict(TEAM_TOOL, { action: "status" }).tier).toBe("allow");
		expect(plan().verdict(TEAM_TOOL, { action: "send" }).tier).toBe("ask");
		const land = plan().verdict(CARD_TOOL, { action: "land", id: "1" });
		expect(land.tier).toBe("deny");
		expect(land.why).toContain("`card` `land` runs a command in the working tree.");
		expect(plan().verdict(CARD_TOOL, { action: "present", sign: "approve" }).tier).toBe("ask");
	});

	test("judges tree work from the contributed actions", () => {
		expect(isWork(CARD_TOOL, undefined, { action: "land" }, TABLE)).toBe(true);
		expect(isWork(CARD_TOOL, undefined, { action: "present", sign: "review" }, TABLE)).toBe(true);
		expect(isWork(CARD_TOOL, undefined, { action: "present", sign: "approve" }, TABLE)).toBe(false);
		expect(isWork(CARD_TOOL, undefined, { action: "list" }, TABLE)).toBe(false);
		expect(isWork(TEAM_TOOL, undefined, { action: "send" }, TABLE)).toBe(false);
	});
});

describe("the team verb tables", () => {
	test("classify every verb they list, and list nothing they do not classify", () => {
		for (const verbs of [CARD_VERBS, TEAM_VERBS]) {
			expect(Object.keys(verbs.kind).sort()).toEqual([...verbs.actions].sort());
			expect(Object.keys(verbs.effect).sort()).toEqual([...verbs.actions].sort());
			expect(Object.keys(verbs.docs).sort()).toEqual([...verbs.actions].sort());
			expect(Object.keys(verbs.fields).sort()).toEqual([...verbs.actions].sort());
		}
	});

	test("name the reads and the work each table holds", () => {
		expect(isReadAction(CARD_VERBS, "list")).toBe(true);
		expect(isReadAction(CARD_VERBS, "show")).toBe(true);
		expect(isReadAction(CARD_VERBS, "take")).toBe(false);
		expect(isReadAction(TEAM_VERBS, "status")).toBe(true);
		expect(isReadAction(TEAM_VERBS, "send")).toBe(false);
		for (const verb of TEAM_ACTIONS) expect(isWorkAction(TEAM_VERBS, verb), verb).toBe(false);
		for (const verb of CARD_ACTIONS) expect(isWorkAction(CARD_VERBS, verb), verb).toBe(verb === "land");
		expect(isWorkAction(CARD_VERBS, "present", { sign: "review" })).toBe(true);
		expect(isWorkAction(CARD_VERBS, "present", { sign: "approve" })).toBe(false);
		expect(isPresentedRun({ sign: "review" })).toBe(true);
		expect(isPresentedRun({ sign: "approve" })).toBe(false);
	});
});
