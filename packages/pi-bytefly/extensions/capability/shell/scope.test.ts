/**
 * Where paths land: the workspace wins over the temp root it may sit under, sensitive home roots are
 * their own scope, and the session's own files stay workspace.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { existsIn, protectedIn, scopeOf, scopeResolver, temporaryIn } from "./scope.ts";

const workspace = mkdtempSync(join(tmpdir(), "bytefly-scope-workspace-"));
afterAll(() => rmSync(workspace, { recursive: true, force: true }));

describe("path scope", () => {
	test("classifies workspace, temp, system, secret and outside paths", () => {
		const options = { root: workspace };
		expect(scopeOf(join(workspace, "src.ts"), options)).toBe("workspace");
		expect(scopeOf("/etc/hosts", options)).toBe("system");
		expect(scopeOf("~/.ssh/id_rsa", options)).toBe("secret");
		expect(scopeOf("~/.pi/agent/auth.json", options)).toBe("secret");
		expect(scopeOf("~/.pi/agent/mcp-auth.json", options)).toBe("secret");
		expect(scopeOf("~/.pi/agent/wechat/credentials.json", options)).toBe("secret");
		expect(scopeOf("~/.pi/agent/settings.json", options)).toBe("outside");
		expect(scopeOf("~/.pi/agent/bytefly.json", options)).toBe("outside");
		expect(scopeOf("~/.pi/agent/memory.md", options)).toBe("outside");
		expect(scopeOf("/definitely/not/a/file", options)).toBe("outside");
		expect(scopeOf(join(tmpdir(), "outside-workspace-file"), options)).toBe("temp");
	});

	test("keeps a workspace under the temp root classified as workspace", () => {
		const options = { root: workspace };
		expect(scopeOf(".", options)).toBe("workspace");
		expect(scopeOf("./nested/file.ts", options)).toBe("workspace");
	});

	test("canonicalizes the root, home and secret roots once per resolver", () => {
		const calls = new Map<string, number>();
		const scope = scopeResolver({
			root: workspace,
			io: {
				realpath: (path) => {
					calls.set(path, (calls.get(path) ?? 0) + 1);
					return realpathSync(path);
				},
			},
		});
		const home = homedir();
		const secret = join(home, ".ssh");
		expect(calls.get(workspace)).toBe(1);
		expect(calls.get(home)).toBe(1);
		expect(calls.get(secret)).toBe(1);
		for (let index = 0; index < 20; index += 1) {
			expect(scope(join(workspace, `nested/missing-${index}.ts`))).toBe("workspace");
		}
		expect(scope(join(home, ".ssh", "id_rsa"))).toBe("secret");
		expect(calls.get(workspace)).toBe(1);
		expect(calls.get(home)).toBe(1);
		expect(calls.get(secret)).toBe(1);
	});

	test("classifies the repository outside the session root as checkout", () => {
		const base = mkdtempSync(join(tmpdir(), "bytefly-scope-repo-"));
		try {
			const root = join(base, "worktree");
			mkdirSync(root, { recursive: true });
			writeFileSync(join(base, "main.ts"), "export {};\n");
			const tempRoot = mkdtempSync(join(tmpdir(), "bytefly-scope-temp-"));
			try {
				const io = { tmpdir: () => tempRoot };
				const options = { root, repoRoot: base, io };
				expect(scopeOf(join(root, "a.ts"), options)).toBe("workspace");
				expect(scopeOf(join(base, "main.ts"), options)).toBe("checkout");
				expect(scopeOf(join(base, "other-worktree", "b.ts"), options)).toBe("checkout");
				expect(scopeOf("/etc/hosts", options)).toBe("system");
				expect(scopeOf(join(tempRoot, "x.tmp"), options)).toBe("temp");
				expect(scopeOf(join(base, "main.ts"), { root, io })).toBe("outside");
				symlinkSync(join(base, "main.ts"), join(root, "link.ts"));
				expect(scopeOf("link.ts", options)).toBe("checkout");
				expect(scopeOf("link.ts", { root, io })).toBe("outside");
			} finally {
				rmSync(tempRoot, { recursive: true, force: true });
			}
		} finally {
			rmSync(base, { recursive: true, force: true });
		}
	});

	test("marks protected surfaces and leaves ordinary files alone", () => {
		const base = mkdtempSync(join(tmpdir(), "bytefly-scope-protected-"));
		const agentDir = mkdtempSync(join(tmpdir(), "bytefly-scope-agent-"));
		try {
			const root = join(base, "worktree");
			mkdirSync(root, { recursive: true });
			const isProtected = protectedIn({ root, repoRoot: base, agentDir });
			expect(isProtected(join(root, ".pi", "bytefly.json"))).toBe(true);
			expect(isProtected(join(root, ".git", "hooks", "pre-commit"))).toBe(true);
			expect(isProtected(join(root, ".git", "config"))).toBe(true);
			expect(isProtected(join(base, ".pi", "bytefly.json"))).toBe(true);
			expect(isProtected(join(agentDir, "settings.json"))).toBe(true);
			expect(isProtected(join(homedir(), ".zshrc"))).toBe(true);
			expect(isProtected(join(root, "src", "a.ts"))).toBe(false);
			expect(isProtected(join(homedir(), ".ssh", "id_rsa"))).toBe(false);
		} finally {
			rmSync(base, { recursive: true, force: true });
			rmSync(agentDir, { recursive: true, force: true });
		}
	});

	test("accepts a repo-boundary script lookup against a wider boundary", () => {
		const repo = process.cwd();
		const root = join(repo, "packages");
		expect(existsIn(root, process.platform, repo)("../package.json")).toBe(true);
		expect(existsIn(root)("../package.json")).toBe(false);
	});

	test("accepts a script in the workspace and temp but rejects a path outside it", () => {
		const cwd = process.cwd();
		expect(existsIn(cwd)("package.json")).toBe(true);
		expect(existsIn(cwd)("missing.py")).toBe(false);
		const outside = process.platform === "win32" ? "C:\\Windows\\win.ini" : "/etc/hosts";
		expect(existsIn(cwd)(outside)).toBe(false);
		expect(existsIn(workspace)("package.json")).toBe(false);
		expect(temporaryIn(cwd)(join(tmpdir(), "out.log"))).toBe(true);
		expect(temporaryIn(cwd)("out.log")).toBe(false);
	});
});
