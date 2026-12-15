/**
 * The claim tick: a claim's own `-- run:` command ticks it once it has run.
 *
 * Two handlers, because `tool_execution_end` carries the result and not the args — the command is
 * recorded at the start by call id and judged at the end. The session's own last plan only: a store
 * walk per command would be a hundred reads for one box.
 *
 * What the tick means is narrowed on purpose: the evidence the plan named was run, which is what
 * the `-- run:` line asserts — never that the claim holds, which no parser can know. A `-- judged`
 * claim has no command and stays a person's act.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import { BASH_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { tempDir, useEnv } from "../../../../test/helpers/env.ts";
import { emitCollect as emit } from "../../../../test/helpers/fakes.ts";
import {
	fixedPlanDate,
	makePlanPi,
	planAct,
	planCtx,
	planDeferred,
	planExec,
	planRepoPi,
	stateEntry,
} from "../../../../test/helpers/fixtures/plan.ts";
import planMode from "./index.ts";
import { createPlanStore } from "./plans.ts";
import { PLAN_TOOL } from "./runtime.ts";

/** One agent directory for the store these cases write. */
const AGENT = tempDir("pi-plan-claim-agent-");
afterAll(() => {
	rmSync(AGENT, { recursive: true, force: true });
});

/** A body the composer accepts, whose one claim names a command. */
const BODY = [
	"# Tick a claim",
	"## Goal",
	"A claim's own command ticks it once it has run.",
	"## Context",
	"Nothing wrote that box before.",
	"",
	"— files: ~ `extensions/plan/index.ts`",
	"## Contracts",
	"",
	"— none: no interface moves in this plan",
	"",
	"",
	"- Nothing else",
	"## Changes",
	"### The tick",
	"— list: one handler, and no other change",
	"",
	"- One handler on a successful run",
	"## Risks",
	"- A command that passes while proving nothing still ticks — guard: the claim names its command",
	"## Verification",
	"— keeps: the area is green → still green",
	"",
	"- [ ] The area is green — run: `bun test extensions/plan/`",
	"## Steps",
	"",
	"- Wire the handler — gate: judged",
	"## Files",
	"- ~ `extensions/plan/index.ts`",
	"",
].join("\n");

/** A started session holding an approved plan, and the path the tool wrote. */
async function claimPlan(root: string) {
	const fakePi = makePlanPi({ active: ["read", BASH_TOOL, PLAN_TOOL], exec: planExec(root) });
	planMode(fakePi.pi);
	const { ctx } = planCtx({ branch: [stateEntry(true)], cwd: root });
	await emit(fakePi.pi, "session_start", { reason: "startup" }, ctx);
	const tool = fakePi.tools.get(PLAN_TOOL);
	if (tool === undefined) throw new Error("plan tool not registered");
	const written = await planAct(tool, "write", { title: "Tick a claim", body: BODY }, ctx);
	const path = (written.details as { path?: string } | undefined)?.path;
	if (path === undefined) throw new Error(`write refused: ${JSON.stringify(written)}`);
	// The runtime reads "the plan this branch last wrote" from the branch, so the write result has to
	// be there — a direct tool call does not publish one. A tree hop then re-reads it.
	ctx.sessionManager.getBranch().push({
		type: "message",
		message: { role: "toolResult", toolName: PLAN_TOOL, details: { action: "write", path } },
	} as never);
	await emit(fakePi.pi, "session_tree", {}, ctx);
	const store = createPlanStore(planRepoPi(root), { now: () => fixedPlanDate(), deferred: planDeferred() });
	await store.setApproval(root, path, "2026-12-06T03:00:00.000Z");
	// An approval ends plan mode, and the tick is a write: a planning turn never ticks. The state is
	// the branch's, so turning it off is one entry and a hop, as `/resume` would read it.
	(ctx.sessionManager.getBranch() as unknown[]).push(stateEntry(false));
	await emit(fakePi.pi, "session_tree", {}, ctx);
	return { fakePi, ctx, path };
}

/** One bash call, from the ask to its result. */
async function bash(ctx: unknown, fakePi: ReturnType<typeof makePlanPi>, command: string, isError = false) {
	await emit(
		fakePi.pi,
		"tool_execution_start",
		{ toolCallId: "1", toolName: BASH_TOOL, args: { command } },
		ctx as never,
	);
	await emit(
		fakePi.pi,
		"tool_execution_end",
		{ toolCallId: "1", toolName: BASH_TOOL, isError, result: {} },
		ctx as never,
	);
}

describe("a claim's own command", () => {
	test("ticks the claim when it runs, and leaves the signed words alone", async () => {
		const root = tempDir("pi-plan-claim-");
		const scoped = useEnv({ PI_CODING_AGENT_DIR: AGENT });
		try {
			const { fakePi, ctx, path } = await claimPlan(root);

			await bash(ctx, fakePi, "bun test extensions/plan/");

			const text = readFileSync(path, "utf-8");
			expect(text).toContain("- [x] The area is green");
			expect(text).toContain("## Goal");
		} finally {
			scoped.restore();
		}
	});

	test("leaves it alone when the run failed, and when another command ran", async () => {
		const root = tempDir("pi-plan-claim-");
		const scoped = useEnv({ PI_CODING_AGENT_DIR: AGENT });
		try {
			const { fakePi, ctx, path } = await claimPlan(root);

			await bash(ctx, fakePi, "bun test extensions/plan/", true);
			await bash(ctx, fakePi, "bun run check");
			await bash(ctx, fakePi, "bun test");

			expect(readFileSync(path, "utf-8")).not.toContain("- [x]");
		} finally {
			scoped.restore();
		}
	});
});
