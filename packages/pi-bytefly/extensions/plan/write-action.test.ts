/**
 * The `write` action: the file it saves, and the writes it refuses before one exists.
 *
 * A schema-2 plan is markdown a person reads, then a ledger a machine keeps at its end, so the
 * cases here are about that shape — the sections a review cannot be held without, the promise
 * fields refused by the section that replaced them, and the revision a refinement moves. Split
 * out of `tools.test.ts` when that suite passed the size bar: a scenario that carries a plan
 * through approval, the close and the todo list stays in `tools/`.
 */

import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLAN_ENTER_ONCE } from "@gavin-hu/pi-bytefly/lib/host/mode-entry.ts";
import { GOAL_TOOL, TODO_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { shortenPath } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { fakeTheme } from "../../../../test/helpers/fakes.ts";
import { boundPlanAction } from "../../../../test/helpers/plan-tool.ts";
import {
	makePlanPi,
	planAct,
	planCtx,
	planEnter,
	planExec,
	planStoreDir,
} from "../../../../test/helpers/fixtures/plan.ts";
import { useEnv } from "../../../../test/helpers/env.ts";
import { readPlanDocument, MAX_STEP_LENGTH, MAX_STEPS } from "./doc/projections.ts";
import { sectionOrderText } from "./doc/contract.ts";
import { LEDGER_MARKER, readLedger } from "./ledger.ts";
import { MAX_PLAN_BYTES } from "./plans.ts";
import { createPlanPolicy } from "./policy.ts";
import { createPlanRuntime, PLAN_TOOL } from "./runtime.ts";
import { registerTools } from "./tools.ts";

/** One agent directory for this file: plans land outside the project. */
const AGENT = mkdtempSync(join(tmpdir(), "pi-plan-write-agent-"));
let scoped: { restore: () => void } | undefined;
let root = "";
beforeEach(() => {
	scoped = useEnv({ PI_CODING_AGENT_DIR: AGENT });
	root = realpathSync.native(mkdtempSync(join(tmpdir(), "pi-plan-write-")));
});
afterEach(() => {
	scoped?.restore();
	scoped = undefined;
	rmSync(root, { recursive: true, force: true });
});
afterAll(() => {
	rmSync(AGENT, { recursive: true, force: true });
});

/** The plan tool registered over the case's repository, with the siblings a write probes for. */
function harness() {
	const fake = makePlanPi({
		active: ["read", "bash", "write", "edit", PLAN_TOOL, "todo"],
		exec: planExec(root),
		// A normal install has `goal` registered by its sibling extension.
		allTools: [{ name: GOAL_TOOL }, { name: TODO_TOOL }],
	});
	const runtime = createPlanRuntime(fake.pi, createPlanPolicy(fake.pi));
	registerTools(fake.pi, runtime);
	return { ...fake, runtime, plan: fake.tools.get(PLAN_TOOL) };
}

/** A plan body holding every required section, with `steps` as the `## Steps` list. */
function planBody(steps: string): string {
	const gated = steps.replace(/^(\s*(?:[-*+]|\d+[.)])\s+.*)$/gm, (line) =>
		line.includes("— gate:") ? line : `${line} — gate: judged`,
	);
	return [
		"## Goal",
		"A suite past the bar moves one capability into a file of its own.",
		"",
		"— not-doing: Not touching the exit cases",
		"",
		"## Context",
		"The write action's cases grew with the tool.",
		"",
		"— files: ~ `extensions/plan/write-action.test.ts`",
		"",
		"## Contracts",
		"— none: no interface moves in this plan",
		"",
		"## Changes",
		"",
		"### Suite layout",
		"— list: two suites move and no helper changes",
		"",
		"- one suite per capability, and the helpers stay where they are",
		"",
		"## Risks",
		"",
		"- A split moves a helper twice — guard: the import sweep shows it",
		"",
		"## Verification",
		"",
		"— keeps: the write suite passes → still passes",
		"",
		"- [ ] The write suite passes — run: `bun test extensions/plan/write-action.test.ts`",
		"",
		"## Steps",
		gated,
		"",
		"## Files",
		"",
		"- ~ `extensions/plan/write-action.test.ts`",
	].join("\n");
}

