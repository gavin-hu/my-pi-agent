/**
 * The orphan-store rule: only unclaimed machine-local directories are candidates, every live
 * claim (cwd, trust, session header, pre-git keys, existing worktree path, live job daemon) keeps
 * one, shared ids and symlinks are never candidates, and removal re-checks the directory first.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	symlinkSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { repoKeyOf, reposRoot } from "@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts";
import { findOrphanStores, isLocalStoreId, removeOrphanStore } from "./orphan-stores.ts";
import { pruneAll, pruneText, sweepQuestion } from "./prune.ts";
import { type StoreDoor, sweepAnswer } from "./store-actions.ts";

const FAILED = { stdout: "", stderr: "", code: 1, killed: false, truncated: false };

function fakePi(answers: { root?: string; common?: string } = {}): ExtensionAPI {
	return {
		exec: async (command: string, args: string[]) => {
			if (command !== "git") return FAILED;
			const joined = args.join(" ");
			if (answers.common !== undefined && joined === "rev-parse --path-format=absolute --git-common-dir") {
				return { ...FAILED, code: 0, stdout: `${answers.common}\n` };
			}
			if (answers.root !== undefined && joined === "rev-parse --show-toplevel") {
				return { ...FAILED, code: 0, stdout: `${answers.root}\n` };
			}
			return FAILED;
		},
	} as unknown as ExtensionAPI;
}

function storeDir(agentDir: string, id: string): string {
	return join(reposRoot(agentDir), id);
}

function seedStore(dir: string, file = "data.txt", content = "hello"): void {
	const path = join(dir, file);
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, content);
}

function seedOldPlan(dir: string, name = "old.md"): string {
	const path = join(dir, "plans", name);
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, "# old");
	const seconds = Date.UTC(2000, 0, 1) / 1000;
	utimesSync(path, seconds, seconds);
	return path;
}

describe("orphan repo stores", () => {
	let base = "";
	let agentDir = "";
	let elsewhere = "";

	beforeEach(() => {
		base = mkdtempSync(join(tmpdir(), "pi-orphan-stores-"));
		agentDir = join(base, "agent");
		elsewhere = join(base, "elsewhere");
		mkdirSync(agentDir, { recursive: true });
		mkdirSync(elsewhere, { recursive: true });
	});

	afterEach(() => {
		rmSync(base, { recursive: true, force: true });
	});

	test("matches only the local-<12 hex> store id shape", () => {
		expect(isLocalStoreId(`local-${"a".repeat(12)}`)).toBe(true);
		expect(isLocalStoreId(`local-${"a".repeat(11)}`)).toBe(false);
		expect(isLocalStoreId("local-e2e")).toBe(false);
		expect(isLocalStoreId("abcdef123456")).toBe(false);
		expect(isLocalStoreId("local-ABCDEF123456")).toBe(false);
	});

	test("selects only unclaimed local directories and keeps shared ids, invalid names and symlinks out", async () => {
		const shared = storeDir(agentDir, "abcdef123456");
		const invalid = storeDir(agentDir, "local-e2e");
		const target = join(base, "target");
		seedStore(shared);
		seedStore(invalid);
		mkdirSync(target, { recursive: true });
		const linked = storeDir(agentDir, `local-${"b".repeat(12)}`);
		symlinkSync(target, linked, "dir");
		const orphan = storeDir(agentDir, `local-${"a".repeat(12)}`);
		mkdirSync(join(orphan, "plans"), { recursive: true });
		writeFileSync(join(orphan, "plans", "old.md"), "hello");
		writeFileSync(join(orphan, "data.txt"), "abc");

		const report = await findOrphanStores(fakePi(), elsewhere, agentDir);
		expect(report.refused).toEqual([]);
		expect(report.orphans).toEqual([{ id: `local-${"a".repeat(12)}`, dir: orphan, bytes: 8 }]);
	});

	test("keeps a local store claimed by the current checkout, trust and a session header", async () => {
		const fromCwd = join(base, "from-cwd");
		const fromTrust = join(base, "from-trust");
		const fromSession = join(base, "from-session");
		for (const project of [fromCwd, fromTrust, fromSession]) {
			mkdirSync(project, { recursive: true });
			writeFileSync(join(project, "package.json"), "{}");
		}
		const cwdId = `local-${repoKeyOf(realpathSync.native(fromCwd))}`;
		const trustId = `local-${repoKeyOf(realpathSync.native(fromTrust))}`;
		const sessionId = `local-${repoKeyOf(realpathSync.native(fromSession))}`;
		seedStore(storeDir(agentDir, cwdId), "plans/a.md", "cwd");
		seedStore(storeDir(agentDir, trustId), "plans/b.md", "trust");
		seedStore(storeDir(agentDir, sessionId), "plans/c.md", "session");

		writeFileSync(join(agentDir, "trust.json"), JSON.stringify({ [fromTrust]: true }));
		const sessionDir = join(agentDir, "sessions", "--from-session--");
		mkdirSync(sessionDir, { recursive: true });
		writeFileSync(
			join(sessionDir, "2026-01-01T00-00-00-000Z_00000000-0000-0000-0000-000000000000.jsonl"),
			`${JSON.stringify({ type: "session", version: 3, cwd: fromSession })}\n`,
		);

		const report = await findOrphanStores(fakePi(), fromCwd, agentDir);
		expect(report.orphans).toEqual([]);
	});

	test("keeps the pre-git local keys of a live checkout", async () => {
		const project = join(base, "sub", "project");
		mkdirSync(join(project, ".git"), { recursive: true });
		writeFileSync(join(project, "package.json"), "{}");
		const common = join(project, ".git");
		const gitKey = repoKeyOf(realpathSync.native(common));
		const gitId = `local-${gitKey}`;
		const preGitId = `local-${repoKeyOf(realpathSync.native(project))}`;
		seedStore(storeDir(agentDir, gitId), "plans/git.md", "git");
		seedStore(storeDir(agentDir, preGitId), "plans/pre.md", "pre");

		const report = await findOrphanStores(fakePi({ root: project, common }), project, agentDir);
		expect(report.orphans).toEqual([]);
	});

	test("keeps a local store whose worktree registry names an existing checkout", async () => {
		const project = join(base, "project");
		const id = `local-${"c".repeat(12)}`;
		const dir = storeDir(agentDir, id);
		seedStore(dir, "plans/a.md", "worktree");
		writeFileSync(
			join(dir, "worktrees.json"),
			JSON.stringify({ version: 1, worktrees: [{ path: project, repoRoot: project }] }),
		);
		// The recorded checkout is there before the scan: the store is still live.
		mkdirSync(project, { recursive: true });
		expect((await findOrphanStores(fakePi(), elsewhere, agentDir)).orphans).toEqual([]);
		// Once the checkout is gone, the same unclaimed directory is an orphan.
		rmSync(project, { recursive: true, force: true });
		expect((await findOrphanStores(fakePi(), elsewhere, agentDir)).orphans.map((entry) => entry.id)).toEqual([id]);
	});

	test("keeps a local store with a live job daemon", async () => {
		const id = `local-${"d".repeat(12)}`;
		const dir = storeDir(agentDir, id);
		mkdirSync(join(dir, "jobs"), { recursive: true });
		writeFileSync(join(dir, "jobs", "jobd.pid"), JSON.stringify({ pid: process.pid }));
		expect((await findOrphanStores(fakePi(), elsewhere, agentDir)).orphans).toEqual([]);
	});

	test("removes an orphan whole and refuses a symlink or an outside path", async () => {
		const root = reposRoot(agentDir);
		const id = `local-${"e".repeat(12)}`;
		const dir = storeDir(agentDir, id);
		seedStore(dir);
		const report = await findOrphanStores(fakePi(), elsewhere, agentDir);
		const orphan = report.orphans[0];
		if (orphan === undefined) throw new Error("the seeded orphan was not found");
		expect(await removeOrphanStore(root, orphan)).toBeUndefined();
		expect(existsSync(dir)).toBe(false);

		const target = join(base, "target");
		mkdirSync(target, { recursive: true });
		const linkId = `local-${"f".repeat(12)}`;
		const linkDir = storeDir(agentDir, linkId);
		symlinkSync(target, linkDir, "dir");
		expect(await removeOrphanStore(root, { id: linkId, dir: linkDir, bytes: 0 })).toContain("no longer a directory");
		expect(existsSync(target)).toBe(true);

		const outside = join(base, "outside");
		mkdirSync(outside, { recursive: true });
		expect(await removeOrphanStore(root, { id: `local-${"1".repeat(12)}`, dir: outside, bytes: 0 })).toContain(
			"not a local store",
		);
		expect(existsSync(outside)).toBe(true);
	});

	test("pruneAll reports and removes an orphan-only sweep through /plans S", async () => {
		const id = `local-${"9".repeat(12)}`;
		const dir = storeDir(agentDir, id);
		seedOldPlan(dir);

		const dry = await pruneAll(fakePi(), elsewhere, { dryRun: true, agentDir });
		expect(dry).toMatchObject({ stores: 0, removed: 0, orphanStores: 1, orphanBytes: 5 });
		expect(sweepQuestion(dry, "machine")).toBe("Sweep every store: remove 1 orphan store (5 B)? y/N");
		expect(pruneText(dry, true)).toBe("plan: would remove 1 orphan store · 5 B");
		expect(existsSync(dir)).toBe(true);

		const act = await pruneAll(fakePi(), elsewhere, { dryRun: false, agentDir });
		expect(act).toMatchObject({ orphanStores: 1, orphanBytes: 5 });
		expect(existsSync(dir)).toBe(false);
		expect(pruneText(act, false)).toBe("plan: removed 1 orphan store · 5 B freed");
	});

	test("pruneAll names plans and orphan stores together and leaves no orphan plan counted twice", async () => {
		const project = join(base, "project");
		mkdirSync(project, { recursive: true });
		writeFileSync(join(project, "package.json"), "{}");
		const liveId = `local-${repoKeyOf(realpathSync.native(project))}`;
		const livePlan = seedOldPlan(storeDir(agentDir, liveId));
		const orphanId = `local-${"8".repeat(12)}`;
		const orphanDir = storeDir(agentDir, orphanId);
		const orphanPlan = seedOldPlan(orphanDir);

		const dry = await pruneAll(fakePi(), project, { dryRun: true, agentDir });
		expect(dry).toMatchObject({ stores: 1, removed: 1, orphanStores: 1, orphanBytes: 5 });
		expect(sweepQuestion(dry, "machine")).toBe(
			"Sweep every store: remove 1 plan from 1 store and 1 orphan store (5 B)? y/N",
		);
		const dryText = pruneText(dry, true);
		expect(dryText).toContain("would remove 1 plan from 1 store");
		expect(dryText).toContain("and 1 orphan store");
		expect(existsSync(livePlan)).toBe(true);
		expect(existsSync(orphanPlan)).toBe(true);

		const act = await pruneAll(fakePi(), project, { dryRun: false, agentDir });
		expect(act).toMatchObject({ removed: 1, orphanStores: 1 });
		expect(existsSync(livePlan)).toBe(false);
		expect(existsSync(orphanDir)).toBe(false);
		expect(existsSync(storeDir(agentDir, liveId))).toBe(true);
	});

	test("/plans S asks when only orphan stores are due and removes them on confirm", async () => {
		const id = `local-${"7".repeat(12)}`;
		const dir = storeDir(agentDir, id);
		seedOldPlan(dir);
		const previous = process.env.PI_CODING_AGENT_DIR;
		process.env.PI_CODING_AGENT_DIR = agentDir;
		try {
			const door = {
				pi: fakePi(),
				ctx: { cwd: elsewhere },
				web: { openPaths: () => new Set<string>() },
				runtime: {
					deferred: {
						prune: {
							get: async () => ({
								pruneAll,
								pruneText,
								sweepQuestion,
								sweepOne: async () => {
									throw new Error("not reached by the machine scope");
								},
							}),
						},
					},
				},
			} as unknown as StoreDoor;
			const answer = await sweepAnswer(door, "machine");
			if (!("question" in answer)) throw new Error("the orphan sweep should ask before removing");
			expect(answer.question).toContain("remove 1 orphan store");
			expect(await answer.run()).toContain("removed 1 orphan store");
			expect(existsSync(dir)).toBe(false);
		} finally {
			if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
			else process.env.PI_CODING_AGENT_DIR = previous;
		}
	});
});
