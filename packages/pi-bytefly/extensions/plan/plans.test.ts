/**
 * The plan store's directory walk: the summaries `/plans` reads, with the title, steps and lane a
 * plan file answers, the oversize row it keeps without reading, and the names it never lists.
 *
 * Characterisation for `createPlanStore.index` before the read model moves out of `plans.ts`.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import { LEDGER_SCHEMA, renderLedger } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import type { StoreRepo } from "@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts";
import { createPlanStore, MAX_PLAN_BYTES } from "./plans.ts";
import type { PlanDeferred } from "./types.ts";

const ENV_KEYS = ["PI_CODING_AGENT_DIR", "PI_WORKTREE_ROOT", "PI_WORKTREE_MAIN"] as const;

/** A plan body with this build's ledger, so the file is one the reader accepts. */
function planWithLedger(body: string): string {
	return `${body}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 2, sections: {}, deviations: [] })}`;
}

/** The store's deferred modules, as the runtime wires them. */
function testDeferred(): PlanDeferred {
	return {
		planFiles: lazy(() => import("./plan-files.ts")),
		planCompose: lazy(() => import("./plan-compose.ts")),
		planFile: lazy(() => import("@gavin-hu/pi-bytefly/lib/record/plans/plan-file.ts")),
		prune: lazy(() => import("./prune.ts")),
		storePaths: lazy(() => import("@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts")),
		planConfig: lazy(() => import("./config.ts")),
		planNote: lazy(() => import("./plan-note.ts")),
	};
}

describe("the plan store index", () => {
	let base = "";
	let repoDir = "";
	let agentDir = "";
	let repo: StoreRepo;
	const previous = new Map<string, string | undefined>();

	beforeEach(() => {
		base = mkdtempSync(join(tmpdir(), "pi-plan-store-"));
		repoDir = join(base, "repo");
		agentDir = join(base, "agent");
		mkdirSync(repoDir, { recursive: true });
		mkdirSync(agentDir, { recursive: true });
		for (const key of ENV_KEYS) previous.set(key, process.env[key]);
		process.env.PI_CODING_AGENT_DIR = agentDir;
		delete process.env.PI_WORKTREE_ROOT;
		delete process.env.PI_WORKTREE_MAIN;
		repo = { root: repoDir, key: "test-key", fromGit: false };
	});

	afterEach(() => {
		for (const [key, value] of previous) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
		rmSync(base, { recursive: true, force: true });
	});

	test("lists the directory with parsed titles, steps and state, newest first", async () => {
		let clock = new Date(2026, 0, 1, 10, 0);
		const store = createPlanStore({} as ExtensionAPI, {
			now: () => clock,
			deferred: testDeferred(),
			repo,
		});
		const firstContent = planWithLedger("# First\n\n## Steps\n\n- [x] one\n- [ ] two");
		const earlier = await store.write(repoDir, { title: "First", content: firstContent });
		clock = new Date(2026, 0, 2, 10, 0);
		const latest = await store.write(repoDir, {
			title: "Second",
			content: planWithLedger("# Second\n\n## Notes\n\nplain"),
		});
		const dir = await store.dirFor(repoDir);
		writeFileSync(join(dir, ".ignored.md"), "# Ignored\n");
		writeFileSync(join(dir, "notes.txt"), "not a plan");

		const rows = await store.index(repoDir);
		expect(rows.map((row) => row.title)).toEqual(["Second", "First"]);
		const second = rows[0];
		const first = rows[1];
		expect(second?.path).toBe(latest.path);
		expect(second?.state).toBe("unsigned");
		expect(second?.steps).toEqual({ done: 0, total: 0 });
		expect(first?.path).toBe(earlier.path);
		expect(first?.steps).toEqual({ done: 1, total: 2 });
		expect(first?.bytes).toBe(Buffer.byteLength(firstContent, "utf8"));
	});

	test("marks an oversize plan without reading it, and skips a symlink", async () => {
		const store = createPlanStore({} as ExtensionAPI, { deferred: testDeferred(), repo });
		const dir = await store.dirFor(repoDir);
		mkdirSync(dir, { recursive: true });
		const big = join(dir, "2026-01-01-0000-big.md");
		writeFileSync(big, "x".repeat(MAX_PLAN_BYTES + 1));
		const real = await store.write(repoDir, { title: "Real", content: planWithLedger("# Real\n\n") });
		const link = join(dir, "2026-01-01-0001-link.md");
		symlinkSync(real.path, link);

		const rows = await store.index(repoDir);
		const bigRow = rows.find((row) => row.path === big);
		expect(bigRow?.oversize).toBe(true);
		expect(bigRow?.state).toBe("unrecorded");
		expect(bigRow?.steps).toBeUndefined();
		expect(bigRow?.record?.message).toContain(String(MAX_PLAN_BYTES));
		expect(rows.some((row) => row.path === link)).toBe(false);
		const realRow = rows.find((row) => row.path === real.path);
		expect(realRow?.title).toBe("Real");
		expect(realRow?.state).toBe("unsigned");
	});
});
