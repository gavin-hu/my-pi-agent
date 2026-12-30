/**
 * Recoverability evidence: a path the repository tracks and keeps clean can be restored; anything
 * untracked, modified, ignored, outside the root or without a repository answers no.
 */

import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { restorableIn } from "./restorable.ts";

function git(cwd: string, ...args: string[]): void {
	execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.test", ...args], {
		cwd,
		stdio: "ignore",
	});
}

describe("recoverability evidence", () => {
	test("accepts a tracked clean file and refuses modified, untracked, ignored or outside paths", () => {
		const repo = mkdtempSync(join(tmpdir(), "bytefly-restorable-"));
		try {
			git(repo, "init", "-q");
			writeFileSync(join(repo, ".gitignore"), "ignored.log\n");
			writeFileSync(join(repo, "tracked.txt"), "one\n");
			mkdirSync(join(repo, "dir"), { recursive: true });
			writeFileSync(join(repo, "dir", "nested.txt"), "nested\n");
			git(repo, "add", ".gitignore", "tracked.txt", "dir/nested.txt");
			git(repo, "commit", "-q", "-m", "init");
			const restorable = restorableIn({ root: repo });
			expect(restorable("tracked.txt")).toBe(true);
			expect(restorable("dir/nested.txt")).toBe(true);
			expect(restorable("dir")).toBe(true);
			writeFileSync(join(repo, "untracked.txt"), "new\n");
			expect(restorable("untracked.txt")).toBe(false);
			writeFileSync(join(repo, "ignored.log"), "log\n");
			expect(restorable("ignored.log")).toBe(false);
			writeFileSync(join(repo, "tracked.txt"), "changed\n");
			expect(restorable("tracked.txt")).toBe(false);
			expect(restorable(join(repo, "..", "outside.txt"))).toBe(false);
			expect(restorable("")).toBe(false);
		} finally {
			rmSync(repo, { recursive: true, force: true });
		}
	});

	test("fails closed without a repository", () => {
		const plain = mkdtempSync(join(tmpdir(), "bytefly-restorable-plain-"));
		try {
			writeFileSync(join(plain, "a.txt"), "a\n");
			expect(restorableIn({ root: plain })("a.txt")).toBe(false);
		} finally {
			rmSync(plain, { recursive: true, force: true });
		}
	});
});
