/**
 * The team readiness contribution: its row follows the registered and active tools and the repo
 * state.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ReadinessCollectFacts } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { teamReadinessRow } from "./readiness.ts";

let dir = "";
let previousRoot: string | undefined;
let previousCheckout: string | undefined;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "pi-team-readiness-"));
	previousRoot = process.env.PI_WORKTREE_ROOT;
	previousCheckout = process.env.PI_WORKTREE_MAIN;
	delete process.env.PI_WORKTREE_ROOT;
	delete process.env.PI_WORKTREE_MAIN;
});

afterEach(() => {
	if (previousRoot === undefined) delete process.env.PI_WORKTREE_ROOT;
	else process.env.PI_WORKTREE_ROOT = previousRoot;
	if (previousCheckout === undefined) delete process.env.PI_WORKTREE_MAIN;
	else process.env.PI_WORKTREE_MAIN = previousCheckout;
	rmSync(dir, { recursive: true, force: true });
});

const facts = (overrides: Partial<ReadinessCollectFacts>): ReadinessCollectFacts => ({
	cwd: dir,
	repo: { kind: "repo", branch: "main", defaultBranch: "main" },
	registeredTools: ["read", "card", "team"],
	activeTools: ["read", "card", "team"],
	...overrides,
});

describe("teamReadinessRow", () => {
	test("skips the row when the round's tools are not registered", () => {
		expect(teamReadinessRow(facts({ registeredTools: ["read"], activeTools: ["read"] }))).toBeUndefined();
	});

	test("reports active tools as ok, solo as the normal inactive mode, and the repository door outside git", () => {
		expect(teamReadinessRow(facts({}))).toEqual({ id: "team", state: "ok", detail: "card & team active" });
		expect(teamReadinessRow(facts({ activeTools: ["read"], repo: { kind: "none" } }))).toEqual({
			id: "team",
			state: "unknown",
			detail: "needs a git repository",
			action: "git-init",
		});
		expect(teamReadinessRow(facts({ activeTools: ["read"], repo: { kind: "no-git" } }))).toEqual({
			id: "team",
			state: "unknown",
			detail: "needs git on PATH",
			action: "git-install",
		});
		expect(teamReadinessRow(facts({ activeTools: ["read"], repo: { kind: "unborn", branch: "main" } }))).toEqual({
			id: "team",
			state: "unknown",
			detail: "needs a first commit",
			action: "git-commit",
		});
		expect(teamReadinessRow(facts({ activeTools: ["read"] }))).toEqual({
			id: "team",
			state: "ok",
			detail: "solo — `/team join` enables card & team",
		});
		expect(teamReadinessRow(facts({ activeTools: ["read", "card"] }))).toEqual({
			id: "team",
			state: "missing",
			detail: "team tools are partially active (enable in /bytefly)",
		});
	});
});
