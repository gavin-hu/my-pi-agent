/**
 * The store's write paths: naming a plan, refining one, and the size limit both keep.
 *
 * A plan is the artifact a review annotates and an approval executes, so the two things a
 * write can get wrong are where the file lands and how large it is allowed to grow. The
 * cap moved here with these cases when they outgrew `plans.test.ts`; the save path's half
 * is here too, because a page can write more comments than a plan may carry, and a file
 * past the limit is one `write` then refuses to refine.
 */

import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pageRevision } from "./doc/digest.ts";
import { readLedger } from "./ledger.ts";
import { composeSchemaTwo } from "./plan-compose.ts";
import { createPlanStore, MAX_PLAN_BYTES, PlanMovedError, PlanTooLargeError } from "./plans.ts";
import { readFeedback, stripFeedback } from "./feedback.ts";
import { saveOwnerAnnotations } from "./web/web-write.ts";
import { repoKeyOf } from "../../lib/shared/repo-key.ts";
import { shortenPath } from "../../lib/kernel/core/text.ts";
import { tempDir, useEnv } from "../../test/helpers/env.ts";
import { fixedPlanDate, planDeferred, planRepoPi } from "../../test/helpers/fixtures/plan.ts";

const FIXED = fixedPlanDate();
/** One agent directory for this file: plans live outside the project, so a test must not write the real one. */
const AGENT = tempDir("pi-plan-write-agent-");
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

describe("plan store — write", () => {
	test("names the file by timestamp and slug in the keyed store", async () => {
		const root = tempDir("pi-plan-write-");
		const store = createPlanStore(planRepoPi(root), { now: () => FIXED, deferred: planDeferred() });
		const file = await store.write(root, { title: "Add rate limiting", content: "# Plan\n1. Do it" });

		expect(file.path).toBe(
			join(AGENT, "repos", `local-${repoKeyOf(join(root, ".git"))}`, "plans", "2026-10-08-1530-add-rate-limiting.md"),
		);
		expect(readFileSync(file.path, "utf-8")).toContain("1. Do it");
		expect(file.relativePath).toBe(shortenPath(file.path));
		expect(file.bytes).toBeGreaterThan(0);
	});

	test("writes nothing into the checkout, not even an ignore file", async () => {
		const root = tempDir("pi-plan-write-");
		await createPlanStore(planRepoPi(root), { now: () => FIXED, deferred: planDeferred() }).write(root, {
			title: "Kept",
			content: "body",
		});

		expect(readdirSync(root)).toEqual([]);
	});

	test("suffixes a colliding name instead of overwriting", async () => {
		const root = tempDir("pi-plan-write-");
		const store = createPlanStore(planRepoPi(root), { now: () => FIXED, deferred: planDeferred() });
		const first = await store.write(root, { title: "Same", content: "one" });
		const second = await store.write(root, { title: "Same", content: "two" });
		expect(second.path).not.toBe(first.path);
		expect(second.path).toContain("-same-2.md");
		expect(readFileSync(first.path, "utf-8")).toBe("one");
	});

	test("overwrites an existing in-directory plan when plan_path is given", async () => {
		const root = tempDir("pi-plan-write-");
		const store = createPlanStore(planRepoPi(root), { now: () => FIXED, deferred: planDeferred() });
		const first = await store.write(root, { title: "First", content: "one" });
		const refined = await store.write(root, { title: "First", content: "two", planPath: first.path });
		expect(refined.path).toBe(first.path);
		expect(readFileSync(first.path, "utf-8")).toBe("two");
	});

	test("rejects a plan_path outside the plans directory", async () => {
		const root = tempDir("pi-plan-write-");
		const store = createPlanStore(planRepoPi(root), { now: () => FIXED, deferred: planDeferred() });
		await expect(store.write(root, { title: "x", content: "x", planPath: join(root, "escape.md") })).rejects.toThrow(
			/inside the plans directory/,
		);
	});

	test("rejects an oversized plan and an empty title", async () => {
		const root = tempDir("pi-plan-write-");
		const store = createPlanStore(planRepoPi(root), { now: () => FIXED, deferred: planDeferred() });
		await expect(store.write(root, { title: "big", content: "x".repeat(MAX_PLAN_BYTES + 1) })).rejects.toThrow(
			/too large/,
		);
		await expect(store.write(root, { title: "   ", content: "x" })).rejects.toThrow(/title is required/);
	});
});

