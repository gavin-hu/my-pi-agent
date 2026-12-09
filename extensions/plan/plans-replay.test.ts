/**
 * What a refinement left behind, and what changed.
 *
 * The revision chain a rewrite keeps, the baseline digests a review compares against, and the
 * block and section diffs that comparison draws.
 */

import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { blockChangeMarks, changedBlocks, changedSections, type SectionDigest, sectionDigests } from "./doc/digest.ts";
import { useEnv } from "../../test/helpers/env.ts";
import { planAgentRoot, planStoreFor, planTempRoot } from "../../test/helpers/fixtures/plan.ts";

/** One agent directory for this file: plans live outside the project, so no case reaches the real one. */
const AGENT = planAgentRoot();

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

describe("plan store — the revision a refinement replaced", () => {
	test("keeps the text a refinement replaced, verbatim, beside the plan", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const first = await store.write(root, { title: "Refine", content: "v1\n" });
		const refined = await store.write(root, { title: "Refine", content: "v2\n", planPath: first.path });

		// The revision is a dotfile: the plan's own name with its number, so the pair sorts
		// together and no scan mistakes one for a plan.
		expect(refined.replaced?.path).toBe(join(dirname(first.path), `.${basename(first.path, ".md")}-r001.md`));
		expect(readFileSync(refined.replaced?.path ?? "", "utf-8")).toBe("v1\n");
		expect(readFileSync(first.path, "utf-8")).toBe("v2\n");
		// What a first write leaves behind is nothing: there was no text to replace.
		expect(first.replaced).toBeUndefined();
	});

	test("keeps the comments as the reviewer left them, not the carried ones", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const first = await store.write(root, { title: "Refine", content: "# Plan\n\n## Execution Steps\n\n- One\n" });
		await store.saveFeedback(root, first.path, [
			{ block: "## Execution Steps", text: "split this", author: "reviewer", createdAt: 1 } as never,
		]);
		const reviewed = readFileSync(first.path, "utf-8");
		const refined = await store.write(root, {
			title: "Refine",
			content: "# Plan\n\n## Execution Steps\n\n- One\n- Two\n",
			planPath: first.path,
		});

		// The revision is what the reviewer read — markers and all — so a comment carried
		// onto a block that moved can be checked against the text it was written on.
		expect(readFileSync(refined.replaced?.path ?? "", "utf-8")).toBe(reviewed);
	});

	test("numbers the chain, and keeps only the newest few", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const first = await store.write(root, { title: "Chain", content: "v1" });
		const prefix = `.${basename(first.path, ".md")}-r`;
		for (let revision = 1; revision <= 8; revision++) {
			await store.write(root, { title: "Chain", content: `v${revision + 1}`, planPath: first.path });
		}

		const dir = await store.dirFor(root);
		const kept = readdirSync(dir)
			.filter((name) => name.startsWith(prefix))
			.sort();
		// Five, newest last: the chain is a chain, and it does not grow with the afternoon.
		expect(kept).toEqual(["004.md", "005.md", "006.md", "007.md", "008.md"].map((suffix) => `${prefix}${suffix}`));
		// The newest revision is the text the last refinement replaced.
		expect(readFileSync(join(dir, `${prefix}008.md`), "utf-8")).toBe("v8");
	});

	test("a refinement that changed nothing keeps nothing, and leaves no chain behind", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const first = await store.write(root, { title: "Same", content: "v1\n" });

		const again = await store.write(root, { title: "Same", content: "v1\n", planPath: first.path });

		// The copy would be the plan itself, so the chain stays empty instead of filling
		// with identical revisions.
		expect(again.replaced).toBeUndefined();
		const dir = await store.dirFor(root);
		expect(readdirSync(dir).sort()).toEqual([basename(first.path)]);
	});

	test("a revision is not a plan: no scan lists it, and no plan_path opens it", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const first = await store.write(root, { title: "Hidden", content: "v1" });
		const refined = await store.write(root, { title: "Hidden", content: "v2", planPath: first.path });

		expect((await store.index(root)).map((one) => one.path)).toEqual([first.path]);
		expect(await store.read(root, refined.replaced?.path ?? "")).toBeUndefined();
	});
});

