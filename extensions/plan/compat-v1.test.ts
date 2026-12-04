/**
 * A plan the store already holds, in the format this build used to write.
 *
 * The migration is lazy on purpose: a schema-1 plan has to go on reading, listing, reviewing,
 * approving and closing exactly as it did, because the store is shared by every worktree and two
 * machines and holds plans nobody will open again. Only a *refinement* rewrites one, and that is
 * where its promise block becomes sections.
 *
 * The last case is the seam worth pinning: approving a v1 file stamps the v1 promise hash (so the
 * file keeps meaning what its approval says), and the write after that upgrades it and clears the
 * stamp — a person re-signs the document, not the block it used to have.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { useEnv } from "../../test/helpers/env.ts";
import { makePlanPi, planCtx, planEnter, planExec } from "../../test/helpers/fixtures/plan.ts";
import { callTool } from "../../test/helpers/tools.ts";
import { readPlanDocument } from "./doc/projections.ts";
import { readLedger } from "./ledger.ts";
import { createPlanPolicy } from "./policy.ts";
import { RECORD_VERSION } from "./record.ts";
import { planReview, renderReview } from "../../test/helpers/plan-view.ts";
import { createPlanRuntime, PLAN_TOOL } from "./runtime.ts";
import { registerTools } from "./tools.ts";

const AGENT = mkdtempSync(join(tmpdir(), "pi-plan-compat-agent-"));
const root = realpathSync.native(mkdtempSync(join(tmpdir(), "pi-plan-compat-")));
const scoped = useEnv({ PI_CODING_AGENT_DIR: AGENT });

afterAll(() => {
	scoped.restore();
	rmSync(AGENT, { recursive: true, force: true });
	rmSync(root, { recursive: true, force: true });
});

/** A schema-1 plan file: the promise block this build used to write, then its body. */
const V1 = [
	"---",
	`plan: ${RECORD_VERSION}`,
	'outcome: "The store reaps in one pass."',
	"checks:",
	'  - claim: "the 20 removed are named"',
	"    run: bun test prune.test.ts",
	'  - claim: "nothing else changes"',
	"not_doing:",
	'  - "not changing the default"',
	"alternatives:",
	'  - chose: "a count bound"',
	'    over: "a byte bound"',
	'    because: "bytes cannot be measured"',
	"revision: 3",
	"deviations:",
	"  []",
	"comments:",
	"  []",
	"---",
	"",
	"# Bound the store",
	"",
	"## Steps",
	"",
	"- [ ] Split the sweep's bound",
].join("\n");

/** The tool over a repository whose store already holds a schema-1 plan. */
function harness() {
	const fake = makePlanPi({ active: ["read", PLAN_TOOL, "todo"], allTools: [], exec: planExec(root) });
	const runtime = createPlanRuntime(fake.pi, createPlanPolicy(fake.pi));
	registerTools(fake.pi, runtime);
	return { runtime, plan: fake.tools.get(PLAN_TOOL) };
}

/**
 * Write a schema-1 plan into the store, as a session of an older build left it.
 *
 * Through the store's own placement rather than a hand-built path: the directory is derived from
 * the repository's git identity, and a test that names it twice will one day name it wrong.
 */
async function stored(runtime: {
	plans: { write: (cwd: string, input: { title: string; content: string }) => Promise<{ path: string }> };
}): Promise<string> {
	const file = await runtime.plans.write(root, { title: "Bound the store", content: V1 });
	return file.path;
}

describe("a schema-1 plan the store already holds", () => {
	test("still reads as a document, with the promise its block words", () => {
		const read = readPlanDocument(V1);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.schema).toBe(1);
		expect(read.document.promise.outcome).toBe("The store reaps in one pass.");
		expect(read.document.promise.checks).toHaveLength(2);
		expect(read.document.steps.map((step) => step.content)).toEqual(["Split the sweep's bound"]);
	});

	test("is listed by the store, which is what a card records it by", async () => {
		const { runtime } = harness();
		await stored(runtime);
		const listed = await runtime.plans.index(root);
		expect(listed.some((plan) => plan.title === "Bound the store")).toBe(true);
	});

	test("draws in the review, promise first and steps under it", () => {
		const { component } = planReview(V1);
		const drawn = renderReview(component, 80).join("\n");
		expect(drawn).toContain("The store reaps in one pass.");
		expect(drawn).toContain("the 20 removed are named");
		expect(drawn).toContain("NOT DOING");
	});

	test("approves with the promise hash its block carries, and stays schema 1", async () => {
		const { runtime, plan } = harness();
		const path = await stored(runtime);
		await planEnter(plan, runtime, root);
		const ctx = planCtx({ select: "approve", cwd: root }).ctx;
		const approved = await callTool(plan, { action: "exit", plan_path: path }, ctx);
		expect((approved.details as { approved?: boolean }).approved).toBe(true);

		const text = readFileSync(path, "utf-8");
		expect(text.startsWith("---\n")).toBe(true);
		const read = readPlanDocument(text);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.schema).toBe(1);
		expect(read.document.approved?.promises).toHaveLength(7);
	});

	test("closes into its deviations, as a v1 close always did", async () => {
		const { runtime, plan } = harness();
		const path = await stored(runtime);
		await planEnter(plan, runtime, root);
		await callTool(plan, { action: "exit", plan_path: path }, planCtx({ select: "approve", cwd: root }).ctx);
		const closed = await callTool(plan, { action: "exit", plan_path: path }, planCtx({ confirm: true, cwd: root }).ctx);
		expect((closed.details as { closed?: boolean }).closed).toBe(true);
		expect(readFileSync(path, "utf-8")).toContain("deviations:");
	});

	test("becomes schema 2 on its next refinement, and the v1 stamp does not travel", async () => {
		const { runtime, plan } = harness();
		const path = await stored(runtime);
		await planEnter(plan, runtime, root);
		await callTool(plan, { action: "exit", plan_path: path }, planCtx({ select: "approve", cwd: root }).ctx);

		// Approval ended plan mode; a refinement is written from inside it again.
		await planEnter(plan, runtime, root);
		const refined = await callTool(
			plan,
			{
				action: "write",
				title: "Bound the store",
				plan_path: path,
				content: [
					"# Bound the store",
					"",
					"## Outcome",
					"The store reaps in one pass.",
					"",
					"## Context",
					"The store grew past its bound.",
					"",
					"## Approach",
					"",
					"- [ ] Split the sweep's bound",
					"",
					"## Verification",
					"",
					"- [ ] The 20 removed are named — run: `bun test prune.test.ts`",
					"",
					"## Not doing",
					"",
					"- Not changing the default",
				].join("\n"),
			},
			planCtx({ cwd: root }).ctx,
		);
		expect(refined.isError).toBeUndefined();

		const text = readFileSync(path, "utf-8");
		const ledger = readLedger(text);
		expect(ledger.ok).toBe(true);
		if (!ledger.ok) return;
		expect(ledger.ledger.schema).toBe(2);
		expect(ledger.ledger.revision).toBe(4);
		expect(ledger.ledger.approved).toBeUndefined();
		expect(text).not.toContain('"promises"');
	});
});
