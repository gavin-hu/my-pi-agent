/**
 * The repository identity once per host and root: what it memoizes, and when it never spawns git.
 *
 * A non-repository or a `fromGit: false` seam must perform zero git execs on its first open, and a
 * repeated open for one host and root must reuse the first answer through the host's own memo.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { projectRootOf, repoIdFor, repoKeyFor, repoKeyOf } from "./repo-key.ts";
import { repoStoreDirFor } from "./store-paths.ts";

type Pi = Pick<ExtensionAPI, "exec">;

interface Answers {
	remote?: string;
	rootCommit?: string;
}

function fakePi(root: string, answers: Answers = {}): { pi: Pi; calls: string[][] } {
	const calls: string[][] = [];
	const ok = (stdout: string) => ({ stdout, stderr: "", code: 0, killed: false, truncated: false });
	const fail = { stdout: "", stderr: "", code: 1, killed: false, truncated: false };
	const pi: Pi = {
		exec: async (command, args) => {
			calls.push([command, ...args]);
			if (command !== "git")
				return { stdout: "", stderr: `${command}: not found`, code: 127, killed: false, truncated: false };
			const joined = args.join(" ");
			if (joined === "rev-parse --show-toplevel") return ok(`${root}\n`);
			if (args[0] === "rev-parse" && args.includes("--git-common-dir")) return ok(`${join(root, ".git")}\n`);
			if (joined === "config --get remote.origin.url")
				return answers.remote === undefined ? fail : ok(`${answers.remote}\n`);
			if (joined === "rev-list --max-parents=0 HEAD")
				return answers.rootCommit === undefined ? fail : ok(`${answers.rootCommit}\n`);
			return fail;
		},
	};
	return { pi, calls };
}

describe("repository key memo", () => {
	let base = "";
	let root = "";
	let outside = "";

	beforeEach(() => {
		base = mkdtempSync(join(tmpdir(), "pi-repo-key-"));
		root = join(base, "repo");
		mkdirSync(join(root, ".git"), { recursive: true });
		outside = join(base, "plain");
		mkdirSync(outside, { recursive: true });
	});

	afterEach(() => {
		rmSync(base, { recursive: true, force: true });
	});

	test("repoKeyFor resolves once per host and root", async () => {
		const { pi, calls } = fakePi(root);
		const first = await repoKeyFor(pi, root);
		const second = await repoKeyFor(pi, root);
		expect(second).toEqual(first);
		expect(first.fromGit).toBe(true);
		// One gitCommonDir and one show-toplevel, and the second call spawned neither.
		expect(calls).toHaveLength(2);

		// A fresh host shares nothing, so it resolves again rather than reading another host's memo.
		const other = fakePi(root);
		expect(await repoKeyFor(other.pi, root)).toEqual(first);
		expect(other.calls).toHaveLength(2);
	});

	test("repoKeyFor spawns no git outside a repository, and none for a fromGit: false hint", async () => {
		const plain = fakePi(outside);
		const answer = await repoKeyFor(plain.pi, outside);
		expect(answer).toEqual({ root: outside, key: repoKeyOf(outside), settingsRoot: outside, fromGit: false });
		expect(plain.calls).toHaveLength(0);

		const hinted = fakePi(root);
		const forced = await repoKeyFor(hinted.pi, root, { fromGit: false });
		expect(forced.fromGit).toBe(false);
		expect(hinted.calls).toHaveLength(0);
	});

	test("repoIdFor resolves once per host and root", async () => {
		const { pi, calls } = fakePi(root, { remote: "git@host:owner/repo.git" });
		const first = await repoIdFor(pi, root);
		const second = await repoIdFor(pi, root);
		expect(first.source).toBe("remote");
		expect(first.id).toBeString();
		expect(second).toEqual(first);
		expect(calls).toHaveLength(1);
	});

	test("repoIdFor answers none with no git outside a repository or on fromGit: false", async () => {
		const plain = fakePi(outside, { remote: "git@host:owner/repo.git", rootCommit: "abc123" });
		expect(await repoIdFor(plain.pi, outside)).toEqual({ source: "none" });
		expect(plain.calls).toHaveLength(0);

		const hinted = fakePi(root, { remote: "git@host:owner/repo.git", rootCommit: "abc123" });
		expect(await repoIdFor(hinted.pi, root, { fromGit: false })).toEqual({ source: "none" });
		expect(hinted.calls).toHaveLength(0);
	});

	test("repoStoreDirFor skips repoIdFor when the supplied seam says fromGit: false", async () => {
		const agentDir = join(base, "agent");
		const { pi, calls } = fakePi(root, { remote: "git@host:owner/repo.git" });
		const located = await repoStoreDirFor(pi, root, agentDir, "plans", () => join(base, "legacy-plans"), {
			repo: { root, key: "e2e", fromGit: false },
		});
		expect(located.id).toBe("local-e2e");
		expect(located.dir).toBe(join(agentDir, "repos", "local-e2e", "plans"));
		expect(calls).toHaveLength(0);
	});

	test("projectRootOf anchors a nested directory at the nearest project marker", () => {
		const project = join(base, "project");
		const sub = join(project, "src", "deep");
		mkdirSync(sub, { recursive: true });
		writeFileSync(join(project, "package.json"), "{}");
		expect(projectRootOf(sub)).toBe(project);
		expect(projectRootOf(join(base, "lone"))).toBe(join(base, "lone"));
	});

	test("repoKeyFor outside git addresses the project root from a subdirectory, with no git spawn", async () => {
		const project = join(outside, "project");
		const sub = join(project, "src");
		mkdirSync(sub, { recursive: true });
		writeFileSync(join(project, "package.json"), "{}");
		const plain = fakePi(project);
		const answer = await repoKeyFor(plain.pi, sub);
		expect(answer.fromGit).toBe(false);
		expect(answer.root).toBe(project);
		expect(answer.key).toBe(repoKeyOf(project));
		expect(plain.calls).toHaveLength(0);
	});

	test("repoStoreDirFor carries a pre-git store from its project root into the git identity", async () => {
		const agentDir = join(base, "agent");
		const project = join(base, "adopted");
		mkdirSync(project, { recursive: true });
		writeFileSync(join(project, "package.json"), "{}");
		const oldKey = repoKeyOf(realpathSync.native(project));
		const oldRoot = join(agentDir, "repos", `local-${oldKey}`);
		mkdirSync(join(oldRoot, "plans"), { recursive: true });
		writeFileSync(join(oldRoot, "plans", "p.md"), "# P\n");
		mkdirSync(join(project, ".git"), { recursive: true });
		const { pi } = fakePi(project, { remote: "git@host:owner/repo.git" });
		const located = await repoStoreDirFor(pi, project, agentDir, "plans", () => join(base, "legacy-plans"));
		expect(located.id.startsWith("local-")).toBe(false);
		expect(readFileSync(join(located.dir, "p.md"), "utf8")).toBe("# P\n");
		expect(existsSync(oldRoot)).toBe(false);
	});
});
