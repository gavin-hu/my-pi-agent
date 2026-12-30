/**
 * The effect table and the mode stack, read directly: what a call lands on, what work and file
 * writes are, the delegation pin, and the tiers a stack answers with. Characterisation for the
 * two halves of `policy.ts`.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ToolAnnotations } from "@earendil-works/pi-coding-agent";
import { isReadAction, type Verbs } from "./policy/verbs.ts";
import {
	EFFECTS,
	buildPolicyTable,
	classOfTool,
	collectPolicyContributions,
	collectPolicyModes,
	effectOf,
	isClassified,
	isFileWrite,
	isWork,
	pinReadOnlyDelegation,
	pinReadOnlySubagent,
	registerPolicyContribution,
	registerPolicyMode,
	stack,
	supportsReadOnlyDelegation,
	takesPath,
	TIER_ORDER,
	type Mode,
	type PolicyContribution,
} from "./policy.ts";
import {
	BASH_TOOL,
	CODEMODE_TOOL,
	GIT_TOOL,
	MEMORY_TOOL,
	PROJECT_TOOL,
	READ_DOC_TOOL,
	SUBAGENT_TOOL,
	TOOL_SEARCH_TOOL,
	WRITE_TOOL,
} from "./tool-names.ts";

/** Minimal action tables a synthetic facet contributes; the real ones live in the team pack. */
const CARD_TEST_TABLE: Verbs<string> = {
	tool: "card",
	subject: "the card",
	actions: ["list", "show", "add", "take", "land", "present"],
	kind: { list: "read", show: "read", add: "write", take: "write", land: "write", present: "write" },
	effect: { list: "state", show: "state", add: "state", take: "state", land: "work", present: "depends" },
	docs: { list: "", show: "", add: "", take: "", land: "", present: "" },
	fields: { list: [], show: [], add: [], take: [], land: [], present: [] },
};

const TEAM_TEST_TABLE: Verbs<string> = {
	tool: "team",
	subject: "the round",
	actions: ["status", "send"],
	kind: { status: "read", send: "write" },
	effect: { status: "state", send: "state" },
	docs: { status: "", send: "" },
	fields: { status: [], send: [] },
};

const CONTRIBUTIONS: readonly PolicyContribution[] = [
	{
		effects: {
			card: { class: "record", byAction: (raw) => (isReadAction(CARD_TEST_TABLE, raw) ? "none" : "record") },
			team: { class: "record", byAction: (raw) => (isReadAction(TEAM_TEST_TABLE, raw) ? "none" : "record") },
		},
		verbs: [CARD_TEST_TABLE, TEAM_TEST_TABLE],
	},
];

const TABLE = buildPolicyTable(CONTRIBUTIONS);

describe("the effect table", () => {
	test("classes base tools and an action-shaped call by its verb, and leaves facet tools to contributions", () => {
		expect(classOfTool("read")).toBe("none");
		expect(effectOf("bash")).toBe("process");
		expect(effectOf(GIT_TOOL, { action: "log" })).toBe("none");
		expect(effectOf(GIT_TOOL, { action: "fetch" })).toBe("remote");
		expect(effectOf(GIT_TOOL, { action: "commit" })).toBe("tree");
		expect(effectOf(GIT_TOOL)).toBe("none");
		expect(effectOf("card", { action: "list" })).toBeUndefined();
		expect(isClassified("card")).toBe(false);
		expect(isClassified("team")).toBe(false);
		expect(effectOf("card", { action: "list" }, TABLE)).toBe("none");
		expect(effectOf("card", { action: "add" }, TABLE)).toBe("record");
		expect(effectOf("team", { action: "status" }, TABLE)).toBe("none");
		expect(effectOf("team", { action: "send" }, TABLE)).toBe("record");
		expect(effectOf("unknown")).toBeUndefined();
		expect(EFFECTS[READ_DOC_TOOL]?.class).toBe("none");
		expect(isClassified(BASH_TOOL)).toBe(true);
		expect(effectOf(PROJECT_TOOL)).toBe("tree");
		expect(effectOf(TOOL_SEARCH_TOOL)).toBe("none");
		expect(effectOf(CODEMODE_TOOL)).toBe("delegate");
		expect(isClassified(PROJECT_TOOL)).toBe(true);
		expect(isClassified(TOOL_SEARCH_TOOL)).toBe(true);
		expect(isClassified(CODEMODE_TOOL)).toBe(true);
		expect(isClassified("unknown")).toBe(false);
	});

	test("collects facet contributions over the bus, and reads only base when none answered", () => {
		const listeners = new Map<string, Set<(data: unknown) => void>>();
		const events = {
			on: (channel: string, handler: (data: unknown) => void) => {
				const set = listeners.get(channel) ?? new Set();
				set.add(handler);
				listeners.set(channel, set);
				return () => set.delete(handler);
			},
			emit: (channel: string, data: unknown) => {
				for (const handler of listeners.get(channel) ?? []) handler(data);
			},
		};
		const pi = { events } as unknown as Pick<ExtensionAPI, "events">;
		expect(collectPolicyContributions(pi)).toEqual([]);
		const off = registerPolicyContribution(pi, CONTRIBUTIONS[0] as PolicyContribution);
		const collected = collectPolicyContributions(pi);
		expect(collected).toHaveLength(1);
		expect(buildPolicyTable(collected).verbs.map((table) => table.tool)).toEqual(["git", "card", "team"]);
		off();
		expect(collectPolicyContributions(pi)).toEqual([]);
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
		expect(isWork("card", undefined, { action: "land" }, TABLE)).toBe(true);
		expect(isWork("card", undefined, { action: "present", sign: "review" }, TABLE)).toBe(true);
		expect(isWork("card", undefined, { action: "present", sign: "approve" }, TABLE)).toBe(false);
		expect(isWork("card", undefined, { action: "list" }, TABLE)).toBe(false);
		expect(isWork("card", writing, { action: "list" })).toBe(true);
	});
});

