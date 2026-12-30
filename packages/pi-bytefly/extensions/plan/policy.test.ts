/**
 * Plan mode's three tiers, one call at a time.
 *
 * The record answers per call, so every case here names a call and the tier it earns: a reader runs, a
 * cheap-to-regret write asks once, and a write to the tree is refused. The frozen sentences are the ones
 * a refusal and a dialog actually read, so a wording change is a failing case rather than a surprise.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ToolAnnotations, ToolLoadout } from "@earendil-works/pi-coding-agent";
import type { PolicyContribution } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { isReadAction, type Verbs } from "@gavin-hu/pi-bytefly/lib/host/policy/verbs.ts";
import { CODEMODE_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { BLOCKED_GUIDANCE, createPlanPolicy, hiddenToolError, PLAN_REFUSAL_PREFIX } from "./policy.ts";

/** A host with the tools a mode resolves: none, unless a case names some. */
const piWith = (tools: Array<{ name: string; annotations?: ToolAnnotations; parameters?: unknown }>) =>
	({ getAllTools: () => tools }) as unknown as ExtensionAPI;

/** The `subagent` registration that declares the pin, which is the one plan mode can admit. */
const SUBAGENT = { name: "subagent", parameters: { type: "object", properties: { readOnly: { type: "boolean" } } } };

/** The facet contributions the loaded packs answer with; base alone names none of these tools. */
const CARD_TABLE: Verbs<string> = {
	tool: "card",
	subject: "the card",
	actions: ["list", "show", "add", "take", "land", "present"],
	kind: { list: "read", show: "read", add: "write", take: "write", land: "write", present: "write" },
	effect: { list: "state", show: "state", add: "state", take: "state", land: "work", present: "depends" },
	docs: { list: "", show: "", add: "", take: "", land: "", present: "" },
	fields: { list: [], show: [], add: [], take: [], land: [], present: [] },
};

const TEAM_TABLE: Verbs<string> = {
	tool: "team",
	subject: "the round",
	actions: ["status", "send"],
	kind: { status: "read", send: "write" },
	effect: { status: "state", send: "state" },
	docs: { status: "", send: "" },
	fields: { status: [], send: [] },
};

const FACET_CONTRIBUTIONS: readonly PolicyContribution[] = [
	{
		effects: {
			card: { class: "record", byAction: (raw) => (isReadAction(CARD_TABLE, raw) ? "none" : "record") },
			team: { class: "record", byAction: (raw) => (isReadAction(TEAM_TABLE, raw) ? "none" : "record") },
			code_review: { class: "session" },
		},
		verbs: [CARD_TABLE, TEAM_TABLE],
		planRules: [
			{
				tool: "code_review",
				tier: "deny",
				clause: "`code_review` serves a review page that writes only this session's state.",
			},
		],
	},
];

const plan = () => createPlanPolicy(piWith([SUBAGENT]), FACET_CONTRIBUTIONS);
const basePlan = () => createPlanPolicy(piWith([SUBAGENT]));

/** A schema that enumerates its properties and names no path, so a tool's own hint can open the door. */
const PATH_FREE = { type: "object", properties: { query: { type: "string" } } };

describe("base policy alone", () => {
	test("classifies only its own tools, so facet tools are refused as unknown", () => {
		for (const tool of ["card", "team", "code_review", "send_wechat"]) {
			const verdict = basePlan().verdict(tool);
			expect(verdict.tier, tool).toBe("deny");
			expect(verdict.why, tool).toContain(`"${tool}" is not classified by the policy.`);
		}
		expect(basePlan().verdict("git", { action: "log" }).tier).toBe("allow");
	});
});