describe("a save that would outgrow its limit", () => {
	/** Comments a page can hold: the caps the server enforces, at their length. */
	const flood = Array.from({ length: 200 }, (_, index) => ({ anchor: 1, comment: `note ${index} `.padEnd(2000, "x") }));

	test("is refused before it writes, and the plan is left as it was", async () => {
		const root = tempDir("pi-plan-write-");
		const store = createPlanStore(planRepoPi(root), { now: () => FIXED, deferred: planDeferred() });
		const file = await store.write(root, { title: "Tight", content: "# Plan\n\nBody.\n" });

		const failure = store.saveFeedback(root, file.path, flood);

		await expect(failure).rejects.toBeInstanceOf(PlanTooLargeError);
		expect(readFileSync(file.path, "utf-8")).toBe("# Plan\n\nBody.\n");
	});

	test("reaches the page as 413 with the store's own sentence", async () => {
		const root = tempDir("pi-plan-write-");
		const store = createPlanStore(planRepoPi(root), { now: () => FIXED, deferred: planDeferred() });
		const file = await store.write(root, { title: "Tight", content: "# Plan\n\nBody.\n" });
		const rev = pageRevision(file.content);

		const saved = await saveOwnerAnnotations({ store, cwd: root, path: file.path, rev }, flood);

		expect(saved).toEqual({
			ok: false,
			status: 413,
			message: expect.stringContaining(`the limit is ${MAX_PLAN_BYTES}`),
		});
	});
});

describe("a save anchored to a revision", () => {
	test("is refused against another revision, and written against its own", async () => {
		const root = tempDir("pi-plan-write-");
		const store = createPlanStore(planRepoPi(root), { now: () => FIXED, deferred: planDeferred() });
		const file = await store.write(root, { title: "Anchored", content: "# Plan\n\nBody.\n" });

		await expect(
			store.saveFeedback(root, file.path, [{ anchor: 2, comment: "wrong" }], { expect: "0123456789ab" }),
		).rejects.toBeInstanceOf(PlanMovedError);
		expect(readFileSync(file.path, "utf-8")).toBe("# Plan\n\nBody.\n");

		// The revision the page would have posted: the text it rendered.
		const saved = await store.saveFeedback(root, file.path, [{ anchor: 2, comment: "right" }], {
			expect: pageRevision(file.content),
		});
		expect(saved.content).toContain("> [!REVIEW] right");
	});
});

describe("an owner's save of a reviewer's note", () => {
	test("flips the flag and keeps her words", async () => {
		const root = tempDir("pi-plan-write-");
		const store = createPlanStore(planRepoPi(root), { now: () => FIXED, deferred: planDeferred() });
		const file = await store.write(root, { title: "Settle", content: "# Plan\n\nBody." });
		// A reviewer posts first: a new plan's own body carries no markers, so the fixture is the
		// reviewer's write, the same path the page uses.
		await store.saveFeedback(root, file.path, [{ anchor: 2, author: "priya", comment: "why?" }], { author: "priya" });
		const posted = readFileSync(file.path, "utf-8");
		const note = readFeedback(posted).annotations[0];
		expect(note).toBeDefined();

		// The owner's write carries both lists: their own note and the reviewer's settlement.
		const saved = await store.saveFeedback(root, file.path, [
			{ ...note!, resolved: true },
			{ anchor: 2, comment: "owner note" },
		]);
		expect(saved.content).toContain("> [!REVIEW resolved] @priya: why?");
		expect(saved.content).toContain("> [!REVIEW] owner note");
		// The body is unchanged: the reviewer's line and the owner's note are both markers.
		expect(stripFeedback(saved.content)).toBe(stripFeedback(posted));
	});

	test("never rewrites her note when the payload's text differs", async () => {
		const root = tempDir("pi-plan-write-");
		const store = createPlanStore(planRepoPi(root), { now: () => FIXED, deferred: planDeferred() });
		const file = await store.write(root, { title: "Settle", content: "# Plan\n\nBody." });
		await store.saveFeedback(root, file.path, [{ anchor: 2, author: "priya", comment: "why?" }], { author: "priya" });
		const posted = readFileSync(file.path, "utf-8");
		const note = readFeedback(posted).annotations[0];

		const saved = await store.saveFeedback(root, file.path, [{ ...note!, comment: "rewritten", resolved: true }]);
		expect(saved.content).toBe(posted);
	});
});

