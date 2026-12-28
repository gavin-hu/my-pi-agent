/**
 * The team pack's policy contribution: its effects and action tables, and the tree-work facts the
 * shared policy helpers read from them.
 */

import { describe, expect, test } from "bun:test";
import { buildPolicyTable, effectOf, isWork } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { isPresentedRun, isReadAction, isWorkAction } from "@gavin-hu/pi-bytefly/lib/host/policy/verbs.ts";
import { TEAM_POLICY } from "./contribution.ts";
import { CARD_TOOL, TEAM_TOOL } from "./tool/names.ts";
import { CARD_ACTIONS, CARD_VERBS, TEAM_ACTIONS, TEAM_VERBS } from "./tool/verbs.ts";

const TABLE = buildPolicyTable([TEAM_POLICY]);

describe("the team policy contribution", () => {
	test("contributes the card and team effects and both action tables", () => {
		expect(effectOf(CARD_TOOL, { action: "list" })).toBeUndefined();
		expect(effectOf(CARD_TOOL, { action: "list" }, TABLE)).toBe("none");
		expect(effectOf(CARD_TOOL, { action: "show", id: "1" }, TABLE)).toBe("none");
		expect(effectOf(CARD_TOOL, { action: "add" }, TABLE)).toBe("record");
		expect(effectOf(CARD_TOOL, { action: "take", id: "1" }, TABLE)).toBe("record");
		expect(effectOf(TEAM_TOOL, { action: "status" }, TABLE)).toBe("none");
		expect(effectOf(TEAM_TOOL, { action: "send" }, TABLE)).toBe("record");
		expect(TABLE.verbs.map((verbs) => verbs.tool)).toEqual(["git", CARD_TOOL, TEAM_TOOL]);
	});

	test("declares no plan-mode rule; plan mode reads the shared tables' classification", () => {
		expect(TEAM_POLICY.planRules).toBeUndefined();
		expect(effectOf(CARD_TOOL, { action: "land", id: "1" }, TABLE)).toBe("record");
		expect(effectOf(CARD_TOOL, { action: "list" }, TABLE)).toBe("none");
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
