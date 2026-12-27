/**
 * The effect table and the mode stack, read directly: what a call lands on, what work and file
 * writes are, the delegation pin, and the tiers a stack answers with. Characterisation for the
 * two halves of `policy.ts`.
 */

import { describe, expect, test } from "bun:test";
import type { ToolAnnotations } from "@earendil-works/pi-coding-agent";
import {
	EFFECTS,
	classOfTool,
	effectOf,
	isClassified,
	isFileWrite,
	isWork,
	pinReadOnlyDelegation,
	pinReadOnlySubagent,
	stack,
	supportsReadOnlyDelegation,
	takesPath,
	TIER_ORDER,
	type Mode,
} from "./policy.ts";
import {
	BASH_TOOL,
	CARD_TOOL,
	GIT_TOOL,
	MEMORY_TOOL,
	READ_DOC_TOOL,
	SUBAGENT_TOOL,
	TEAM_TOOL,
	WRITE_TOOL,
} from "./tool-names.ts";

describe("the effect table", () => {
	test("classes tools and an action-shaped call by its verb", () => {
		expect(classOfTool("read")).toBe("none");
		expect(effectOf("bash")).toBe("process");
		expect(effectOf(GIT_TOOL, { action: "log" })).toBe("none");
		expect(effectOf(GIT_TOOL, { action: "fetch" })).toBe("remote");
		expect(effectOf(GIT_TOOL, { action: "commit" })).toBe("tree");
		expect(effectOf(GIT_TOOL)).toBe("none");
		expect(effectOf(CARD_TOOL, { action: "list" })).toBe("none");
		expect(effectOf(CARD_TOOL, { action: "add" })).toBe("board");
		expect(effectOf(TEAM_TOOL, { action: "status" })).toBe("none");
		expect(effectOf(TEAM_TOOL, { action: "mail" })).toBe("board");
		expect(effectOf("unknown")).toBeUndefined();
		expect(EFFECTS[READ_DOC_TOOL]?.class).toBe("none");
		expect(isClassified(BASH_TOOL)).toBe(true);
		expect(isClassified("unknown")).toBe(false);
	});

	test("recognises a schema that can take a path", () => {
		expect(takesPath({ type: "object", properties: { path: { type: "string" } } })).toBe(true);
		expect(takesPath({ type: "object", properties: { outputDir: { type: "string" } } })).toBe(true);
		expect(takesPath({ type: "object", properties: { query: { type: "string" } } })).toBe(false);
		expect(takesPath({ type: "object", properties: { maxFiles: { type: "number" } } })).toBe(false);
		expect(takesPath({ type: "object", properties: { projectPath: { type: "string" } } })).toBe(false);
		expect(takesPath({ type: "object", additionalProperties: true })).toBe(true);
	});
});

describe("the delegation pin", () => {
	const subagentTool = {
		parameters: { type: "object", properties: { readOnly: { type: "boolean" } } },
	};

	test("probes the subagent parameter and pins a call read-only", () => {
		expect(supportsReadOnlyDelegation(subagentTool)).toBe(true);
		expect(supportsReadOnlyDelegation({ parameters: { type: "object", properties: {} } })).toBe(false);
		const input: Record<string, unknown> = {};
		expect(pinReadOnlyDelegation(input, subagentTool)).toBeUndefined();
		expect(input.readOnly).toBe(true);
		expect(pinReadOnlyDelegation({}, { parameters: { type: "object", properties: {} } })).toContain(SUBAGENT_TOOL);
		const pi = {
			getAllTools: () => [{ name: SUBAGENT_TOOL, ...subagentTool }],
		} as unknown as Parameters<typeof pinReadOnlySubagent>[0];
		const call: Record<string, unknown> = {};
		expect(pinReadOnlySubagent(pi, call)).toBeUndefined();
		expect(call.readOnly).toBe(true);
	});
});

describe("work and file writes", () => {
	test("separates tree work from reads and from a process that only starts", () => {
		expect(isWork("read")).toBe(false);
		expect(isWork(BASH_TOOL)).toBe(true);
		expect(isFileWrite(BASH_TOOL)).toBe(false);
		expect(isFileWrite(WRITE_TOOL)).toBe(true);
		expect(isWork(GIT_TOOL, undefined, { action: "commit" })).toBe(true);
		expect(isWork(GIT_TOOL, undefined, { action: "log" })).toBe(false);
		expect(isWork(SUBAGENT_TOOL, undefined, { readOnly: false })).toBe(true);
		expect(isWork(SUBAGENT_TOOL, undefined, { readOnly: true })).toBe(false);
		const writing: ToolAnnotations = { readOnlyHint: false };
		expect(isWork("unknown", writing)).toBe(true);
		expect(isWork("unknown")).toBe(false);
	});
});

describe("the mode stack", () => {
	const reader: Mode = {
		name: "reader",
		tiers: { none: "allow", session: "ask", board: "ask", tree: "deny", remote: "ask", process: "deny" },
		hatch: "HATCH",
	};

	test("answers a call by class, with its sentence and hatch", () => {
		const policy = stack([reader]);
		expect(TIER_ORDER).toEqual({ allow: 0, ask: 1, deny: 2 });
		expect(policy.tierOf("read")).toBe("allow");
		expect(policy.allows("read")).toBe(true);
		expect(policy.allows(BASH_TOOL)).toBe(false);
		expect(policy.verdict("read")).toEqual({ tier: "allow", why: "`read` reads." });
		expect(policy.verdict(MEMORY_TOOL)).toEqual({
			tier: "ask",
			why: "`memory` writes this session's own state.",
			key: "memory",
		});
		expect(policy.verdict(GIT_TOOL, { action: "fetch" })).toEqual({
			tier: "deny",
			why: "`git` `fetch` runs a command in the working tree. HATCH",
		});
		expect(policy.verdict(BASH_TOOL)).toEqual({ tier: "deny", why: '"bash" is not read-only. HATCH' });
		expect(policy.hatch()).toBe("HATCH");
	});

	test("opens a door for an unclassified reader only when its schema names no path", () => {
		const door: Mode = { name: "door", tiers: {}, door: "ask", hatch: "" };
		const pathFree = stack([door], {
			tools: (name) =>
				name === "mystery"
					? {
							annotations: { readOnlyHint: true },
							parameters: { type: "object", properties: { query: { type: "string" } } },
						}
					: undefined,
		});
		expect(pathFree.verdict("mystery")).toEqual({ tier: "ask", why: "`mystery` declares itself read-only." });
		const pathTaking = stack([door], {
			tools: () => ({
				annotations: { readOnlyHint: true },
				parameters: { type: "object", properties: { path: { type: "string" } } },
			}),
		});
		expect(pathTaking.verdict("mystery").tier).toBe("deny");
		expect(pathTaking.verdict("mystery").why).toContain("takes a file path");
	});

	test("lets a rule speak for one call, and takes the tightest mode", () => {
		const ruled: Mode = {
			name: "ruled",
			tiers: { tree: "deny" },
			hatch: "",
			rules: [{ tool: "land", tier: "ask", clause: "asks before landing." }],
		};
		expect(stack([ruled]).verdict("land", { action: "land" })).toEqual({
			tier: "ask",
			why: "asks before landing.",
			key: "land:land",
		});
		const tighter = stack([
			{ name: "allow", tiers: { none: "allow", process: "allow" }, hatch: "" },
			{ name: "refuse", tiers: { process: "deny" }, hatch: "STOP" },
		]);
		expect(tighter.verdict(BASH_TOOL)).toMatchObject({ tier: "deny", why: expect.stringContaining("STOP") });
	});
});
