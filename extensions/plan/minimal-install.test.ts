/**
 * The plan tool alone: a minimal install, from the first save to the second review.
 *
 * `docs/minimal-install.md` promises a session that loads this package's extensions one at a time.
 * The plan tool must work with nothing else beside it — no `board`, no `card`, no `serve`,
 * no `session-bus`, and not even `todo` or `goal` — because the promise and the ticks are its own:
 * a plan that needed a server or a teammate to be approved would break that promise.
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
import { readPlanDocument } from "./doc/projections.ts";
import { createPlanRuntime, PLAN_TOOL } from "./runtime.ts";
import { registerTools } from "./tools.ts";

/** The smallest plan a review can be held to: the eight required sections, and two steps. */
const MINIMAL = [
	"# Minimal",
	"",
	"## Goal & Non-Goals",
	"The store reaps in one pass.",
	"",
	"## Context & Reference Patterns",
	"Why now.",
	"",
	"## Data & Interface Contracts",
	"",
	"— none: no interface moves in this plan",
	"",
	"## Not doing",
	"",
	"- Not changing the default",
	"",
	"## Changes",
	"",
	"### Store",
	"— list: the change is a list of edits",
	"",
	"",
	"- the sweep removes 20 plans in one pass and leaves the rest",
	"",
	"## Edge Cases & Failure Modes",
	"",
	"- A plan at the boundary is kept — the prune suite names it",
	"",
	"## Definition of Done",
	"",
	"- [ ] The 20 removed are named — run: `bun test prune.test.ts`",
	"- [ ] Nothing else changes — judged",
	"",
	"## Approach",
	"",
	"- [ ] One",
	"- [ ] Two",
	"",
	"## File Changes",
	"",
	"- ~ `extensions/plan/prune.ts` — one pass instead of a loop",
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
	test("saves, approves and reviews again with nothing else loaded", async () => {
		const { runtime, plan } = harness();
		await enter(plan, runtime, root);
		const { ctx } = planCtx({ cwd: root });

		const saved = await callTool(plan, { action: "write", title: "Minimal", content: MINIMAL }, ctx);
		const path = (saved.details as { path: string }).path;
		expect(readPlanDocument(readFileSync(path, "utf-8")).ok).toBe(true);

		// The ask records the answer and writes nothing; the sign is the one writer of the stamp.
		const shown = await callTool(
			plan,
			{ action: "present", plan_path: path },
			planCtx({ select: "approve", cwd: root }).ctx,
		);
		expect((shown.details as { approved?: boolean }).approved).toBe(true);
		const approved = await callTool(plan, { action: "approve", plan_path: path }, planCtx({ cwd: root }).ctx);
		expect((approved.details as { approved?: boolean }).approved).toBe(true);
		const approved2 = readPlanDocument(readFileSync(path, "utf-8"));
		if (!approved2.ok) throw new Error(approved2.error.message);
		// One digest per signed section, each seven hex characters.
		const signed = Object.values(approved2.document.approved?.sections ?? {});
		expect(signed.length).toBeGreaterThan(0);
		for (const digest of signed) expect(digest).toHaveLength(7);

		// A second review of the same file asks again and writes nothing: there is no close to
		// run, no todo list to seed, and the ledger keeps the one approval it was given.
		await enter(plan, runtime, root);
		const { ctx: again, toolCalls } = planCtx({ select: "keep", confirm: true, cwd: root });
		const reviewed = await callTool(plan, { action: "present", plan_path: path }, again);
		expect((reviewed.details as { approved?: boolean }).approved).toBe(false);
		expect(toolCalls).toEqual([]);
		const reviewed2 = readPlanDocument(readFileSync(path, "utf-8"));
		if (!reviewed2.ok) throw new Error(reviewed2.error.message);
		expect(reviewed2.document.approved).toEqual(approved2.document.approved);
	});

	test("a plan is one markdown file in the store, which is what a card records", async () => {
		const { runtime, plan } = harness();
		await enter(plan, runtime, root);
		const saved = await callTool(
			plan,
			{ action: "write", title: "Minimal", content: MINIMAL },
			planCtx({ cwd: root }).ctx,
		);
		const path = (saved.details as { path: string }).path;

		// A card records a plan by name, and `lib/shared/workflow/artifact.ts` only asks for a markdown
		// file in the store: both hold while the record is the document plus its ledger.
		expect(path.endsWith(".md")).toBe(true);
		const text = readFileSync(path, "utf-8");
		expect(text.startsWith("# ")).toBe(true);
		expect(text).toContain("## Approach");
		expect(text).toContain("__PLAN_LEDGER__");
	});
});

/** The suite's own cleanup: the agent directory and the fake repository. */
process.on("exit", () => {
	scoped.restore();
	rmSync(AGENT, { recursive: true, force: true });
	rmSync(root, { recursive: true, force: true });
});
