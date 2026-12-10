/**
 * What became of a note, written by the ask that answered it.
 *
 * The agent reads the notes a save carried, revises the plan, and presents it again: `outcomes` on
 * that call names each note it answered, and the ledger keeps the answer — so a page opened later
 * states `applied in rev 3` without having watched the revision arrive. Two things these cases pin
 * beyond the write: a claim that names no note, or two, is refused rather than guessed at, and the
 * write happens before the review, so no surface can show a plan whose outcomes are still unwritten.
 */

import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import { tempDir, useEnv } from "../../../test/helpers/env.ts";
import { planCtx, planEnter, planExec, makePlanPi, sealedPlan } from "../../../test/helpers/fixtures/plan.ts";
import { GOAL_TOOL } from "../../../lib/host/tool-names.ts";
import { pageRevision } from "../doc/digest.ts";
import { readPlanDocument } from "../doc/projections.ts";
import { type PlanNote, LEDGER_SCHEMA, renderLedger } from "../ledger.ts";
import { answerNotes, NoteRefused } from "../plan-note.ts";
import { createPlanPolicy } from "../policy.ts";
import { createPlanRuntime, PLAN_TOOL } from "../runtime.ts";
import { registerTools } from "../tools.ts";
import type { PlanWebReview } from "../web.ts";
import { executePresent } from "./present.ts";

/** One agent directory for this file: plans live outside the project, so a test must not write the real one. */
const AGENT = tempDir("pi-plan-outcome-agent-");
let scoped: { restore: () => void } | undefined;
beforeEach(() => {
	scoped = useEnv({ PI_CODING_AGENT_DIR: AGENT });
});
afterEach(() => {
	scoped?.restore();
	scoped = undefined;
});
afterAll(() => {
	rmSync(AGENT, { recursive: true, force: true });
});

/** A body holding the sections a note can be filed under. */
const BODY = [
	"# Add rate limiting",
	"",
	"## Goal",
	"",
	"The API answers 429.",
	"",
	"## Context",
	"",
	"— files: ~ src/limit.ts",
	"",
	"## Rules",
	"",
	"— none: no invariant moves",
	"",
	"## Contracts",
	"",
	"— none: no interface moves",
	"",
	"## Risks",
	"",
	"- a burst — guard: the ten-pass case",
	"",
	"## Done",
	"",
	"- Ten pass — run: `bun test test/limit.test.ts`",
	"",
	"## Steps",
	"",
	"1. Add the bucket — gate: `bun test test/limit.test.ts`",
	"",
	"## Files",
	"",
	"- ~ src/limit.ts",
].join("\n");

/** The two notes a round carried: a refine with a scope, and a question. */
const NOTES = [
	{ at: "2026-12-09T10:00:00.000Z", section: "risks", text: "name the ceiling", intent: "refine" as const, scope: "section" as const },
	{ at: "2026-12-09T10:01:00.000Z", section: "context", text: "is the burst 10/s?", intent: "ask" as const },
];

/** A plan file with those notes in its ledger, as a page's save leaves it. */
function withNotes(body = BODY, notes: readonly PlanNote[] = NOTES): string {
	return `${body}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [], notes: [...notes] })}`;
}

describe("answering a note", () => {
	test("writes the outcome and the revision it came back in, and leaves the other note alone", () => {
		const written = answerNotes(withNotes(), [{ at: NOTES[0]?.at ?? "", state: "applied" }], "rev-3");
		const read = readPlanDocument(written);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.notes?.[0]?.outcome).toEqual({ state: "applied", rev: "rev-3" });
		expect(read.document.notes?.[1]?.outcome).toBeUndefined();
		// A note is not an edit: the revision the page rendered is the revision it still has.
		expect(pageRevision(written)).toBe(pageRevision(withNotes()));
	});

	test("a decline keeps the agent's reason, which is what the card prints", () => {
		const written = answerNotes(
			withNotes(),
			[{ at: NOTES[0]?.at ?? "", state: "declined", reason: "would drop the fallback path" }],
			"rev-3",
		);
		const read = readPlanDocument(written);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.notes?.[0]?.outcome).toEqual({
			state: "declined",
			rev: "rev-3",
			reason: "would drop the fallback path",
		});
	});

	test("a claim naming no note is refused, and the plan is untouched", () => {
		expect(() => answerNotes(withNotes(), [{ at: "2026-12-09T11:00:00.000Z", state: "applied" }], "rev-3")).toThrow(
			NoteRefused,
		);
	});

	test("a claim two notes share an instant with is refused, because it cannot say which it answers", () => {
		const doubled = withNotes(BODY, [NOTES[0], { ...NOTES[1], at: NOTES[0]?.at ?? "" }] as PlanNote[]);
		expect(() => answerNotes(doubled, [{ at: NOTES[0]?.at ?? "", state: "answered" }], "rev-3")).toThrow(NoteRefused);
	});

	test("a note whose section the revision deleted still takes its outcome, unlike a save", () => {
		const gone = withNotes(BODY.replace("## Risks", "## Something Else"));
		const written = answerNotes(gone, [{ at: NOTES[0]?.at ?? "", state: "declined", reason: "section dropped" }], "rev-4");
		const read = readPlanDocument(written);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.notes?.[0]?.outcome).toEqual({
			state: "declined",
			rev: "rev-4",
			reason: "section dropped",
		});
	});
});

