/**
 * How a plan reaches the disk: the name a new one claims, and the turn a plan's edits take.
 *
 * Two races live here. Across processes, two sessions writing one title in the same minute
 * used to land on one file, because the name was probed and then renamed over; inside one
 * process, a save and a `steps` tick could each write back the copy the other had already
 * replaced. Both are proved against the shipped functions rather than described.
 */

import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { scratchDir, useEnv } from "../../test/helpers/env.ts";
import { fixedPlanDate, planDeferred, planRepoPi } from "../../test/helpers/fixtures/plan.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import { createAtomic, keepRevision, removePlanFile } from "./plan-files.ts";
import { createPlanStore } from "./plans.ts";
import { LEDGER_SCHEMA, renderLedger } from "./ledger.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** One agent directory for this file, so no test writes into the developer's own. */
const AGENT = realpathSync.native(mkdtempSync(join(tmpdir(), "pi-plan-files-agent-")));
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

/** A store in a fresh repository rooted at `root`, with a frozen clock. */
function repoStore(root: string) {
	return createPlanStore(planRepoPi(root), { now: () => fixedPlanDate(), deferred: planDeferred() });
}

describe("a new plan's name", () => {
	test("is claimed, not probed: an existing plan is never replaced", () => {
		const dir = realpathSync.native(scratchDir(temps, "pi-plan-files-"));
		const base = "2026-10-08-1530-fix-the-limiter";
		writeFileSync(join(dir, `${base}.md`), "somebody else's plan\n");

		const path = createAtomic(dir, base, "mine\n");

		expect(path).toBe(join(dir, `${base}-2.md`));
		expect(readFileSync(join(dir, `${base}.md`), "utf-8")).toBe("somebody else's plan\n");
		expect(readFileSync(path, "utf-8")).toBe("mine\n");
	});

	test("survives a rival claiming the name in the window between the write and the link", () => {
		const dir = realpathSync.native(scratchDir(temps, "pi-plan-files-"));
		const base = "2026-10-08-1530-fix-the-limiter";
		// Exactly the cross-process race: the other session gets there first, after this one
		// has already decided which name is free. A probe-then-rename replaced that plan.
		const path = createAtomic(dir, base, "mine\n", {
			beforeLink: () => writeFileSync(join(dir, `${base}.md`), "theirs\n"),
		});

		expect(path).toBe(join(dir, `${base}-2.md`));
		expect(readFileSync(join(dir, `${base}.md`), "utf-8")).toBe("theirs\n");
		expect(readFileSync(path, "utf-8")).toBe("mine\n");
	});

	test("names the temp as a dotfile while it exists", () => {
		const dir = realpathSync.native(scratchDir(temps, "pi-plan-files-"));
		const base = "2026-10-08-1530-hidden";
		const seen: string[] = [];
		createAtomic(dir, base, "hidden\n", {
			// The seam runs after the text is on disk and before the name is claimed: the one moment
			// the temp exists and the plan does not.
			beforeLink: () => seen.push(...readdirSync(dir)),
		});

		// The name comes from `tempPathFor(path, { hidden: true })` now, so this is what stops a
		// migration quietly giving a person a visible half-written file in their plans directory.
		expect(seen).toHaveLength(1);
		expect(seen[0]).toMatch(/^\..*\.tmp$/);
		expect(seen[0]).toContain(base);
		expect(readdirSync(dir)).toEqual([`${base}.md`]);
	});

	test("leaves no temp file behind, on the way out or on a failure", () => {
		const dir = realpathSync.native(scratchDir(temps, "pi-plan-files-"));
		const base = "2026-10-08-1530-one";
		createAtomic(dir, base, "one\n");
		expect(readdirSync(dir)).toEqual([`${base}.md`]);

		// A directory that does not exist is not EEXIST: the failure is the caller's to see.
		expect(() => createAtomic(join(dir, "missing"), base, "two\n")).toThrow();
		expect(readdirSync(dir)).toEqual([`${base}.md`]);
	});

	test("is what a store's own create uses, so one minute's tie is two plans", async () => {
		const root = realpathSync.native(scratchDir(temps, "pi-plan-store-"));
		const store = repoStore(root);

		const first = await store.write(root, { title: "Fix the limiter", content: "first\n" });
		const second = await store.write(root, { title: "Fix the limiter", content: "second\n" });

		expect(first.path).not.toBe(second.path);
		expect(readFileSync(first.path, "utf-8")).toBe("first\n");
		expect(readFileSync(second.path, "utf-8")).toBe("second\n");
	});
});