describe("plan mode's tiers", () => {
	test("lets the readers and the question tool run, asks about the web readers, and refuses the trackers", () => {
		const policy = plan();
		for (const name of ["read", "grep", "find", "ls", "read_doc", "question"]) {
			expect(policy.verdict(name).tier, name).toBe("allow");
		}
		for (const name of ["todo", "goal"]) {
			const verdict = policy.verdict(name);
			expect(verdict.tier, name).toBe("deny");
			expect(verdict.why, name).toContain("approval");
		}
		expect(policy.verdict("web_search", { query: "example" }).tier).toBe("ask");
		expect(policy.verdict("web_fetch", { url: "https://example.test" }).tier).toBe("ask");
	});

	test("asks once about a codemode script and leaves every nested call to this same policy", () => {
		const policy = plan();
		const verdict = policy.verdict(CODEMODE_TOOL, { code: "return await tools.git({ action: 'log' })" });
		expect(verdict.tier).toBe("ask");
		expect(verdict.key).toBe(CODEMODE_TOOL);
		expect(verdict.why).toContain("nested calls are gated again");
		expect(policy.verdict("write").tier).toBe("deny");
		expect(policy.verdict("bash", { command: "rm -rf ." }).tier).toBe("deny");
	});

	test("answers one tool by its verbs, which is what a tier per tool could not say", () => {
		const policy = plan();
		expect(policy.verdict("git", { action: "log" }).tier).toBe("allow");
		expect(policy.verdict("git", { action: "diff" }).tier).toBe("allow");
		expect(policy.verdict("git", { action: "fetch" }).tier).toBe("ask");
		expect(policy.verdict("git", { action: "commit" }).tier).toBe("deny");
		// The card and team tools were refused whole by their class until this: their reads are reads.
		expect(policy.verdict("card", { action: "list" }).tier).toBe("allow");
		expect(policy.verdict("team", { action: "status" }).tier).toBe("allow");
		expect(policy.verdict("card", { action: "add" }).tier).toBe("ask");
		expect(policy.verdict("card", { action: "show", id: "1" }).tier).toBe("allow");
		expect(policy.verdict("card", { action: "take", id: "1" }).tier).toBe("ask");
	});

	test("keeps a named remote under the verb's own tier", () => {
		const policy = plan();
		expect(policy.verdict("git", { action: "fetch", remote: "upstream" }).tier).toBe("ask");
		expect(policy.verdict("git", { action: "push", remote: "upstream" }).tier).toBe("deny");
	});

	test("asks about a session write, files the answer under the call's key, and reads the list aloud", () => {
		const verdict = plan().verdict("memory", { action: "add", note: "x" });
		expect(verdict.tier).toBe("ask");
		expect(verdict.key).toBe("memory:add");
		expect(verdict.why).toContain("memory");
		expect(plan().verdict("memory", { action: "list" }).tier).toBe("allow");
	});

	test("asks about a request leaving for a third party, and keys the answer to the tool", () => {
		const policy = plan();
		const post = policy.verdict("web_fetch", { url: "https://example.test", method: "POST", body: "{}" });
		expect(post.tier).toBe("ask");
		expect(post.key).toBe("web_fetch");
		expect(policy.verdict("web_fetch", { url: "https://example.test", method: "GET" }).tier).toBe("ask");
	});

	test("keeps the plan's own verbs, so saving and signing the plan never asks", () => {
		for (const action of ["write", "present", "approve", "exit", "enter"]) {
			expect(plan().verdict("plan", { action }).tier, action).toBe("allow");
		}
	});

	test("admits a delegation only after pinning it read-only", () => {
		const policy = plan();
		const call: Record<string, unknown> = { task: "explore" };
		expect(policy.verdict("subagent", call).tier).toBe("allow");
		expect(call.readOnly, "the pin is written into the call that runs").toBe(true);
		// An explicit writing child is overwritten rather than trusted.
		expect(policy.verdict("subagent", { readOnly: false }).tier).toBe("allow");
	});

	test("refuses a delegation whose tool cannot honour the pin", () => {
		const policy = createPlanPolicy(piWith([{ name: "subagent", parameters: { type: "object", properties: {} } }]));
		const verdict = policy.verdict("subagent", { task: "explore" });
		expect(verdict.tier).toBe("deny");
		expect(verdict.why).toContain("does not support read-only delegation");
	});
});

describe("with the facet contributions loaded", () => {
	test("keeps card, team and code_review's verdicts as they were", () => {
		expect(plan().verdict("card", { action: "list" }).tier).toBe("allow");
		expect(plan().verdict("card", { action: "add" }).tier).toBe("ask");
		expect(plan().verdict("team", { action: "status" }).tier).toBe("allow");
		expect(plan().verdict("team", { action: "send" }).tier).toBe("ask");
		const review = plan().verdict("code_review", { action: "open" });
		expect(review.tier).toBe("deny");
		expect(review.why).toContain("`code_review` serves a review page that writes only this session's state.");
	});
});