/** A plan tool registered the way the extension registers it, over the real store. */
function harness() {
	const fake = makePlanPi({
		active: ["read", "bash", "write", "edit", PLAN_TOOL, "todo"],
		allTools: [{ name: GOAL_TOOL }],
		exec: planExec(AGENT),
	});
	const runtime = createPlanRuntime(fake.pi, createPlanPolicy(fake.pi));
	registerTools(fake.pi, runtime);
	return { ...fake, runtime, plan: fake.tools.get(PLAN_TOOL) };
}

describe("present carrying the outcomes", () => {
	test("writes them before the review, so the page it would open already states them", async () => {
		const { runtime, plan } = harness();
		await planEnter(plan, runtime, AGENT);
		const here = planCtx({ cwd: AGENT });
		const written = await runtime.plans.write(here.ctx.cwd, { title: "Add rate limiting", content: sealedPlan(BODY) });
		await runtime.plans.saveFeedback(here.ctx.cwd, written.path, NOTES);
		// An aborted turn: `reviewPlan` answers "keep" before it draws anything, so the write under
		// test is the only one this call makes.
		const result = await executePresent(
			makePlanPi().pi,
			runtime,
			{} as PlanWebReview,
			{ plan_path: written.path, outcomes: [{ at: NOTES[0]?.at ?? "", state: "applied" }] },
			here.ctx,
			AbortSignal.abort(),
		);
		expect(result.isError).toBeUndefined();
		const read = readPlanDocument(readFileSync(written.path, "utf-8"));
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.notes?.[0]?.outcome).toEqual({
			state: "applied",
			rev: pageRevision(readFileSync(written.path, "utf-8")),
		});
		expect(read.document.notes?.[1]?.outcome).toBeUndefined();
	});

	test("a claim naming no note refuses the ask and leaves the file as a reader left it", async () => {
		const { runtime, plan } = harness();
		await planEnter(plan, runtime, AGENT);
		const here = planCtx({ cwd: AGENT });
		const written = await runtime.plans.write(here.ctx.cwd, { title: "Add rate limiting", content: sealedPlan(BODY) });
		await runtime.plans.saveFeedback(here.ctx.cwd, written.path, NOTES);
		const before = readFileSync(written.path, "utf-8");
		const result = await executePresent(
			makePlanPi().pi,
			runtime,
			{} as PlanWebReview,
			{ plan_path: written.path, outcomes: [{ at: "2026-12-09T11:00:00.000Z", state: "applied" }] },
			here.ctx,
			AbortSignal.abort(),
		);
		expect(result.isError).toBe(true);
		expect(JSON.stringify(result.content)).toContain("no note was made at 2026-12-09T11:00:00.000Z");
		expect(readFileSync(written.path, "utf-8")).toBe(before);
	});

	test("a store with no door for outcomes is told so rather than reported as a write", async () => {
		const { runtime, plan } = harness();
		await planEnter(plan, runtime, AGENT);
		const here = planCtx({ cwd: AGENT });
		const written = await runtime.plans.write(here.ctx.cwd, { title: "Add rate limiting", content: sealedPlan(BODY) });
		await runtime.plans.saveFeedback(here.ctx.cwd, written.path, NOTES);
		const deaf = { ...runtime.plans, answerNotes: undefined };
		const result = await executePresent(
			makePlanPi().pi,
			{ ...runtime, plans: deaf },
			{} as PlanWebReview,
			{ plan_path: written.path, outcomes: [{ at: NOTES[0]?.at ?? "", state: "applied" }] },
			here.ctx,
			AbortSignal.abort(),
		);
		expect(result.isError).toBe(true);
		expect(JSON.stringify(result.content)).toContain("cannot record what became of a note");
	});
});