describe("a plan's edits take turns", () => {
	test("an approval and a comment save fired together both land", async () => {
		const root = realpathSync.native(scratchDir(temps, "pi-plan-store-"));
		const store = repoStore(root);
		const ledger = renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [] });
		const plan = await store.write(root, {
			title: "Two writers",
			content: `## Execution Steps\n- [ ] One\n- [ ] Two\n\n## Notes\nGreen.\n\n${ledger}`,
		});

		await Promise.all([
			store.write(root, {
				title: "Two writers",
				content: `second\n\n## Execution Steps\n- [ ] Two\n\n${ledger}`,
				planPath: plan.path,
			}),
			store.saveFeedback(root, plan.path, [{ at: "2026-12-09T10:00:00.000Z", section: "steps", text: "Looks right" }]),
		]);

		const after = readFileSync(plan.path, "utf-8");
		// Each write rebuilt the file from its own read; without the queue one of them wrote a
		// copy that predated the other and the later write discarded it.
		expect(after).toContain("second");
		expect(after).toContain("Looks right");
	});

	test("two plans do not wait on each other", async () => {
		const root = realpathSync.native(scratchDir(temps, "pi-plan-store-"));
		const store = repoStore(root);
		const first = await store.write(root, { title: "First", content: "## Execution Steps\n- [ ] One\n" });
		const second = await store.write(root, { title: "Second", content: "## Execution Steps\n- [ ] One\n" });

		const [a, b] = await Promise.all([
			store.write(root, { title: "First", content: "first again\n", planPath: first.path }),
			store.write(root, { title: "Second", content: "second again\n", planPath: second.path }),
		]);

		expect(a.content).toContain("first again");
		expect(b.content).toContain("second again");
		expect(readFileSync(first.path, "utf-8")).toContain("first again");
		expect(readFileSync(second.path, "utf-8")).toContain("second again");
	});
});

describe("a plan's revision chain", () => {
	test("is the files that plan wrote, not its neighbour's whose slug begins the same", () => {
		// `draft` and `draft-r1` sit in one directory, and `draft-r1`'s revisions begin with
		// `.draft-r`: a prefix match handed them to `draft`'s chain, whose prune then deleted
		// the neighbour's history as its own grew.
		const dir = realpathSync.native(scratchDir(temps, "pi-plan-chain-"));
		const plan = join(dir, "2026-10-08-1530-draft.md");
		const neighbour = join(dir, ".2026-10-08-1530-draft-r1-r001.md");
		writeFileSync(plan, "v1");
		writeFileSync(neighbour, "the neighbour's own history");

		for (let round = 0; round < 7; round++) keepRevision(plan, `copy ${round}`);

		expect(readFileSync(neighbour, "utf-8")).toBe("the neighbour's own history");
		// And this plan's own chain is its own: numbered from 001, and pruned to the newest few.
		const mine = readdirSync(dir).filter(
			(name) => name.startsWith(".2026-10-08-1530-draft-r") && name !== ".2026-10-08-1530-draft-r1-r001.md",
		);
		expect(mine).toHaveLength(5);
		expect(mine).toContain(".2026-10-08-1530-draft-r007.md");
	});
});

describe("removing a plan", () => {
	test("takes the plan and the chain it wrote, and leaves the neighbour's chain", () => {
		const dir = realpathSync.native(scratchDir(temps, "pi-plan-remove-"));
		const plan = join(dir, "2026-10-08-1530-gone.md");
		const neighbour = join(dir, ".2026-10-08-1530-gone-r1-r001.md");
		writeFileSync(plan, "the plan");
		writeFileSync(neighbour, "the neighbour's own history");
		for (let round = 0; round < 3; round++) keepRevision(plan, `copy ${round}`);

		expect(removePlanFile(plan)).toEqual({ removed: "2026-10-08-1530-gone.md", revisions: 3 });
		// Only the neighbour's own history is left: the base named a chain of its own.
		expect(readdirSync(dir)).toEqual([".2026-10-08-1530-gone-r1-r001.md"]);
	});

	test("answers nothing for a plan that is already gone", () => {
		const dir = realpathSync.native(scratchDir(temps, "pi-plan-remove-gone-"));
		expect(removePlanFile(join(dir, "2026-10-08-1530-missing.md"))).toBeUndefined();
	});
});

describe("a store's removal", () => {
	test("takes the plan and the revisions it wrote, and leaves the neighbour's chain", async () => {
		const root = realpathSync.native(scratchDir(temps, "pi-plan-store-remove-"));
		const store = repoStore(root);
		const file = await store.write(root, { title: "Gone", content: "the plan" });
		const dir = await store.dirFor(root);
		const stem = basename(file.path).replace(/\.md$/, "");
		writeFileSync(join(dir, `.${stem}-r001.md`), "the text this plan replaced");
		writeFileSync(join(dir, `.${stem}-r1-r001.md`), "a neighbour's history");

		const removed = await store.remove(root, file.path);

		expect(removed).toEqual({ removed: basename(file.path), revisions: 1 });
		expect(existsSync(file.path)).toBe(false);
		expect(existsSync(join(dir, `.${stem}-r001.md`))).toBe(false);
		// The chain rule is the plan's own name: a slug that merely begins the same is not it.
		expect(existsSync(join(dir, `.${stem}-r1-r001.md`))).toBe(true);
	});

	test("removes nothing outside the store, and answers nothing there", async () => {
		const root = realpathSync.native(scratchDir(temps, "pi-plan-store-remove-"));
		const store = repoStore(root);
		const outside = join(root, "outside.md");
		writeFileSync(outside, "secret");

		expect(await store.remove(root, outside)).toBeUndefined();
		expect(await store.remove(root, join(root, "..", "escape.md"))).toBeUndefined();
		expect(readFileSync(outside, "utf-8")).toBe("secret");
	});
});
