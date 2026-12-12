/**
 * Where a repository's plans live, and what the store lists.
 *
 * The keyed directory a plan lands in (and the legacy store it may have to move out of), a
 * read by the ref a plan names, and the index's order, skips and limits.
 */

import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { createPlanStore, MAX_PLAN_BYTES } from "./plans.ts";
import { LEDGER_SCHEMA, renderLedger } from "./ledger.ts";
import { ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { useEnv } from "../../../../test/helpers/env.ts";
import { repoKeyOf } from "@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts";
import { shortenPath } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { withEnv } from "../../../../test/helpers/env.ts";
import {
	fixedPlanDate,
	planAgentRoot,
	planDeferred,
	planNoRepoPi,
	planStoreDir,
	planStoreFor,
	planTempRoot,
	planWorktreePi,
} from "../../../../test/helpers/fixtures/plan.ts";
import { symlinkTest } from "../../../../test/helpers/platform.ts";

const FIXED = fixedPlanDate();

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

/** The store one repository's plans land in. */
function storeDir(root: string): string {
	return planStoreDir(AGENT, root);
}

describe("plan store — directory resolution", () => {
	test("files a repository's plans in the agent directory keyed by its common git dir", async () => {
		const root = planTempRoot();
		expect(await planStoreFor(root).dirFor(root)).toBe(storeDir(root));
	});

	test("files a directory outside a repository under a local- name in the one layout", async () => {
		const store = createPlanStore(planNoRepoPi(), { now: () => FIXED, deferred: planDeferred() });
		expect(await store.dirFor(process.cwd())).toBe(join(AGENT, "repos", `local-${repoKeyOf(process.cwd())}`, "plans"));
	});

	test("is the same store from the main checkout and from a worktree", async () => {
		const main = planTempRoot();
		const worktree = planTempRoot();
		const store = createPlanStore(planWorktreePi(main, worktree), { now: () => FIXED, deferred: planDeferred() });

		expect(await store.dirFor(main)).toBe(storeDir(main));
		await withEnv({ [ENV_ROOT]: worktree }, async () => {
			expect(await store.dirFor(main)).toBe(storeDir(main));
		});
	});

	test("writes from a worktree into the shared store and shows the path from home", async () => {
		const main = planTempRoot();
		const worktree = planTempRoot();
		const store = createPlanStore(planWorktreePi(main, worktree), { now: () => FIXED, deferred: planDeferred() });

		await withEnv({ [ENV_ROOT]: worktree }, async () => {
			const file = await store.write(main, { title: "Add rate limiting", content: "# Plan\n1. Do it" });
			expect(file.path).toStartWith(storeDir(main));
			expect(existsSync(file.path)).toBe(true);
			expect(file.relativePath).toBe(shortenPath(file.path));
		});
	});

	test("moves a store an older version kept in the checkout, once", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const legacy = join(root, ".pi", "plans");
		mkdirSync(legacy, { recursive: true });
		writeFileSync(join(legacy, "2026-10-01-0900-old.md"), "# Old\n- [ ] one");
		writeFileSync(join(legacy, ".gitignore"), "*\n");

		const dir = await store.dirFor(root);

		expect(store.takeNotice()).toContain("Moved 1 plan");
		expect(existsSync(join(legacy, "2026-10-01-0900-old.md"))).toBe(false);
		expect(existsSync(join(dir, "2026-10-01-0900-old.md"))).toBe(true);
		expect(existsSync(legacy)).toBe(false);
		// The notice is one-shot: nothing repeats it on the next turn.
		expect(store.takeNotice()).toBeUndefined();
	});

	test("suffixes a legacy plan instead of overwriting one already in the store", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const dir = storeDir(root);
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "2026-10-01-0900-old.md"), "current");
		const legacy = join(root, ".pi", "plans");
		mkdirSync(legacy, { recursive: true });
		writeFileSync(join(legacy, "2026-10-01-0900-old.md"), "ancient");

		await store.dirFor(root);

		expect(readFileSync(join(dir, "2026-10-01-0900-old.md"), "utf-8")).toBe("current");
		expect(readFileSync(join(dir, "2026-10-01-0900-old-2.md"), "utf-8")).toBe("ancient");
	});

	test("leaves a legacy directory that still holds something else", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const legacy = join(root, ".pi", "plans");
		mkdirSync(legacy, { recursive: true });
		writeFileSync(join(legacy, "notes.txt"), "mine");

		await store.dirFor(root);

		expect(existsSync(join(legacy, "notes.txt"))).toBe(true);
		expect(store.takeNotice()).toBeUndefined();
	});
});

describe("plan store — read", () => {
	test("reads a written plan back", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const file = await store.write(root, { title: "Round trip", content: "# Hello" });
		const read = await store.read(root, file.path);
		expect(read?.content).toBe("# Hello");
	});

	test("returns undefined for a missing or outside path", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		expect(await store.read(root, join(root, "nope.md"))).toBeUndefined();
		expect(await store.read(root, join(root, "..", "escape.md"))).toBeUndefined();
		writeFileSync(join(root, "outside.md"), "secret");
		expect(await store.read(root, join(root, "outside.md"))).toBeUndefined();
	});

	test("accepts a path relative to the store, and the ~/ form it displays", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const file = await store.write(root, { title: "Relative", content: "body" });
		expect(existsSync(file.path)).toBe(true);
		expect((await store.read(root, basename(file.path)))?.content).toBe("body");
		expect((await store.read(root, file.relativePath))?.content).toBe("body");
	});
});

