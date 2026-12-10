/**
 * Plan mode's policy module: which names stay active, what the shells and the writers get, and the
 * annotation door read beside the schema a tool publishes.
 *
 * `gate.test.ts` proves the same policy as the model meets it, a call at a time; these cases are the
 * construction it hands to that gate, so a list or a door that moves is named here first.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { stack } from "../../lib/host/policy.ts";
import { createPlanPolicy, PLAN_ALLOWED_TOOLS, planMode } from "./policy.ts";

/** A schema that enumerates its properties and names no path, so a tool's own hint can open its door. */
const PATH_FREE = { properties: {} };

describe("plan policy", () => {
	const piWith = (tools: Array<{ name: string; annotations?: { readOnlyHint?: boolean }; parameters?: unknown }>) =>
		({ getAllTools: () => tools }) as unknown as ExtensionAPI;

	test("allows the structured readers, the trackers, the known web/ask tools, and the git reader", () => {
		const policy = createPlanPolicy(piWith([]));
		for (const name of [
			"read",
			"grep",
			"find",
			"ls",
			"read_doc",
			"todo",
			"goal",
			"question",
			"web_search",
			"web_fetch",
			"git",
		]) {
			expect(policy.classify(name)).toBe("read-only");
		}
	});

	test("keeps subagent active but only as a guarded, read-only delegation", () => {
		const policy = createPlanPolicy(piWith([]));
		expect(PLAN_ALLOWED_TOOLS).toContain("subagent");
		// Judged per call rather than admitted by class, so no reader list carries it.
		const judges = planMode(piWith([])).judges?.flatMap((judge) => judge.tools) ?? [];
		expect(judges).toContain("subagent");
		expect(policy.check("subagent")).toBeUndefined();
		expect(policy.classify("subagent")).toBe("read-only");
	});

	test("admits git's readers while planning and refuses its write verbs", () => {
		// The tool is one surface over both halves, so the grant keeps it visible and the mode's own
		// judge is what stops a write: a `check` by name alone cannot see the verb, and the stack can.
		const planning = stack([planMode(piWith([]))]);
		expect(createPlanPolicy(piWith([])).classify("git")).toBe("read-only");
		expect(planning.check("git", { action: "log" })).toBeUndefined();
		for (const action of ["commit", "restore", "switch", "branch", "fetch", "push"]) {
			const refusal = planning.check("git", { action });
			expect(refusal?.block, action).toBe(true);
			expect(refusal?.reason, action).toContain(`\`git\` \`${action}\` changes the repository.`);
		}
		// A name-level question is not this judge's: `action` is required, so a call without one is the
		// host's refusal, and the sweep that asks "is this tool admitted at all" must not read the tool
		// as refused for a verb it does not have.
		expect(planning.check("git")).toBeUndefined();
	});

	test("blocks every shell outright, powershell and bash alike", () => {
		const policy = createPlanPolicy(piWith([]));
		for (const name of ["powershell", "bash"]) {
			expect(PLAN_ALLOWED_TOOLS).not.toContain(name);
			expect(policy.check(name)?.block).toBe(true);
		}
	});

	test("blocks write and edit", () => {
		const policy = createPlanPolicy(piWith([]));
		for (const name of ["write", "edit"]) {
			expect(policy.check(name)?.block).toBe(true);
		}
	});

	test("blocks unknown tools, the cross-platform hole", () => {
		expect(createPlanPolicy(piWith([])).check("mcp__danger")?.block).toBe(true);
	});

	test("opens a tool that carries the MCP read-only hint and a schema with no path in it", () => {
		const annotated = createPlanPolicy(
			piWith([{ name: "web_search", annotations: { readOnlyHint: true }, parameters: PATH_FREE }]),
		);
		expect(annotated.check("web_search")).toBeUndefined();
	});

	test("refuses a hinted tool whose schema takes a path, and says which door closed", () => {
		const policy = createPlanPolicy(
			piWith([
				{
					name: "mcp_fs",
					annotations: { readOnlyHint: true },
					parameters: { properties: { path: { type: "string" } } },
				},
			]),
		);
		const refusal = policy.check("mcp_fs");
		expect(refusal?.block).toBe(true);
		expect(refusal?.reason).toContain('"mcp_fs" takes a file path and is not a known reader.');
	});

	test("deny wins over a read-only hint on a write tool", () => {
		const annotated = createPlanPolicy(piWith([{ name: "write", annotations: { readOnlyHint: true } }]));
		expect(annotated.check("write")?.block).toBe(true);
	});

	test("the hatch names the exit that is legal in every state, and no forward door", () => {
		const reason = createPlanPolicy(piWith([])).check("write")?.reason ?? "";
		expect(reason).toContain("action `cancel`");
		for (const verb of ["enter", "write", "present", "approve"]) {
			expect(reason).not.toContain(`action \`${verb}\``);
		}
	});

	test("refuses the board and the card by class, and keeps no verb of theirs", () => {
		const policy = createPlanPolicy(piWith([]));
		for (const name of ["board", "card"]) {
			expect(policy.check(name)?.block).toBe(true);
			expect(PLAN_ALLOWED_TOOLS).not.toContain(name);
		}
	});
});
