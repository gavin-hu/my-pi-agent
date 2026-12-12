/**
 * The review gate's decisions: what each way out of the screen hands the model.
 *
 * The screen's keys, the dialogs, and the remote turn each answer with a `ReviewDecision`, and this
 * suite is about that mapping rather than about the screen's drawing or the command that owns the
 * loop: a direction typed at the screen becomes the note every surface writes for one, a send carries
 * its notes and asks for no direction, and a round with nothing to send is the screen's again.
 *
 * The browser here must never start — each case is answered at the screen — so it throws if it does,
 * which is a sharper guard than a double that quietly refuses.
 */

import { describe, expect, test } from "bun:test";
import { type ReviewBaselines, draftWriter, reviewPlan } from "./review.ts";
import type { PlanNote } from "./ledger.ts";
import { LEDGER_SCHEMA, renderLedger } from "./ledger.ts";
import { planCtx, storedSamplePlan } from "../../../../test/helpers/fixtures/plan.ts";
import type { PlanWebReview } from "./web.ts";

/** Notes the review compares against: nothing shown yet, and what it marks is recorded. */
function baselines(): ReviewBaselines {
	return {
		reviewed: () => undefined,
		markReviewed: () => {},
	};
}

/** A browser that must not be opened: these answers come from the screen. */
function webUnused(): PlanWebReview {
	return {
		start: async () => {
			throw new Error("the browser was not to be opened");
		},
		current: () => undefined,
		parkedFor: () => false,
		closeFor: async () => {},
		closeAll: async () => {},
	};
}

/** A screen whose choices arrive from `queue`, standing in for the mounted component. */
function screen(choices: unknown[], answers: Array<string | undefined> = []) {
	const { ctx } = planCtx({ mode: "tui" });
	const queue = [...choices];
	const editors = [...answers];
	ctx.ui.custom = async () => queue.shift();
	ctx.ui.editor = async () => editors.shift();
	return ctx;
}

/** The review over the sample plan, answered by `choices`. */
function review(choices: unknown[], answers: Array<string | undefined> = []) {
	return reviewPlan({
		ctx: screen(choices, answers),
		web: webUnused(),
		plans: { read: async () => storedSamplePlan() },
		baselines: baselines(),
		plan: storedSamplePlan(),
	});
}

describe("the review gate's decisions", () => {
	test("a direction typed at the screen is filed where it was written, as a plan-scope refine", async () => {
		const decision = await review([{ action: "refine", refinement: "tighten it", place: "steps" }]);

		if (decision.action !== "refine") throw new Error("expected a refinement");
		expect(decision.direction).toBe(true);
		expect(decision.notes).toHaveLength(1);
		expect(decision.notes[0]).toMatchObject({
			section: "steps",
			intent: "refine",
			scope: "plan",
			text: "tighten it",
		});
		// The line the model reads is the one every surface writes for a direction.
		expect(decision.refinement).toContain("[refine \u00b7 plan]");
	});

	test("a direction with no place stays the sentence it was", async () => {
		// A dialog or a remote turn has no section to name: the paragraph is then the whole of the ask.
		const decision = await review([{ action: "refine" }], ["add tests"]);

		if (decision.action !== "refine") throw new Error("expected a refinement");
		expect(decision.direction).toBe(true);
		expect(decision.notes).toEqual([]);
		expect(decision.refinement).toBe("add tests");
	});

	test("a send carries its notes and asks for no direction", async () => {
		const drafts = [{ place: "steps", kind: "note" as const, body: "make it concrete" }];
		const decision = await review([{ action: "send", drafts }]);

		if (decision.action !== "refine") throw new Error("expected a refinement");
		expect(decision.direction).toBe(false);
		expect(decision.notes.map((note) => note.text)).toContain("make it concrete");
		// A sent draft is a note, not a draft: the round is what promotes it.
		expect(decision.notes[0]?.draft).toBeUndefined();
		expect(decision.refinement).toContain("make it concrete");
	});

	test("a send with nothing queued returns to the screen instead of asking for nothing", async () => {
		const decision = await review([{ action: "send" }, { action: "approve" }]);

		expect(decision.action).toBe("approve");
	});

	test("a draft made at the screen is written into the plan, so a page can read it", async () => {
		const body = "# Plan\n\n## Steps\n- [ ] one";
		const plan = storedSamplePlan(
			`${body}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [] })}`,
		);
		const written: PlanNote[][] = [];
		// The write is fire-and-forget: the review never waits on the store to show its own screen.
		draftWriter(
			{
				read: async () => plan,
				saveFeedback: async (_cwd: string, _path: string, notes: readonly PlanNote[]) => {
					written.push([...notes]);
					return plan;
				},
			},
			screen([]),
			() => plan,
		)([{ place: "steps", kind: "note", body: "make it concrete" }]);

		for (let tick = 0; tick < 10 && written.length === 0; tick += 1) await Promise.resolve();

		expect(written[0]).toEqual([
			{ at: expect.any(String), section: "steps", text: "make it concrete", intent: "note", draft: true },
		]);
	});

	test("an approval keeps a draft a draft, because approving is not sending", async () => {
		const drafts = [{ place: "steps", kind: "note" as const, body: "make it concrete" }];
		const decision = await review([{ action: "approve", drafts }]);

		if (decision.action !== "approve") throw new Error("expected an approval");
		// The round records what the reader still holds: `briefNotes` keeps a draft out of the paragraph, so
		// an approval neither sends those words nor loses them.
		expect(decision.notes.find((note) => note.text === "make it concrete")?.draft).toBe(true);
	});

	test("the writer replaces the list, so a draft the reader deleted does not come back", async () => {
		const body = "# Plan\n\n## Steps\n- [ ] one";
		const two: PlanNote[] = [
			{ at: "2026-12-09T10:00:00.000Z", section: "steps", text: "kept", intent: "note", draft: true },
			{ at: "2026-12-09T10:01:00.000Z", section: "risks", text: "dropped", intent: "note", draft: true },
		];
		const plan = storedSamplePlan(
			`${body}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [], notes: two })}`,
		);
		const written: PlanNote[][] = [];
		draftWriter(
			{
				read: async () => plan,
				saveFeedback: async (_cwd: string, _path: string, notes: readonly PlanNote[]) => {
					written.push([...notes]);
					return plan;
				},
			},
			screen([]),
			() => plan,
		)([{ place: "steps", kind: "note", body: "kept" }]);

		for (let tick = 0; tick < 10 && written.length === 0; tick += 1) await Promise.resolve();

		// The save posts what the screen holds, and the store replaces: the draft it dropped is gone rather
		// than left in the record for the next open to draw.
		expect(written[0]?.map((note) => note.text)).toEqual(["kept"]);
	});

	test("a review handed no writer keeps its drafts in memory", () => {
		// A double with no store door is a review whose drafts ride the round and nothing else: the writer
		// answers without a write rather than throwing at the reader.
		expect(() => draftWriter({ read: async () => storedSamplePlan() }, screen([]), storedSamplePlan)([])).not.toThrow();
	});
});