describe("plan store — index", () => {
	/** Write a plan file directly, so the test controls the name and mtime. */
	function seed(root: string, name: string, content: string, mtimeSeconds: number, dir = storeDir(root)): string {
		mkdirSync(dir, { recursive: true });
		const path = join(dir, name);
		writeFileSync(path, content);
		utimesSync(path, mtimeSeconds, mtimeSeconds);
		return path;
	}

	test("lists plans newest first with their title, steps, and bytes", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const old = seed(root, "2026-10-01-0900-old.md", "# Old plan\n\n## Steps\n- [x] one\n- [ ] two", 1_700_000_000);
		const fresh = seed(root, "2026-10-02-0900-fresh.md", "# Fresh plan\n\n## Steps\n- [x] only", 1_700_000_500);

		const rows = await store.index(root);

		expect(rows.map((row) => row.path)).toEqual([fresh, old]);
		expect(rows[0]).toMatchObject({ title: "Fresh plan", steps: { done: 1, total: 1 } });
		expect(rows[1]).toMatchObject({ title: "Old plan", steps: { done: 1, total: 2 } });
		expect(rows[0]?.relativePath).toBe(shortenPath(rows[0]?.path ?? ""));
		expect(rows[0]?.bytes).toBeGreaterThan(0);
		expect(rows[0]?.modified).toBeCloseTo(1_700_000_500_000, -3);
	});

	test("falls back to the file-name slug when a plan has no heading", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		seed(root, "2026-10-01-0900-slugged-title.md", "- one\n- two", 1_700_000_000);

		const [row] = await store.index(root);

		expect(row?.title).toBe("slugged-title");
		// The list is prose here: only a `Steps` section counts, so the row promises nothing.
		expect(row?.steps).toEqual({ done: 0, total: 0 });
	});

	test("lists an over-limit file without reading it", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const big = "# Huge\n" + "x".repeat(MAX_PLAN_BYTES);
		seed(root, "2026-10-01-0900-huge.md", big, 1_700_000_000);

		const [row] = await store.index(root);

		expect(row).toMatchObject({ title: "huge", oversize: true, bytes: big.length });
		expect(row?.steps).toBeUndefined();
	});

	test("skips the directory's own files, other extensions, and directories", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const kept = seed(root, "2026-10-01-0900-kept.md", "# Kept", 1_700_000_000);
		const dir = storeDir(root);
		writeFileSync(join(dir, ".nearby"), "state");
		writeFileSync(join(dir, "notes.txt"), "not a plan");
		mkdirSync(join(dir, "sub.md"));

		expect((await store.index(root)).map((row) => row.path)).toEqual([kept]);
	});

	symlinkTest("skips a symlinked plan", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		const kept = seed(root, "2026-10-01-0900-kept.md", "# Kept", 1_700_000_000);
		const dir = storeDir(root);
		const outside = join(root, "outside.md");
		writeFileSync(outside, "# Outside");
		symlinkSync(outside, join(dir, "link.md"));

		expect((await store.index(root)).map((row) => row.path)).toEqual([kept]);
	});

	test("indexes the repository's one store from either checkout", async () => {
		const main = planTempRoot();
		const worktree = planTempRoot();
		seed(main, "2026-10-01-0900-main.md", "# Main checkout plan", 1_700_000_000);
		const own = seed(worktree, "2026-10-02-0900-worktree.md", "# Worktree plan", 1_700_000_500, storeDir(main));
		// Both checkouts share one key, so a plan written in either is a plan in both.
		const store = createPlanStore(planWorktreePi(main, worktree), { now: () => FIXED, deferred: planDeferred() });

		const rows = await store.index(worktree);

		expect(rows.map((row) => row.path)).toEqual([own, join(storeDir(main), "2026-10-01-0900-main.md")]);
		expect(rows[0]?.title).toBe("Worktree plan");
	});

	test("lists nothing before any plan is written", async () => {
		const root = planTempRoot();
		expect(await planStoreFor(root).index(root)).toEqual([]);
	});
});

describe("the close a row states", () => {
	test("is the merge and the claims left unproven, with the claims the plan holds", async () => {
		const root = planTempRoot();
		const store = planStoreFor(root);
		// A ledger written by hand: what a landing stamps, without needing a landing.
		const content = [
			"# A closed plan",
			"",
			"## Goal",
			"It landed.",
			"",
			"## Verification",
			"— keeps: one claim → one claim",
			"",
			"- [ ] One claim — judged",
			"- [ ] Another claim — judged",
			"",
			renderLedger({
				schema: LEDGER_SCHEMA,
				revision: 1,
				sections: {},
				deviations: [],
				closed: { at: "2026-12-06T03:00:00.000Z", unproven: ["aaaaaaa"], merge: "6982455d7e1" },
			}),
		].join("\n");
		const file = await store.write(root, { title: "A closed plan", content });

		const [row] = await store.index(root);

		expect(row?.state).toBe("closed");
		expect(row?.close).toEqual({ unproven: 1, merge: "6982455d7e1", checks: 2 });
		// The plan owns those bytes; the row names the file the store wrote.
		expect(row?.path).toBe(file.path);
	});
});
