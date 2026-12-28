/**
 * The review reader caches its snapshot and base answer across the actions of one
 * flow, keyed by cheap repository state: status, page routes, writes and close
 * reuse one diff walk and one base resolution until a ref, the index or a worktree
 * file moves.
 *
 * The store, current seam and page handler are the real ones; only git is a fake
 * exec seam that counts what it was asked, and the one worktree write is a real
 * file so the fingerprint sees a real lstat move.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { request, reply } from "../../../../fixtures/review-route.ts";
import { createReviewStore } from "../../comment/store.ts";
import { DEFAULT_REVIEW_CONFIG } from "../../config/review.ts";
import { createReviewReader } from "../../diff/read.ts";
import type { ReviewScope } from "../../diff/scope.ts";
import { createReviewHandler } from "./router.ts";
import { createReviewCurrent } from "./current.ts";

type Pi = Pick<ExtensionAPI, "exec">;

/** A fake git over one temp checkout: mutable refs/tree, plus the argv of every call. */
function fakeRepository(root: string) {
	let tree = "old";
	let originMain = "1111111111111111111111111111111111111111";
	const calls: string[][] = [];
	const ok = (stdout: string) => ({ stdout, stderr: "", code: 0, killed: false, truncated: false });
	const failed = (code = 1) => ({ stdout: "", stderr: "", code, killed: false, truncated: false });
	const exec: Pi["exec"] = async (command, args) => {
		calls.push([...args]);
		if (command !== "git") return failed(127);
		if (args[0] === "rev-parse" && args[1] === "--show-toplevel") return ok(`${root}\n`);
		if (args[0] === "for-each-ref")
			return ok(`refs/heads/main ${originMain}\nrefs/remotes/origin/main ${originMain}\n`);
		if (args[0] === "symbolic-ref" && args.includes("refs/remotes/origin/HEAD")) return ok("origin/main\n");
		if (args[0] === "symbolic-ref" && args.includes("HEAD")) return ok("main\n");
		if (args[0] === "rev-parse" && args.includes("--verify") && args.includes("HEAD")) return ok(`${originMain}\n`);
		if (args[0] === "rev-parse" && args.includes("--verify") && args.includes("origin/main"))
			return ok(`${originMain}\n`);
		if (args[0] === "rev-parse" && args.includes("--verify") && args.includes("main")) return ok(`${originMain}\n`);
		if (args[0] === "rev-parse" && args.includes("--path-format=absolute") && args.includes("--git-path"))
			return ok(`${join(root, ".git", "index")}\n`);
		if (args[0] === "--no-optional-locks" && args[1] === "status") return ok(" M a.ts\0");
		if (args[0] === "diff" && args.includes("--name-status")) return ok("M\0a.ts\0");
		if (args[0] === "--literal-pathspecs" && args[1] === "diff")
			return ok(`diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-old\n+${tree}\n`);
		if (args[0] === "ls-files") return ok("");
		return failed();
	};
	const snapshotWalks = (): number =>
		calls.filter((args) => args[0] === "diff" && args.includes("--name-status")).length;
	const baseResolutions = (): number =>
		calls.filter((args) => args[0] === "rev-parse" && args.includes("origin/main")).length;
	return {
		pi: { exec },
		calls,
		snapshotWalks,
		baseResolutions,
		setTree: (next: string) => {
			tree = next;
		},
		setOriginMain: (sha: string) => {
			originMain = sha;
		},
	};
}

const WORKTREE: ReviewScope = { from: { kind: "index" }, to: { kind: "tree" } };

