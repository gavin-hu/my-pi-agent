/**
 * Review reads stay inside the checkout: a symlink there never turns into a read of a file
 * outside it, on the tree side or on the untracked list.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RunGit } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import { createReviewReaderFrom, MAX_DIFF_BYTES, NO_TEXT } from "./read.ts";
import type { ReviewScope } from "./scope.ts";

const WORKTREE: ReviewScope = { from: { kind: "index" }, to: { kind: "tree" } };

describe("review reads stay inside the checkout", () => {
	let base = "";
	let root = "";
	let outside = "";

	beforeEach(() => {
		base = mkdtempSync(join(tmpdir(), "pi-review-read-"));
		root = join(base, "repo");
		outside = join(base, "outside.md");
		mkdirSync(join(root, ".git"), { recursive: true });
		writeFileSync(join(root, ".git", "index"), "index");
		writeFileSync(join(root, "a.ts"), "inside\n");
		writeFileSync(outside, "secret\n");
		if (process.platform !== "win32") symlinkSync(outside, join(root, "link.ts"));
	});

	afterEach(() => {
		rmSync(base, { recursive: true, force: true });
	});

	test.skipIf(process.platform === "win32")("a tree-side text read refuses a symlink out of the checkout", async () => {
		const reader = createReviewReaderFrom(async () => ({ stdout: "", stderr: "", code: 1 }), root);
		expect(await reader.text("link.ts", { kind: "tree" })).toEqual({ kind: "failed", message: NO_TEXT });
		expect(await reader.text("a.ts", { kind: "tree" })).toEqual({
			kind: "text",
			lines: [{ kind: "ctx", text: "inside", oldNo: 1, newNo: 1 }],
			binary: false,
			truncated: false,
			totalLines: 1,
		});
	});

	test.skipIf(process.platform === "win32")("an untracked symlink contributes no lines to a snapshot", async () => {
		const run: RunGit = async (args) => {
			const key = args.join(" ");
			const ok = (stdout: string) => ({ stdout, stderr: "", code: 0 });
			if (key === "rev-parse --show-toplevel") return ok(`${root}\n`);
			if (key === "rev-parse --verify --quiet HEAD") return ok(`${"1".repeat(40)}\n`);
			if (key === "rev-parse --path-format=absolute --git-path index") return ok(`${join(root, ".git", "index")}\n`);
			if (key === "--no-optional-locks status --porcelain=v1 -z --untracked-files=all") return ok("?? link.ts\0");
			if (args[0] === "diff" && args.includes("--name-status")) return ok("");
			if (args[0] === "ls-files") return ok("link.ts\0");
			return { stdout: "", stderr: "", code: 1 };
		};
		const reader = createReviewReaderFrom(run, root);
		const snapshot = await reader.snapshot(WORKTREE);
		if (snapshot.kind !== "snapshot") throw new Error(snapshot.message);
		expect(snapshot.snapshot.files).toEqual([
			{ rel: "link.ts", status: "?", add: 0, del: 0, lines: [], binary: false, truncated: false },
		]);
	});

	test("a rename is read with both pathspecs and carries its source path on the file", async () => {
		const pathspecs: string[][] = [];
		const run: RunGit = async (args) => {
			const key = args.join(" ");
			const ok = (stdout: string) => ({ stdout, stderr: "", code: 0 });
			if (key === "rev-parse --show-toplevel") return ok(`${root}\n`);
			if (key === "rev-parse --verify --quiet HEAD") return ok(`${"1".repeat(40)}\n`);
			if (key === "rev-parse --path-format=absolute --git-path index") return ok(`${join(root, ".git", "index")}\n`);
			if (key === "--no-optional-locks status --porcelain=v1 -z --untracked-files=all") return ok("");
			if (args[0] === "diff" && args.includes("--name-status")) return ok("R050\0old.ts\0new.ts\0");
			if (args[0] === "ls-files") return ok("");
			if (args[0] === "--literal-pathspecs") {
				pathspecs.push(args.slice(args.indexOf("--") + 1));
				return ok(
					"diff --git a/old.ts b/new.ts\nsimilarity index 50%\nrename from old.ts\nrename to new.ts\n--- a/old.ts\n+++ b/new.ts\n@@ -1 +1 @@\n-old line\n+new line\n",
				);
			}
			return { stdout: "", stderr: "", code: 1 };
		};
		const reader = createReviewReaderFrom(run, root);
		const snapshot = await reader.snapshot(WORKTREE);
		if (snapshot.kind !== "snapshot") throw new Error(snapshot.message);
		expect(pathspecs).toEqual([["new.ts", "old.ts"]]);
		expect(snapshot.snapshot.files).toHaveLength(1);
		expect(snapshot.snapshot.files[0]).toMatchObject({
			rel: "new.ts",
			oldRel: "old.ts",
			status: "R",
			add: 1,
			del: 1,
		});
	});

	test("a conflicted path is listed once, keeping git's unmerged status", async () => {
		let diffs = 0;
		const run: RunGit = async (args) => {
			const key = args.join(" ");
			const ok = (stdout: string) => ({ stdout, stderr: "", code: 0 });
			if (key === "rev-parse --show-toplevel") return ok(`${root}\n`);
			if (key === "rev-parse --verify --quiet HEAD") return ok(`${"1".repeat(40)}\n`);
			if (key === "rev-parse --path-format=absolute --git-path index") return ok(`${join(root, ".git", "index")}\n`);
			if (key === "--no-optional-locks status --porcelain=v1 -z --untracked-files=all") return ok("");
			if (args[0] === "diff" && args.includes("--name-status")) {
				return ok("U\0conflict.txt\0M\0conflict.txt\0");
			}
			if (args[0] === "ls-files") return ok("");
			if (args[0] === "--literal-pathspecs") {
				diffs += 1;
				return ok("diff --cc conflict.txt\nindex a,b..0\n@@@ -1,1 -1,1 +1,3 @@@\n++one\n");
			}
			return { stdout: "", stderr: "", code: 1 };
		};
		const reader = createReviewReaderFrom(run, root);
		const snapshot = await reader.snapshot(WORKTREE);
		if (snapshot.kind !== "snapshot") throw new Error(snapshot.message);
		expect(snapshot.snapshot.files).toEqual([
			{
				rel: "conflict.txt",
				status: "U",
				add: 0,
				del: 0,
				lines: [],
				binary: false,
				unmerged: true,
				truncated: false,
			},
		]);
		expect(diffs).toBe(1);
	});

	test("caps each file diff and keeps only complete lines before a truncation", async () => {
		let maxBuffer: number | undefined;
		const run: RunGit = async (args, options) => {
			const key = args.join(" ");
			const ok = (stdout: string) => ({ stdout, stderr: "", code: 0 });
			if (key === "rev-parse --show-toplevel") return ok(`${root}\n`);
			if (key === "rev-parse --verify --quiet HEAD") return ok(`${"1".repeat(40)}\n`);
			if (key === "rev-parse --path-format=absolute --git-path index") return ok(`${join(root, ".git", "index")}\n`);
			if (key === "--no-optional-locks status --porcelain=v1 -z --untracked-files=all") return ok("");
			if (args[0] === "diff" && args.includes("--name-status")) return ok("M\0a.ts\0");
			if (args[0] === "ls-files") return ok("");
			if (args[0] === "--literal-pathspecs") {
				maxBuffer = options.maxBuffer;
				return {
					stdout: "diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-old\n+new\n+partial",
					stderr: "",
					code: 1,
					truncated: true,
				};
			}
			return { stdout: "", stderr: "", code: 1 };
		};
		const reader = createReviewReaderFrom(run, root);
		const snapshot = await reader.snapshot(WORKTREE);
		if (snapshot.kind !== "snapshot") throw new Error(snapshot.message);
		const file = snapshot.snapshot.files[0];
		if (file === undefined) throw new Error("the changed file was not read");
		expect(file).toMatchObject({ rel: "a.ts", status: "M", add: 1, del: 1, binary: false, truncated: true });
		const texts = file.lines.map((line) => line.text);
		expect(texts).toContain("new");
		expect(texts).not.toContain("partial");
		expect(maxBuffer).toBeGreaterThan(0);
		expect(maxBuffer).toBeLessThanOrEqual(MAX_DIFF_BYTES);
	});
});
