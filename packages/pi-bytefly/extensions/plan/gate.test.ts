/**
 * Plan mode's per-call tool gate: which tools stay active, which calls are refused, and the one
 * sanctioned writer.
 *
 * Every case drives the extension's `tool_call` hook through the shared fake runtime and the
 * shared started pi, so the suite proves the policy as the model meets it — a blocked call, its
 * reason, or an input it rewrote — rather than the policy module's own table.
 */

import { describe, expect, test } from "bun:test";
import { GIT_TOOL, SUBAGENT_READ_ONLY_PARAM } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { emitCollect as emit } from "../../../../test/helpers/fakes.ts";
import { enabledPlanPi, makePlanPi, planCtx, stateEntry } from "../../../../test/helpers/fixtures/plan.ts";
import planMode from "./index.ts";
import { PLAN_TOOL } from "./runtime.ts";

describe("plan-mode tool guard", () => {
	test("blocks write and edit while enabled", async () => {
		const { fakePi } = await enabledPlanPi();
		const { ctx } = planCtx();

		const [write] = await emit(fakePi.pi, "tool_call", { toolName: "write", input: { path: "a" } }, ctx);
		const [edit] = await emit(fakePi.pi, "tool_call", { toolName: "edit", input: {} }, ctx);

		expect(write.block).toBe(true);
		expect(edit.block).toBe(true);
	});

	test("refuses every shell while enabled, and says why in the mode's own words", async () => {
		const { fakePi } = await enabledPlanPi();
		const { ctx } = planCtx();

		for (const command of ["git status", "git status && git diff --stat", "rm -rf x", "git commit -m x", ""]) {
			const [result] = await emit(fakePi.pi, "tool_call", { toolName: "bash", input: { command } }, ctx);
			expect(result.block, command).toBe(true);
			expect(result.reason).toContain("not read-only");
		}
	});

	test("keeps repository history through the git tool, which the mode activates", async () => {
		const { fakePi } = await enabledPlanPi();
		const { ctx } = planCtx();

		// The tool is registered inactive, so the active set is the proof that the mode asked for it.
		expect(fakePi.activeTools()).toContain(GIT_TOOL);
		const [result] = await emit(
			fakePi.pi,
			"tool_call",
			{ toolName: GIT_TOOL, input: { action: "diff", path: "extensions\\plan" } },
			ctx,
		);
		expect(result).toBeUndefined();
	});

	test("blocks powershell outright", async () => {
		const { fakePi } = await enabledPlanPi();
		const { ctx } = planCtx();

		// powershell is not in the policy allow list, so it is default-denied as a
		// mutating tool rather than passed to the bash-only git guard.
		const [powershell] = await emit(
			fakePi.pi,
			"tool_call",
			{ toolName: "powershell", input: { command: "Remove-Item -Recurse x" } },
			ctx,
		);

		expect(powershell.block).toBe(true);
		expect(powershell.reason).toContain("Plan mode");
		expect(powershell.reason).toContain("not read-only");
	});

	test("keeps subagent active and forces readOnly on the call", async () => {
		const { fakePi } = await enabledPlanPi();
		fakePi.pi.allTools = [
			{
				name: "subagent",
				parameters: { type: "object", properties: { [SUBAGENT_READ_ONLY_PARAM]: { type: "boolean" } } },
				sourceInfo: { path: "/pkg/extensions/subagent/index.ts" },
			},
		];
		const { ctx } = planCtx();

		expect(fakePi.activeTools()).toContain("subagent");
		const input = { agent: "explorer", task: "map the module", readOnly: false };
		const [result] = await emit(fakePi.pi, "tool_call", { toolName: "subagent", input }, ctx);

		expect(result).toBeUndefined();
		expect(input.readOnly).toBe(true);
	});

	test("keeps the collection and the card active, and answers them call by call", async () => {
		// A session that had the board before it started planning: the filter keeps the tools it may
		// expose, so this is the set the model actually sees. The two tools were removed whole while the
		// record answered by class; per call, their reads are reads and their writes are the board's.
		const fakePi = makePlanPi({ active: ["read", "card", "team", "write"] });
		planMode(fakePi.pi);
		const { ctx } = planCtx({ branch: [stateEntry(true)] });
		await emit(fakePi.pi, "session_start", { reason: "startup" }, ctx);

		expect(fakePi.activeTools()).toContain("card");
		expect(fakePi.activeTools()).toContain("team");
		expect(fakePi.activeTools()).not.toContain("write");

		// A read runs, and says nothing.
		const [read] = await emit(fakePi.pi, "tool_call", { toolName: "card", input: { action: "list" } }, ctx);
		expect(read).toBeUndefined();

		// A write asks. This fake context's dialog is dismissed, and a dismissed dialog is a no: the
		// refusal names the question and tells the model not to retry. The no-UI path is `ask.test.ts`'s.
		const [write] = await emit(fakePi.pi, "tool_call", { toolName: "card", input: { action: "note", id: "1" } }, ctx);
		expect(write.block).toBe(true);
		expect(write.reason).toContain("Plan mode");
		expect(write.reason).toContain("`card` writes the shared board.");
		expect(write.reason).toContain("Do not retry");
	});

	test("refuses a subagent that does not declare readOnly", async () => {
		const { fakePi } = await enabledPlanPi();
		fakePi.pi.allTools = [{ name: "subagent", parameters: { type: "object", properties: {} } }];
		const { ctx } = planCtx();

		const [result] = await emit(fakePi.pi, "tool_call", { toolName: "subagent", input: {} }, ctx);

		expect(result.block).toBe(true);
		expect(result.reason).toContain("read-only delegation");
	});

	test("allows structured readers and the plan tracker", async () => {
		const { fakePi } = await enabledPlanPi();
		const { ctx } = planCtx();

		for (const toolName of ["read", "grep", "find", "ls", "read_doc", "todo", "goal"]) {
			const [result] = await emit(fakePi.pi, "tool_call", { toolName, input: {} }, ctx);
			expect(result).toBeUndefined();
		}
	});

	test("allows the plan tool but not a same-named one from elsewhere", async () => {
		const { fakePi } = await enabledPlanPi();
		const { ctx } = planCtx();

		const [allowed] = await emit(fakePi.pi, "tool_call", { toolName: PLAN_TOOL, input: {} }, ctx);
		expect(allowed).toBeUndefined();

		// The exemption is identity-checked, so an impostor staying blocked is what keeps
		// plan mode's one sanctioned writer this extension's own.
		fakePi.pi.allTools = [{ name: PLAN_TOOL, sourceInfo: { path: "/other/index.ts" } }];
		const [blocked] = await emit(fakePi.pi, "tool_call", { toolName: PLAN_TOOL, input: {} }, ctx);
		expect(blocked.block).toBe(true);
	});

	test("allows a tool that carries the read-only hint", async () => {
		const { fakePi } = await enabledPlanPi();
		fakePi.pi.allTools = [
			{
				name: "web_search",
				annotations: { readOnlyHint: true },
				parameters: { type: "object", properties: { query: { type: "string" } } },
			},
		];
		const { ctx } = planCtx();

		const [result] = await emit(fakePi.pi, "tool_call", { toolName: "web_search", input: { query: "x" } }, ctx);

		expect(result).toBeUndefined();
	});

	test("blocks a read-only-hinted tool that takes a file path", async () => {
		const { fakePi } = await enabledPlanPi();
		fakePi.pi.allTools = [
			{
				name: "mcp_fs",
				annotations: { readOnlyHint: true },
				parameters: { type: "object", properties: { path: { type: "string" } } },
			},
		];
		const { ctx } = planCtx();

		const [result] = await emit(fakePi.pi, "tool_call", { toolName: "mcp_fs", input: { path: "secrets.txt" } }, ctx);

		expect(result.block).toBe(true);
		expect(result.reason).toContain("takes a file path");
	});

	test("blocks a read-only-hinted tool whose schema does not enumerate its properties", async () => {
		const { fakePi } = await enabledPlanPi();
		fakePi.pi.allTools = [{ name: "mcp_loose", annotations: { readOnlyHint: true } }];
		const { ctx } = planCtx();

		const [result] = await emit(fakePi.pi, "tool_call", { toolName: "mcp_loose", input: {} }, ctx);

		expect(result.block).toBe(true);
		expect(result.reason).toContain("takes a file path");
	});

	test("admits a read-only git call that names a path, which a grant carries rather than a hint", async () => {
		// The path backstop refused this: `git` takes a path and was not on the reader list, so the
		// schema is the question now — `git` is `none`-class, and a grant admits it whatever it takes.
		const { fakePi } = await enabledPlanPi();
		const { ctx } = planCtx();

		const [result] = await emit(
			fakePi.pi,
			"tool_call",
			{ toolName: GIT_TOOL, input: { action: "log", path: "src/index.ts" } },
			ctx,
		);

		expect(result).toBeUndefined();
	});

	test("allows a known reader that takes a file path", async () => {
		const { fakePi } = await enabledPlanPi();
		const { ctx } = planCtx();

		for (const toolName of ["read", "read_doc"]) {
			const [result] = await emit(fakePi.pi, "tool_call", { toolName, input: { path: "src/index.ts" } }, ctx);
			expect(result).toBeUndefined();
		}
	});

	test("does not block anything once plan mode is off", async () => {
		const fakePi = makePlanPi({ active: ["read", "bash", "write", "edit", PLAN_TOOL] });
		planMode(fakePi.pi);
		const { ctx } = planCtx();
		await emit(fakePi.pi, "session_start", { reason: "startup" }, ctx);

		const [write] = await emit(fakePi.pi, "tool_call", { toolName: "write", input: {} }, ctx);
		const [bash] = await emit(fakePi.pi, "tool_call", { toolName: "bash", input: { command: "rm -rf x" } }, ctx);

		expect(write).toBeUndefined();
		expect(bash).toBeUndefined();
	});
});