describe("the cached review reader", () => {
	let root = "";

	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "pi-codebase-current-"));
		mkdirSync(join(root, ".git"), { recursive: true });
		writeFileSync(join(root, ".git", "index"), "index-1");
		writeFileSync(join(root, "a.ts"), "old\n");
	});

	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
	});

	test("a full open → status → page → comment → send → comments → close flow walks once", async () => {
		const repo = fakeRepository(root);
		const store = createReviewStore({ mint: () => "tok-1", now: () => 1 });
		const current = createReviewCurrent({
			store,
			exec: repo.pi,
			config: DEFAULT_REVIEW_CONFIG,
			cwd: () => root,
		});
		const handler = createReviewHandler({ store, current, base: "/code/review", pageBase: "/code" });

		// open: resolve the base, mint the page, and read its status once
		expect(await current.reader().baseRef()).toEqual({ kind: "ref", ref: "origin/main" });
		await current.openPage(WORKTREE, "worktree");
		const status = await current.snapshot();
		if (status.kind !== "snapshot") throw new Error(`the status snapshot failed: ${status.message}`);
		const token = store.current()?.token ?? "";
		const rev = status.snapshot.fingerprint;

		// page GET draws the same snapshot
		const page = await reply(handler, request("GET", "/new?scope=worktree"));
		expect(page.status).toBe(200);

		// comment writes against it
		const commented = await reply(
			handler,
			request("POST", "/api/comment", {
				token,
				rev,
				comment: { rel: "a.ts", line: 1, side: "new", body: "hi" },
			}),
		);
		expect(commented.status).toBe(200);

		// send hands the comment to the session
		const sent = await reply(handler, request("POST", "/api/send", { token, rev }));
		expect(sent.status).toBe(200);

		// comments are read back, and status reads the tree again
		const comments = store.current()?.review?.comments ?? [];
		expect(comments.map((comment) => comment.state)).toEqual(["sent"]);
		const reread = await current.snapshot();
		expect(reread).toEqual(status);

		// A refused token reads no diff and prunes no mark: move the file so a snapshot read would
		// be visible, then post with the wrong token.
		writeFileSync(join(root, "a.ts"), "moved\n");
		const refused = await reply(
			handler,
			request("POST", "/api/comment", {
				token: "wrong-token",
				rev,
				comment: { rel: "a.ts", line: 1, side: "new", body: "hi" },
			}),
		);
		expect(refused.status).toBe(403);
		expect(repo.snapshotWalks()).toBe(1);

		// close ends the page; a status after close names no page rather than reading git
		store.close();
		expect(store.current()).toBeUndefined();
		expect(await current.snapshot()).toEqual({
			kind: "failed",
			message: "this session has no review page open — run /review first",
		});

		expect(repo.snapshotWalks()).toBe(1);
		expect(repo.baseResolutions()).toBe(1);
	});

	test("an unchanged tree reuses the snapshot and a real write refreshes it", async () => {
		const repo = fakeRepository(root);
		const reader = createReviewReader(repo.pi, root);

		const first = await reader.snapshot(WORKTREE);
		if (first.kind !== "snapshot") throw new Error(`the first snapshot failed: ${first.message}`);
		expect(repo.snapshotWalks()).toBe(1);

		const same = await reader.snapshot(WORKTREE);
		expect(same).toEqual(first);
		expect(repo.snapshotWalks()).toBe(1);

		// A real worktree write moves a file's lstat tuple and its diff body.
		writeFileSync(join(root, "a.ts"), "a much longer working tree line\n");
		repo.setTree("a much longer working tree line");
		const moved = await reader.snapshot(WORKTREE);
		if (moved.kind !== "snapshot") throw new Error(`the refreshed snapshot failed: ${moved.message}`);
		expect(repo.snapshotWalks()).toBe(2);
		expect(moved.snapshot.fingerprint).not.toBe(first.snapshot.fingerprint);
	});

	test("the base answer is reused until the refs move", async () => {
		const repo = fakeRepository(root);
		const reader = createReviewReader(repo.pi, root);

		expect(await reader.baseRef()).toEqual({ kind: "ref", ref: "origin/main" });
		expect(await reader.baseRef()).toEqual({ kind: "ref", ref: "origin/main" });
		expect(repo.baseResolutions()).toBe(1);

		repo.setOriginMain("2222222222222222222222222222222222222222");
		expect(await reader.baseRef()).toEqual({ kind: "ref", ref: "origin/main" });
		expect(repo.baseResolutions()).toBe(2);
	});
});
