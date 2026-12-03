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
import { readPlanDocument } from "./document.ts";
import { extractChecks } from "./verification.ts";
import { createPlanRuntime, PLAN_TOOL } from "./runtime.ts";
import { registerTools } from "./tools.ts";

/** The smallest plan a review can be held to: the five required sections, and two steps. */
const MINIMAL = [
	"# Minimal",
	"",
	"## Outcome",
	"The store reaps in one pass.",
	"",
	"## Context",
	"Why now.",
	"",
	"## Approach",
	"",
	"- [ ] One",
	"- [ ] Two",
	"",
	"## Verification",
	"",
	"- [ ] The 20 removed are named — run: `bun test prune.test.ts`",
	"- [ ] Nothing else changes — judged",
	"",
	"## Not doing",
	"",
	"- Not changing the default",
].join("\n");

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

		const saved = await callTool(plan, { action: "write", title: "Minimal", content: MINIMAL }, ctx);
		const path = (saved.details as { path: string }).path;
		expect(readPlanDocument(readFileSync(path, "utf-8")).ok).toBe(true);

		// Approval with no `todo` and no `goal` registered: the file is approved, and the list it
		// could not write is said out loud rather than becoming an error.
		const approved = await callTool(
			plan,
			{ action: "exit", plan_path: path },
			planCtx({ select: "approve", cwd: root }).ctx,
		);
		expect((approved.details as { approved?: boolean }).approved).toBe(true);
		const approved2 = readPlanDocument(readFileSync(path, "utf-8"));
		if (!approved2.ok) throw new Error(approved2.error.message);
		// One digest per signed section, each seven hex characters.
		const signed = Object.values(approved2.document.approved?.sections ?? {});
		expect(signed.length).toBeGreaterThan(0);
		for (const digest of signed) expect(digest).toHaveLength(7);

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
		const closed2 = readPlanDocument(readFileSync(path, "utf-8"));
		if (!closed2.ok) throw new Error(closed2.error.message);
		// A schema-2 close records the answer: one check had a command, and both are proven.
		expect(extractChecks(closed2.document.body).filter((check) => check.run !== undefined)).toHaveLength(1);
		expect(closed2.document.ledger?.closed?.unproven).toEqual([]);
	});

	test("a plan is one markdown file in the store, which is what a card records", async () => {
		const { runtime, plan } = harness();
		await enter(plan, runtime, root);
		const saved = await callTool(
			plan,
			{ action: "write", title: "One file", content: MINIMAL },
			planCtx({ cwd: root }).ctx,
		);
		const path = (saved.details as { path: string }).path;

		// A card records a plan by name, and `lib/workflow/artifact.ts` only asks for a markdown
		// file in the store: both hold while the record is the document plus its ledger.
		expect(path.endsWith(".md")).toBe(true);
		const text = readFileSync(path, "utf-8");
		expect(text.startsWith("# ")).toBe(true);
		expect(text).toContain("## Approach");
		expect(text).toContain("plan-ledger");
	});
});

/** The suite's own cleanup: the agent directory and the fake repository. */
process.on("exit", () => {
	scoped.restore();
	rmSync(AGENT, { recursive: true, force: true });
	rmSync(root, { recursive: true, force: true });
});
