/**
 * The plan tool alone: a minimal install, from the first save to the close.
 *
 * `docs/minimal-install.md` promises a session that loads this package's extensions one at a time.
 * The plan tool must work with nothing else beside it — no `board`, no `card`, no `serve`, no
 * `session-bus`, and not even `todo` or `goal` — because the promise, the ticks and the close are
 * its own: a plan that needed a server or a teammate to be approved would break that promise.
 *
 * What approval does without those tools is part of the proof: it reports the list it could not
 * write rather than failing, and the file keeps the stream of truth it always had.
 */

import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { useEnv } from "../../test/helpers/env.ts";
import { makePlanPi, planCtx, planEnter as enter, planExec } from "../../test/helpers/fixtures/plan.ts";
import { callTool } from "../../test/helpers/tools.ts";
import { createPlanPolicy } from "./policy.ts";
import { closeRead } from "./close.ts";
import { parseRecord } from "./record.ts";
import { createPlanRuntime, PLAN_TOOL } from "./runtime.ts";
import { registerTools } from "./tools.ts";

/** One agent directory for this suite: a minimal install still keeps its plans somewhere. */
const AGENT = mkdtempSync(join(tmpdir(), "pi-plan-minimal-agent-"));
const root = realpathSync.native(mkdtempSync(join(tmpdir(), "pi-plan-minimal-")));
const scoped = useEnv({ PI_CODING_AGENT_DIR: AGENT });

/** The plan tool registered alone: no goal, no todo, no board, no server. */
function harness() {
	const fake = makePlanPi({ active: ["read", PLAN_TOOL], allTools: [], exec: planExec(root) });
	const runtime = createPlanRuntime(fake.pi, createPlanPolicy(fake.pi));
	registerTools(fake.pi, runtime);
	return { runtime, plan: fake.tools.get(PLAN_TOOL) };
}

describe("a minimal install", () => {
	test("saves, approves, ticks and closes with nothing else loaded", async () => {
		const { runtime, plan } = harness();
		await enter(plan, runtime, root);
		const { ctx } = planCtx({ cwd: root });

		const saved = await callTool(
			plan,
			{
				action: "write",
				title: "Minimal",
				content: "## Steps\n- [ ] One\n- [ ] Two",
				outcome: "The store reaps in one pass.",
				checks: [
					{ claim: "the 20 removed are named", run: "bun test prune.test.ts" },
					{ claim: "nothing else changes" },
				],
				not_doing: ["not changing the default"],
			},
			ctx,
		);
		const path = (saved.details as { path: string }).path;
		expect(parseRecord(readFileSync(path, "utf-8")).ok).toBe(true);

		// Approval with no `todo` and no `goal` registered: the file is approved, and the list it
		// could not write is said out loud rather than becoming an error.
		const approved = await callTool(
			plan,
			{ action: "exit", plan_path: path },
			planCtx({ select: "approve", cwd: root }).ctx,
		);
		expect((approved.details as { approved?: boolean }).approved).toBe(true);
		const record = parseRecord(readFileSync(path, "utf-8"));
		if (!record.ok) throw new Error(record.error.message);
		expect(record.record.approved?.promises).toHaveLength(7);

		// A tick is the file's own: no todo item exists to mirror it into.
		const ticked = await callTool(
			plan,
			{ action: "steps", plan_path: path, updates: [{ step: 1, status: "completed", expected: "One" }] },
			planCtx({ cwd: root }).ctx,
		);
		expect(ticked.isError).toBeUndefined();
		expect(readFileSync(path, "utf-8")).toContain("- [x] One");

		// The close, with the checks the approval promised.
		const closing = planCtx({ confirm: true, cwd: root });
		const closed = await callTool(plan, { action: "exit", plan_path: path }, closing.ctx);
		expect((closed.details as { closed?: boolean }).closed).toBe(true);
		expect(closed.content[0]?.text).toContain("All 2 checks are marked proven.");
		expect(closeRead(record.record).runnable).toBe(1);
	});

	test("a plan is one markdown file in the store, which is what a card records", async () => {
		const { runtime, plan } = harness();
		await enter(plan, runtime, root);
		const saved = await callTool(
			plan,
			{ action: "write", title: "One file", content: "## Steps\n- [ ] One", outcome: "One file holds it." },
			planCtx({ cwd: root }).ctx,
		);
		const path = (saved.details as { path: string }).path;

		// A card records a plan by name, and `lib/workflow/artifact.ts` only asks for a markdown
		// file in the store: both hold while the record is a block over a body.
		expect(path.endsWith(".md")).toBe(true);
		const text = readFileSync(path, "utf-8");
		expect(text.startsWith("---\n")).toBe(true);
		expect(text).toContain("## Steps");
	});
});

/** The suite's own cleanup: the agent directory and the fake repository. */
process.on("exit", () => {
	scoped.restore();
	rmSync(AGENT, { recursive: true, force: true });
	rmSync(root, { recursive: true, force: true });
});