describe("the mode stack", () => {
	const reader: Mode = {
		name: "reader",
		tiers: { none: "allow", session: "ask", record: "ask", tree: "deny", remote: "ask", process: "deny" },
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
			tier: "ask",
			why: "`git` leaves the machine.",
			key: "git:fetch",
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

	test("names an unclassified tool as unclassified rather than calling it not read-only", () => {
		const verdict = stack([reader]).verdict("mystery");
		expect(verdict.tier).toBe("deny");
		expect(verdict.why).toBe('"mystery" is not classified by the policy. HATCH');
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

	test("carries the pinning mode's hatch and prefix when a pin refuses a call", () => {
		const first: Mode = { name: "first", tiers: { none: "allow" }, hatch: "FIRST HATCH" };
		const pinning: Mode = {
			name: "pinning",
			tiers: { none: "allow" },
			hatch: "PIN HATCH",
			prefix: "PIN: ",
			pin: () => "pinned refusal",
		};
		expect(stack([first, pinning]).verdict("read")).toEqual({
			tier: "deny",
			why: "pinned refusal PIN HATCH",
			prefix: "PIN: ",
		});
	});

	test("reads the cached contribution table synchronously", () => {
		expect(stack([reader]).verdict("card", { action: "list" }).tier).toBe("deny");
		const policy = stack([reader], { table: TABLE });
		expect(policy.verdict("card", { action: "list" }).tier).toBe("allow");
		expect(policy.verdict("card", { action: "add" }).tier).toBe("ask");
		expect(policy.verdict("card", { action: "land" }).tier).toBe("deny");
	});

	test("lets a judge answer a call from its input, and carries the mode's prefix", () => {
		const judged: Mode = {
			name: "judged",
			tiers: { none: "allow", process: "allow" },
			hatch: "",
			prefix: "MODE: ",
			judge: (toolName, input) =>
				toolName === BASH_TOOL && typeof (input as { command?: unknown })?.command === "string"
					? { tier: "ask", why: "the judge reads the command.", key: "bash:command", effects: ["process.exec"] }
					: undefined,
		};
		const policy = stack([judged]);
		expect(policy.verdict(BASH_TOOL, { command: "true" })).toEqual({
			tier: "ask",
			why: "the judge reads the command.",
			key: "bash:command",
			prefix: "MODE: ",
			effects: ["process.exec"],
		});
		expect(policy.verdict(BASH_TOOL, {})).toEqual({ tier: "allow", why: "`bash` starts a command." });
		expect(policy.verdict("read")).toEqual({ tier: "allow", why: "`read` reads." });
	});

	test("collects active modes from the mode bus", () => {
		const listeners = new Map<string, Set<(data: unknown) => void>>();
		const events = {
			on: (channel: string, handler: (data: unknown) => void) => {
				const set = listeners.get(channel) ?? new Set();
				set.add(handler);
				listeners.set(channel, set);
				return () => set.delete(handler);
			},
			emit: (channel: string, data: unknown) => {
				for (const handler of listeners.get(channel) ?? []) handler(data);
			},
		};
		const pi = { events } as unknown as Pick<ExtensionAPI, "events">;
		expect(collectPolicyModes(pi)).toEqual([]);
		let active: readonly Mode[] = [];
		const off = registerPolicyMode(pi, () => active);
		active = [reader];
		expect(collectPolicyModes(pi)).toEqual([reader]);
		off();
		expect(collectPolicyModes(pi)).toEqual([]);
	});
});