describe("the baseline's block digests", () => {
	/** One section's content-block digests, in order: what a later review compares against. */
	const blocksOf = (plan: string): string[] => sectionDigests(plan)[0]?.blocks ?? [];

	test("carries one digest per content block, and none for a blank separator", () => {
		const spaced = ["## Execution Steps", "- [ ] One", "", "- [ ] Two"].join("\n");
		// A blank line is a separator, not content: adding one has not changed the plan.
		expect(blocksOf(spaced)).toHaveLength(3);
		expect(blocksOf(["## Execution Steps", "- [ ] One", "- [ ] Two"].join("\n"))).toHaveLength(3);
	});

	test("gives each block a short digest beside the section's own", () => {
		const [section] = sectionDigests(["## Execution Steps", "- [ ] One"].join("\n"));
		expect(section?.blocks?.[0]).toMatch(/^[0-9a-f]{8}$/);
		expect(section?.digest).toMatch(/^[0-9a-f]{64}$/);
	});
});

describe("plan text — changed blocks", () => {
	const plan = ["## Execution Steps", "- [ ] One", "- [ ] Two", "- [ ] Three"].join("\n");
	const prior = (): string[] => sectionDigests(plan)[0]?.blocks ?? [];
	const current = (text: string): string[] => sectionDigests(text)[0]?.blocks ?? [];

	test("marks only the block that was edited", () => {
		const marks = changedBlocks(prior(), current(plan.replace("- [ ] Two", "- [ ] Two, revised")));
		// The heading is block 0, so the second step is block 2.
		expect(marks).toEqual({ changed: [2], removed: 0 });
	});

	test("marks an inserted block and leaves the rest alone", () => {
		const inserted = plan.replace("- [ ] Two", "- [ ] One and a half\n- [ ] Two");
		expect(changedBlocks(prior(), current(inserted)).changed).toEqual([2]);
	});

	test("counts a block that left without marking anything", () => {
		const marks = changedBlocks(prior(), current(plan.replace("- [ ] Two\n", "")));
		expect(marks).toEqual({ changed: [], removed: 1 });
	});

	test("marks nothing for an identical plan", () => {
		expect(changedBlocks(prior(), current(plan))).toEqual({ changed: [], removed: 0 });
	});

	test("marks nothing against a baseline with no block digests", () => {
		// A baseline written before block marks is honoured at the depth it can be: the
		// section dot the terminal review uses, and no guessed block marks.
		expect(changedBlocks(undefined, current(plan))).toEqual({ changed: [], removed: 0 });
	});
});

describe("plan text — block marks for the page", () => {
	const before = ["# Plan", "## Goal", "Ship it.", "## Execution Steps", "- [ ] One", "- [ ] Two"].join("\n");
	const baseline = (): SectionDigest[] => sectionDigests(before);

	test("names the lines the page draws, not the section's own offsets", () => {
		const after = before.replace("- [ ] Two", "- [ ] Two, revised");
		// The heading of `# Plan` is line 0 and the Steps heading line 3, so the edited second
		// step of that section is line 5 of the document.
		expect(blockChangeMarks(baseline(), after)).toEqual({ starts: [5], removed: {}, compared: true });
	});

	test("marks every block of a section the baseline never held", () => {
		// Adding a section is a refinement, not a failed comparison: its blocks are all new,
		// and the rest of the plan still compares. Treating it as uncomparable disabled the
		// page's whole Changed view with the wrong reason.
		const after = `${before}\n## Edge Cases & Failure Modes\n\n- stale reads\n`;
		const marks = blockChangeMarks(baseline(), after);
		expect(marks.starts).toEqual([6, 8]);
		expect(marks.compared).toBe(true);
	});

	test("marks a renamed section, because its heading is new text", () => {
		const marks = blockChangeMarks(baseline(), before.replace("## Execution Steps", "## Stages"));
		expect(marks.starts).toEqual([3, 4, 5]);
		expect(marks.compared).toBe(true);
	});

	test("counts what a section lost, and marks nothing for it", () => {
		const after = ["# Plan", "## Goal", "Ship it.", "## Execution Steps", "- [ ] One"].join("\n");
		const marks = blockChangeMarks(baseline(), after);
		expect(marks.removed).toEqual({ 3: 1 });
		expect(marks.starts).toEqual([]);
	});

	test("says it cannot compare a baseline written before block digests", () => {
		// The one case that clears the flag: the baseline has section digests but no block
		// digests, so a guess at which block moved would be worse than saying so.
		const aged = baseline().map((section) => ({ title: section.title, digest: section.digest }));
		expect(blockChangeMarks(aged, before)).toEqual({ starts: [], removed: {}, compared: false });
	});
});