describe("a step tick", () => {
	/** A plan body the composer accepts, with a two-item step list to tick. */
	const BODY = [
		"# Tick a step",
		"",
		"## Goal & Non-Goals",
		"The plan's steps show which are done.",
		"",
		"## Context & Reference Patterns",
		"Steps are read from the todo list and nowhere else.",
		"",
		"## Data & Interface Contracts",
		"",
		"— none: no interface moves in this plan",
		"",
		"## Not doing",
		"",
		"- Not touching the claims",
		"",
		"## Changes",
		"",
		"### `plans.ts`",
		"",
		"— list: one seam, and a third caller",
		"",
		"- One body-write seam, a third caller",
		"",
		"## Edge Cases & Failure Modes",
		"",
		"- A tick could move a digest; it does not",
		"",
		"## Definition of Done",
		"",
		"- A tick leaves the approval byte-identical — run: `bun test extensions/plan/plan-store-write.test.ts`",
		"",
		"## Approach",
		"",
		"- Fold the writers",
		"- Land the tick",
		"",
		"## File Changes",
		"",
		"- ~ `extensions/plan/plans.ts`",
		"",
	].join("\n");

	/** A composed plan, written and signed: the state a tick arrives into. */
	async function signed(root: string) {
		const store = createPlanStore(planRepoPi(root), { now: () => FIXED, deferred: planDeferred() });
		const composed = composeSchemaTwo({ content: BODY });
		if (!composed.ok) throw new Error(composed.message);
		const file = await store.write(root, { title: "Tick a step", content: composed.text });
		await store.setApproval(root, file.path, "2026-12-06T03:00:00.000Z");
		return { store, file };
	}

	/** The ledger the file carries, or a failure naming the line that would not read. */
	function ledgerOf(path: string) {
		const read = readLedger(readFileSync(path, "utf-8"));
		if (!read.ok) throw new Error(read.error.message);
		return read.ledger;
	}

	test("marks the step and leaves the approval byte-identical", async () => {
		// The whole design rests on this: a box is not a word, so the digests a person signed cannot
		// move — and the revision does not either, because a tick is not an edit.
		const root = tempDir("pi-plan-tick-");
		const { store, file } = await signed(root);
		const before = ledgerOf(file.path);

		const ticked = await store.markSteps(root, file.path, [{ step: 1, expected: "Fold the writers" }]);

		expect(ticked.content).toContain("- [x] Fold the writers");
		expect(ticked.content).toContain("- Land the tick");
		const after = ledgerOf(file.path);
		expect(after.sections).toEqual(before.sections);
		expect(after.approved).toEqual(before.approved);
		expect(after.revision).toBe(before.revision);
	});

	test("refuses a step whose words moved, and writes nothing", async () => {
		// A refinement renumbers the list; ticking the sentence that moved into that number is the
		// wrong write, so the whole batch is refused rather than half applied.
		const root = tempDir("pi-plan-tick-");
		const { store, file } = await signed(root);
		const before = readFileSync(file.path, "utf-8");

		await expect(store.markSteps(root, file.path, [{ step: 1, expected: "Fold something else" }])).rejects.toThrow(
			/no longer reads/,
		);
		expect(readFileSync(file.path, "utf-8")).toBe(before);
	});

	test("refuses a step past the list", async () => {
		const root = tempDir("pi-plan-tick-");
		const { store, file } = await signed(root);

		await expect(store.markSteps(root, file.path, [{ step: 9 }])).rejects.toThrow(/out of range/);
	});

	test("and a save in the same instant leave both", async () => {
		// The per-file queue is what makes this true: without it one write lands on the other's read.
		const root = tempDir("pi-plan-tick-");
		const { store, file } = await signed(root);

		await Promise.all([
			store.markSteps(root, file.path, [{ step: 2, expected: "Land the tick" }]),
			store.saveFeedback(root, file.path, [{ anchor: 2, comment: "a note" }]),
		]);

		const text = readFileSync(file.path, "utf-8");
		expect(text).toContain("- [x] Land the tick");
		expect(text).toContain("a note");
	});

	test("a save whose revision a tick overtook refuses rather than writing over it", async () => {
		// The page's own guard, stated as the cost the design accepts: a reviewer reloads, and the
		// tick he did not see is not silently undone by his save.
		const root = tempDir("pi-plan-tick-");
		const { store, file } = await signed(root);
		const page = pageRevision(readFileSync(file.path, "utf-8"));

		await store.markSteps(root, file.path, [{ step: 1 }]);

		await expect(store.saveFeedback(root, file.path, [], { expect: page })).rejects.toBeInstanceOf(PlanMovedError);
		expect(readFileSync(file.path, "utf-8")).toContain("- [x] Fold the writers");
	});
	describe("a claim tick", () => {
		test("leaves the approval and the ledger's revision where they were", async () => {
			// The box is not a word, so nothing the person signed may move — the same fact a step tick
			// rests on, asserted here because the claim writer is new code.
			const root = tempDir("pi-plan-tick-");
			const { store, file } = await signed(root);
			const before = ledgerOf(file.path);

			const ticked = await store.markChecks(root, file.path, [1]);

			expect(ticked.content).toContain("- [x] A tick leaves the approval byte-identical");
			const after = ledgerOf(file.path);
			expect(after.sections).toEqual(before.sections);
			expect(after.approved).toEqual(before.approved);
			expect(after.revision).toBe(before.revision);
		});

		test("refuses an index past the claims the file holds", async () => {
			const root = tempDir("pi-plan-tick-");
			const { store, file } = await signed(root);
			const before = readFileSync(file.path, "utf-8");

			await expect(store.markChecks(root, file.path, [9])).rejects.toThrow(/claims/);
			expect(readFileSync(file.path, "utf-8")).toBe(before);
		});
	});
});