/** A complete plan whose `## Steps` list holds `count` steps. */
function planOf(count: number): string {
	return planBody(Array.from({ length: count }, (_, index) => `- [ ] step ${index}`).join("\n"));
}

/** The markdown a plan file holds, without the ledger a machine keeps at its end. */
function bodyAt(path: string): string {
	const read = readPlanDocument(readFileSync(path, "utf-8"));
	if (!read.ok) throw new Error(read.error.message);
	return read.document.body;
}

/**
 * The body a write composes: the fixture's sections under the title `write` was given, which is
 * the one line a body no longer has to carry itself.
 */
function titled(title: string, body: string): string {
	return `# ${title}\n\n${body}`;
}

describe("plan write", () => {
	test("before the mode, answers the consent question and the skeleton, writing nothing", async () => {
		const { plan, runtime } = harness();
		const result = await planAct(
			plan,
			"write",
			{ title: "x", body: "y" },
			planCtx({ select: PLAN_ENTER_ONCE, cwd: root }).ctx,
		);
		expect(result.details.action).toBe("enter");
		expect(result.details.entered).toBe(true);
		expect(result.content[0].text).toContain("## Goal");
		expect(result.content[0].text).toContain("Nothing was written");
		expect(runtime.lastPlanPath()).toBeUndefined();
	});

	test("before the mode with no answer, says nothing was written and asks how to continue", async () => {
		const { plan, runtime } = harness();
		const result = await planAct(plan, "write", { title: "x", body: "y" }, planCtx({ cwd: root }).ctx);
		expect(result.content[0].text).toContain("Stayed in normal mode");
		expect(result.content[0].text).toContain("Nothing was written");
		expect(runtime.lastPlanPath()).toBeUndefined();
	});

	test("names every section in the table's own order, and refuses the promise fields by name", () => {
		const { plan } = harness();
		// The description prints `sectionOrderText()` verbatim, so it names every row — the optional one
		// included — and a section added to the table joins this assertion by existing.
		expect(plan.description).toContain(sectionOrderText());
		// The promise is the document: the four fields that used to hold it are refused outright.
		expect(plan.description).toContain("refused");
		for (const field of ["`outcome`", "`checks`", "`not_doing`", "`alternatives`"]) {
			expect(plan.description).toContain(field);
		}
	});

	test("asks a refinement to keep its section headings", () => {
		const { plan } = harness();
		expect(plan.promptGuidelines.join("\n")).toContain("keep every section heading");
	});

	test("saves the body as markdown over a ledger, without deriving a promise", async () => {
		const { plan, runtime } = harness();
		await planEnter(plan, runtime, root);
		const content = planBody("- [ ] one");

		const result = await planAct(plan, "write", { title: "Block", body: content }, planCtx({ cwd: root }).ctx);
		const stored = readFileSync((result.details as { path: string }).path, "utf-8");
		const read = readPlanDocument(stored);

		// The markdown is the file, first and unchanged; the machine's half is an HTML comment after it.
		expect(stored.startsWith(`# Block\n\n${content}\n\n`)).toBe(true);
		expect(stored).toContain(LEDGER_MARKER);
		expect(stored.trimEnd().endsWith("-->")).toBe(true);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		// No promise field was passed: the outcome is the section's paragraph and the checks are the
		// `## Verification` lines, with the ledger counting this as the first write.
		expect(read.document.promise.outcome).toBe("A suite past the bar moves one capability into a file of its own.");
		expect(read.document.promise.checks).toEqual([
			{ claim: "The write suite passes", run: "bun test extensions/plan/write-action.test.ts" },
		]);
		expect(read.document.promise.not_doing).toEqual(["Not touching the exit cases"]);
		expect(read.document.body).toBe(`# Block\n\n${content}`);
		expect(read.document.ledger?.revision).toBe(1);
	});

	test("refuses each promise field with one sentence, and names no section", async () => {
		const { plan, runtime } = harness();
		await planEnter(plan, runtime, root);
		const { ctx } = planCtx({ cwd: root });
		const content = planBody("- [ ] one");
		const refused: Array<Record<string, unknown>> = [
			{ outcome: "A store past its bound is reaped in one pass." },
			{ checks: [{ claim: "the 20 removed are printed", run: "bun test prune.test.ts" }] },
			{ not_doing: ["not changing the default"] },
			{ alternatives: [{ chose: "a count bound", over: "a byte bound", because: "bytes cannot be measured" }] },
		];

		for (const fields of refused) {
			const result = await planAct(plan, "write", { title: "Fields", body: content, ...fields }, ctx);
			expect(result.isError).toBe(true);
			expect(result.content[0].text).toContain("schema 1 published");
			expect(result.content[0].text).toContain("write it in `content` and pass no promise field");
			// A heading here was the translation table; the body is the retry now.
			expect(result.content[0].text).not.toContain("## ");
		}
		// A refusal writes nothing: the first write that lands is the one below.
		expect(runtime.lastPlanPath()).toBeUndefined();

		const landed = await planAct(plan, "write", { title: "Fields", body: content }, ctx);
		const path = (landed.details as { path: string }).path;
		expect(bodyAt(path)).toBe(titled("Fields", content));
	});

	test("a refinement moves the section it rewrites and keeps the ones it does not", async () => {
		const { plan, runtime } = harness();
		await planEnter(plan, runtime, root);
		const { ctx } = planCtx({ cwd: root });
		const first = await planAct(plan, "write", { title: "Patch", body: planBody("- [ ] one") }, ctx);
		const path = (first.details as { path: string }).path;

		// Only `## Goal` changes: the steps, the checks and the exclusions are the ones the file
		// already held, and the revision moves.
		const refined = planBody("- [ ] one").replace(
			"A suite past the bar moves one capability into a file of its own.",
			"The write action's cases live in one file.",
		);
		await planAct(plan, "write", { title: "Patch", body: refined, file: path }, ctx);

		const read = readPlanDocument(readFileSync(path, "utf-8"));
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.promise.outcome).toBe("The write action's cases live in one file.");
		expect(read.document.promise.checks).toEqual([
			{ claim: "The write suite passes", run: "bun test extensions/plan/write-action.test.ts" },
		]);
		expect(read.document.promise.not_doing).toEqual(["Not touching the exit cases"]);
		expect(read.document.steps.map((step) => step.content)).toEqual(["one — gate: judged"]);
		expect(read.document.ledger?.revision).toBe(2);
	});

	test("a second write of a plan that already has a ledger leaves one ledger", async () => {
		const { plan, runtime } = harness();
		await planEnter(plan, runtime, root);
		const { ctx } = planCtx({ cwd: root });

		const first = await planAct(plan, "write", { title: "Block", body: planBody("- [ ] one") }, ctx);
		const path = (first.details as { path: string }).path;
		await planAct(plan, "write", { title: "Block", body: readFileSync(path, "utf-8"), file: path }, ctx);

		const stored = readFileSync(path, "utf-8");
		expect(stored.split(LEDGER_MARKER)).toHaveLength(2);
		const ledger = readLedger(stored);
		expect(ledger.ok).toBe(true);
		if (!ledger.ok) return;
		expect(ledger.ledger.revision).toBe(2);
		expect(bodyAt(path)).toBe(titled("Block", planBody("- [ ] one")));
	});

	test("writes the plan file, remembers it, and repaints the footer", async () => {
		const { plan, runtime } = harness();
		await planEnter(plan, runtime, root);
		const { ctx, statusCalls } = planCtx({ cwd: root });
		const content = planBody("1. Do it");

		const result = await planAct(plan, "write", { title: "Add rate limiting", body: content }, ctx);
		const details = result.details as { path: string; relativePath: string; bytes: number };

		expect(existsSync(details.path)).toBe(true);
		expect(bodyAt(details.path)).toBe(titled("Add rate limiting", content));
		expect(details.path).toStartWith(planStoreDir(AGENT, root));
		expect(details.relativePath).toBe(shortenPath(details.path));
		expect(details.bytes).toBeGreaterThan(0);
		expect(result.content[0].text).toContain(details.path);
		expect(runtime.lastPlanPath()).toBe(details.path);
		expect(String(statusCalls.at(-1)?.text)).toContain(`${GLYPHS.plan} plan`);
	});

	test("refuses a plan with more steps than approval can track", async () => {
		const { plan, runtime } = harness();
		await planEnter(plan, runtime, root);
		const { ctx } = planCtx({ cwd: root });

		const result = await planAct(plan, "write", { title: "Big", body: planOf(MAX_STEPS + 1) }, ctx);

		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain(`${MAX_STEPS + 1} top-level steps`);
		expect(result.content[0].text).toContain(`at most ${MAX_STEPS}`);
		expect(result.content[0].text).toContain("Nothing was written");
		expect(result.details.refused).toBe("write");
		expect(runtime.lastPlanPath()).toBeUndefined();
	});

	test("writes an exactly-full plan, which still approves", async () => {
		const { plan, runtime } = harness();
		await planEnter(plan, runtime, root);
		const full = planOf(MAX_STEPS);

		const saved = await planAct(plan, "write", { title: "Test plan", body: full }, planCtx({ cwd: root }).ctx);
		const planPath = (saved.details as { path: string }).path;
		expect(bodyAt(planPath)).toBe(titled("Test plan", full));

		const reviewed = await planAct(plan, "present", { file: planPath }, planCtx({ select: "approve", cwd: root }).ctx);
		expect(reviewed.details).toMatchObject({ action: "present", answer: "approved", signed: true });
		expect(runtime.isEnabled()).toBe(false);
	});

	test("a refinement over the cap leaves the plan file unchanged", async () => {
		const { plan, runtime } = harness();
		await planEnter(plan, runtime, root);
		const original = planOf(2);
		const saved = await planAct(plan, "write", { title: "Test plan", body: original }, planCtx({ cwd: root }).ctx);
		const planPath = (saved.details as { path: string }).path;
		const { ctx } = planCtx({ cwd: root });

		const result = await planAct(
			plan,
			"write",
			{ title: "Test plan", body: planOf(MAX_STEPS + 1), file: planPath },
			ctx,
		);

		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain(`at most ${MAX_STEPS}`);
		expect(bodyAt(planPath)).toBe(titled("Test plan", original));
	});

	test("notes a step that will be shortened in the todo list, and stays quiet otherwise", async () => {
		const { plan, runtime } = harness();
		await planEnter(plan, runtime, root);
		const { ctx } = planCtx({ cwd: root });

		const long = await planAct(
			plan,
			"write",
			{ title: "Long", body: planBody(`- [ ] ${"x".repeat(MAX_STEP_LENGTH + 1)}`) },
			ctx,
		);
		expect(long.content[0].text).toContain("longer than 200 characters");
		expect(long.content[0].text).toContain("shortened in the todo list");

		const short = await planAct(plan, "write", { title: "Fine", body: planBody("- [ ] One") }, ctx);
		expect(short.content[0].text).not.toContain("Note:");
	});

	test("refuses a write with no title instead of naming a file for it", async () => {
		const { plan, runtime } = harness();
		await planEnter(plan, runtime, root);
		const { ctx } = planCtx({ cwd: root });
		const result = await planAct(plan, "write", { title: "   ", body: "y" }, ctx);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("`write` needs a title");
		expect(runtime.lastPlanPath()).toBeUndefined();
	});

	test("takes the name from the body's H1 when no title is given", async () => {
		// The H1 *is* the title: a body that names itself was refused for a name it had already
		// written, and the store needs a title only to name a file nothing else names (#1743).
		const { plan, runtime } = harness();
		await planEnter(plan, runtime, root);
		const { ctx } = planCtx({ cwd: root });
		const result = await planAct(plan, "write", { body: titled("Named by its heading", planBody("- [ ] One")) }, ctx);
		expect(result.content[0].text).toContain("the name the body carries");
		expect(String(runtime.lastPlanPath())).toContain("named-by-its-heading");
	});

	test("reports an oversized plan from the store", async () => {
		const { plan, runtime } = harness();
		await planEnter(plan, runtime, root);
		const { ctx } = planCtx({ cwd: root });
		// Valid sections, over the store's bound: the size is the file's, so it is refused last.
		const huge = planBody(`- [ ] ${"x".repeat(MAX_PLAN_BYTES)}`);
		const result = await planAct(plan, "write", { title: "Huge", body: huge }, ctx);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("too large");
	});

	test("renders the saved relative path", () => {
		const { plan } = harness();
		const write = boundPlanAction(plan, "write");
		const component = write.renderResult(
			{ details: { action: "write", path: "/x/plans/p.md", relativePath: "/x/plans/p.md", bytes: 1 } },
			{ expanded: false },
			fakeTheme,
		);
		expect(component.render(80).join("\n")).toContain("/x/plans/p.md");
	});
});