describe("the records plan mode refuses", () => {
	test("refuses every shell outright, powershell and bash alike", () => {
		const policy = plan();
		for (const name of ["powershell", "bash", "job"]) {
			expect(policy.verdict(name).tier, name).toBe("deny");
			expect(policy.allows(name), name).toBe(false);
		}
	});

	test("refuses the two tools that write the tree", () => {
		for (const name of ["write", "edit", "worktree"]) expect(plan().verdict(name).tier, name).toBe("deny");
	});

	test("refuses a git writer with the verb it names", () => {
		for (const action of ["add", "commit", "restore", "switch", "branch", "push"]) {
			const verdict = plan().verdict("git", { action });
			expect(verdict.tier, action).toBe("deny");
			expect(verdict.why, action).toContain(`\`git\` \`${action}\` changes the repository.`);
		}
	});

	test("refuses a verb that runs a command in a tree, whatever its class says", () => {
		// The card's `land` is `record` class, and its class would have asked: the work guard refuses it
		// first, which is what makes "an ask never starts a process" structural rather than a promise.
		const verdict = plan().verdict("card", { action: "land", id: "1" });
		expect(verdict.tier).toBe("deny");
		expect(verdict.why).toContain("`card` `land` runs a command in the working tree.");
		// The presentation that only writes shared records is not work, and asks.
		expect(plan().verdict("card", { action: "present", id: "1", sign: "approve" }).tier).toBe("ask");
	});
});

describe("the gap and the door", () => {
	test("asks about a hinted tool whose schema takes no path, and remembers nothing", () => {
		const policy = createPlanPolicy(
			piWith([{ name: "mcp__search", annotations: { readOnlyHint: true }, parameters: PATH_FREE }]),
		);
		const verdict = policy.verdict("mcp__search");
		expect(verdict.tier).toBe("ask");
		// No key: nobody has said what this tool is, so one yes is all a person gives it.
		expect(verdict.key).toBeUndefined();
	});

	test("refuses a hinted tool whose schema names a path, and says which door closed", () => {
		const policy = createPlanPolicy(
			piWith([
				{
					name: "mcp__fs",
					annotations: { readOnlyHint: true },
					parameters: { type: "object", properties: { filePath: { type: "string" } } },
				},
			]),
		);
		expect(policy.verdict("mcp__fs").tier).toBe("deny");
		expect(policy.verdict("mcp__fs").why).toContain('"mcp__fs" takes a file path and is not a known reader.');
	});

	test("refuses an unclassified tool that makes no claim at all", () => {
		const verdict = plan().verdict("mcp__danger");
		expect(verdict.tier).toBe("deny");
		expect(verdict.why).toContain('"mcp__danger" is not classified by the policy.');
	});
});

describe("a direct call to a hidden tool", () => {
	const loadout = (declared: string[], registered: string[]): ToolLoadout =>
		({
			declared: declared.map((name) => ({ name })),
			registered: registered.map((name) => ({ name })),
		}) as unknown as ToolLoadout;

	test("names the plan refusal, the same sentence the call gate gives, once the mode is on", () => {
		const policy = plan();
		const answer = hiddenToolError("write", loadout(["read", "plan"], ["read", "plan", "write"]), {
			enabled: true,
			policy,
		});
		expect(answer).toBe(`${PLAN_REFUSAL_PREFIX}${policy.verdict("write").why}`);
		expect(answer).toBe(`Plan mode: "write" is not read-only. ${BLOCKED_GUIDANCE}`);
	});

	test("leaves off while the mode is off, for unknown names, declared tools and tools another owner hid", () => {
		const policy = plan();
		const registered = ["read", "plan", "write", "card"];
		expect(hiddenToolError("write", loadout(["read", "plan"], registered), { enabled: false, policy })).toBeUndefined();
		expect(hiddenToolError("nope", loadout(["read", "plan"], registered), { enabled: true, policy })).toBeUndefined();
		// A tool activated mid-turn (for example by tool_search) is declared but still missing from the turn.
		expect(
			hiddenToolError("write", loadout(["read", "plan", "write"], registered), { enabled: true, policy }),
		).toBeUndefined();
		// `read` is hidden by something other than plan mode, and `card` is merely in the ask tier.
		expect(hiddenToolError("read", loadout(["plan"], registered), { enabled: true, policy })).toBeUndefined();
		expect(hiddenToolError("card", loadout(["plan"], registered), { enabled: true, policy })).toBeUndefined();
	});
});

describe("the refusals, to the byte", () => {
	test("a class refusal is one sentence, and the hatch names the exit that is legal", () => {
		expect(plan().verdict("bash", { command: "git log" }).why).toBe(`"bash" is not read-only. ${BLOCKED_GUIDANCE}`);
		const reason = plan().verdict("write").why;
		expect(reason).toContain("action `exit`");
		// No forward door: the plan's own verbs are not a way out of a refusal.
		for (const verb of ["enter", "write", "present", "approve"]) expect(reason).not.toContain(`action \`${verb}\``);
	});

	test("names what a failed shell lacked, since that is what the reader acts on", () => {
		expect(plan().verdict("powershell").why).toContain('"powershell" is not read-only.');
	});
});