describe("plan text — changed sections", () => {
	const before = ["# Plan", "## Goal", "Ship it.", "## Execution Steps", "- [ ] One"].join("\n");
	/** Just the flags, in document order; the section each one belongs to is pinned below. */
	const flags = (baseline: SectionDigest[] | undefined, current: string): boolean[] =>
		changedSections(baseline, current).map((mark) => mark.changed);

	test("hands each flag back with its own section", () => {
		const marks = changedSections(sectionDigests(before), before.replace("Ship it.", "Ship it well."));
		expect(marks.map((mark) => [mark.section.title, mark.changed])).toEqual([
			["Plan", false],
			["Goal", true],
			["Execution Steps", false],
		]);
	});

	test("returns nothing for an identical plan", () => {
		expect(flags(sectionDigests(before), before)).toEqual([false, false, false]);
	});

	test("marks a section whose text changed", () => {
		expect(flags(sectionDigests(before), before.replace("Ship it.", "Ship it well."))).toEqual([false, true, false]);
	});

	test("marks a new section but not a removed one", () => {
		expect(flags(sectionDigests(before), `${before}\n## Edge Cases & Failure Modes\n- stale reads`)).toEqual([
			false,
			false,
			false,
			true,
		]);
		// The array follows the current plan, so a dropped section only shortens it.
		expect(flags(sectionDigests(before), ["# Plan", "## Goal", "Ship it."].join("\n"))).toEqual([false, false]);
	});

	test("flags a duplicate title by occurrence, not by title", () => {
		const previous = ["## Execution Steps", "- One", "## Execution Steps", "- Two"].join("\n");
		// Only the second occurrence changed, so only it is flagged.
		expect(
			flags(sectionDigests(previous), ["## Execution Steps", "- One", "## Execution Steps", "- Two more"].join("\n")),
		).toEqual([false, true]);
	});

	test("normalizes an emphasized heading", () => {
		expect(flags(sectionDigests(["## **Goal**", "Old"].join("\n")), ["## Goal", "New"].join("\n"))).toEqual([true]);
	});

	test("flags a renamed heading even when its body is unchanged", () => {
		// The baseline is keyed by heading text, which is why `write` asks a
		// refinement to keep its headings: a rename has no digest to compare against.
		expect(flags(sectionDigests(["## Approach", "Ship it."].join("\n")), ["## Design", "Ship it."].join("\n"))).toEqual(
			[true],
		);
	});

	test("flags nothing on a first review", () => {
		// A plan this branch never showed has no baseline; every section is new, and
		// marking them all would claim the whole plan changed.
		expect(flags(undefined, before)).toEqual([false, false, false]);
	});

	test("a tab and its four spaces are the same content", () => {
		const tabbed = ["## Execution Steps", "- [ ] one", "- [ ] two"].join("\n").replace("- [ ] ", "-\t");
		expect(flags(sectionDigests(tabbed), tabbed.replace(/\t/g, "    "))).toEqual([false]);
	});

	test("a stored review comment is not an edit", () => {
		const plan = ["# Plan", "## Goal", "Ship it."].join("\n");
		const commented = ["# Plan", "## Goal", "Ship it.", "> [!REVIEW] make it concrete"].join("\n");
		expect(flags(sectionDigests(commented), plan)).toEqual([false, false]);
	});
});
