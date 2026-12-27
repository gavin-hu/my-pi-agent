/**
 * Review reads stay inside the checkout: a symlink there never turns into a read of a file
 * outside it, on the tree side or on the untracked list.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RunGit } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import { createReviewReaderFrom, NO_TEXT } from "./read.ts";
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
		const reader = createReviewReaderFrom(
			async () => ({ stdout: "", stderr: "", code: 1 }),
			root,
		);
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
});
