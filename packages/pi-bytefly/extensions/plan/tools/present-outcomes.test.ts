/**
 * What became of a note, written by the ask that answered it.
 *
 * The agent reads the notes a save carried, revises the plan, and writes it again: `answers` on that
 * call names each note it answered, and the ledger keeps the answer — so a page opened later
 * states `applied in rev 3` without having watched the revision arrive. `present` states nothing about
 * the plan it shows. Two things these cases pin beyond the write: a claim that names no note, or two,
 * is answered with the instants the ledger holds, and the plan the write produced still stands.
 */

import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import { tempDir, useEnv } from "../../../../../test/helpers/env.ts";
import {
	planAct,
	planCtx,
	planEnter,
	planExec,
	makePlanPi,
	sealedPlan,
} from "../../../../../test/helpers/fixtures/plan.ts";
import { GOAL_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { pageRevision } from "../doc/digest.ts";
import { readPlanDocument } from "../doc/projections.ts";
import { type PlanNote, LEDGER_SCHEMA, renderLedger } from "../ledger.ts";
import { answerNotes, NoteRefused } from "../plan-note.ts";
import { createPlanPolicy } from "../policy.ts";
import { createPlanRuntime, PLAN_TOOL } from "../runtime.ts";
import { registerTools } from "../tools.ts";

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
	"## Verification",
	"",
	"— keeps: ten pass → ten still pass",
	"",
	"- [ ] Ten pass — run: `bun test test/limit.test.ts`",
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
	{
		at: "2026-12-09T10:00:00.000Z",
		section: "risks",
		text: "name the ceiling",
		intent: "refine" as const,
		scope: "section" as const,
	},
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

	test("a claim naming no note is refused, and the refusal names the instants the plan holds", () => {
		// The round already carries the answer: `briefNotes` prints these same instants, so a retry
		// needs no second ask — the refusal names what was available.
		expect(() => answerNotes(withNotes(), [{ at: "2026-12-09T11:00:00.000Z", state: "applied" }], "rev-3")).toThrow(
			/no note was made at 2026-12-09T11:00:00.000Z.*notes at 2026-12-09T10:00:00.000Z, 2026-12-09T10:01:00.000Z/,
		);
	});

	test("a plan carrying no notes says so, rather than listing nothing", () => {
		const bare = `${BODY}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [] })}`;
		expect(() => answerNotes(bare, [{ at: "2026-12-09T11:00:00.000Z", state: "applied" }], "rev-3")).toThrow(
			/no note was made at 2026-12-09T11:00:00.000Z.*no notes at all/,
		);
	});

	test("a claim two notes share an instant with is refused, because it cannot say which it answers", () => {
		const doubled = withNotes(BODY, [NOTES[0], { ...NOTES[1], at: NOTES[0]?.at ?? "" }] as PlanNote[]);
		expect(() => answerNotes(doubled, [{ at: NOTES[0]?.at ?? "", state: "applied" }], "rev-3")).toThrow(NoteRefused);
	});

	test("an ask takes the answer it asked for, and the words travel in the reason", () => {
		// The kind decides what an answer may be: a question is answered in words, so `answered` is
		// the one state it can carry and `reason` is where the words live.
		const written = answerNotes(
			withNotes(),
			[{ at: NOTES[1]?.at ?? "", state: "answered", reason: "the burst case is 10/s, ten tokens" }],
			"rev-3",
		);
		const read = readPlanDocument(written);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.notes?.[1]?.outcome).toEqual({
			state: "answered",
			rev: "rev-3",
			reason: "the burst case is 10/s, ten tokens",
		});
		expect(read.document.notes?.[0]?.outcome).toBeUndefined();
	});

	test("a state the note's own kind cannot carry is refused, and the refusal names what can", () => {
		// A direction is answered by the rewrite, not by words, so `answered` on a refine is a claim
		// the card could only misstate.
		const refused = () => answerNotes(withNotes(), [{ at: NOTES[0]?.at ?? "", state: "answered" }], "rev-3");
		expect(refused).toThrow(NoteRefused);
		expect(refused).toThrow("is marked `refine`: its outcome is `applied` or `declined`");
		const asked = () => answerNotes(withNotes(), [{ at: NOTES[1]?.at ?? "", state: "applied" }], "rev-3");
		expect(asked).toThrow("is marked `ask`: its outcome is `answered`");
	});

	test("a note carrying no kind takes any answer, which is what every older ledger holds", () => {
		// The compatibility half of the rule: an intent-less note made no claim about what should
		// happen to the plan, so an agent may apply it, decline it or answer it as it found it.
		const plain = withNotes(BODY, [
			{ at: "2026-12-09T10:00:00.000Z", section: "risks", text: "name the ceiling" },
			{ at: "2026-12-09T10:01:00.000Z", section: "context", text: "and the burst", intent: "note" as const },
		] as PlanNote[]);
		for (const state of ["applied", "declined", "answered", "open"] as const) {
			const read = readPlanDocument(answerNotes(plain, [{ at: "2026-12-09T10:00:00.000Z", state }], "rev-3"));
			expect(read.ok).toBe(true);
			if (!read.ok) return;
			expect(read.document.notes?.[0]?.outcome).toEqual({ state, rev: "rev-3" });
		}
	});

	test("a note whose section the revision deleted still takes its outcome, unlike a save", () => {
		const gone = withNotes(BODY.replace("## Risks", "## Something Else"));
		const written = answerNotes(
			gone,
			[{ at: NOTES[0]?.at ?? "", state: "declined", reason: "section dropped" }],
			"rev-4",
		);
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

describe("write carrying the answers", () => {
	test("writes them with the revision, so a page opened later states them", async () => {
		const { runtime, plan } = harness();
		await planEnter(plan, runtime, AGENT);
		const here = planCtx({ cwd: AGENT });
		const written = await runtime.plans.write(here.ctx.cwd, { title: "Add rate limiting", content: sealedPlan(BODY) });
		await runtime.plans.saveFeedback(here.ctx.cwd, written.path, NOTES);
		// One answer, written by the write that revised the plan: the other note is left alone, and the
		// revision the file now has is the one the answer names.
		const result = await planAct(
			plan,
			"write",
			{ title: "Add rate limiting", file: written.path, answers: [{ at: NOTES[0]?.at ?? "", state: "applied" }] },
			here.ctx,
		);
		expect(result.isError).toBeUndefined();
		expect(result.content[0].text).toContain("Answered 1 note");
		const read = readPlanDocument(readFileSync(written.path, "utf-8"));
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.notes?.[0]?.outcome).toEqual({
			state: "applied",
			rev: pageRevision(readFileSync(written.path, "utf-8")),
		});
		expect(read.document.notes?.[1]?.outcome).toBeUndefined();
	});

	test("a claim naming no note leaves the plan saved and says which instants it had", async () => {
		const { runtime, plan } = harness();
		await planEnter(plan, runtime, AGENT);
		const here = planCtx({ cwd: AGENT });
		const written = await runtime.plans.write(here.ctx.cwd, { title: "Add rate limiting", content: sealedPlan(BODY) });
		await runtime.plans.saveFeedback(here.ctx.cwd, written.path, NOTES);
		const result = await planAct(
			plan,
			"write",
			{
				title: "Add rate limiting",
				file: written.path,
				answers: [{ at: "2026-12-09T11:00:00.000Z", state: "applied" }],
			},
			here.ctx,
		);
		// The plan is the write's own work and it stands: what failed is the answer, and the sentence
		// names the notes the ledger holds so a retry needs no second round.
		expect(result.isError).toBeUndefined();
		expect(result.content[0].text).toContain("the notes were not answered");
		expect(result.content[0].text).toContain("no note was made at 2026-12-09T11:00:00.000Z");
	});
});
