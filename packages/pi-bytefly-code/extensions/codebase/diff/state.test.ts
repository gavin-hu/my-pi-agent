/**
 * The review state probe hashes `.git/index` in bounded chunks: a small index keeps a stable
 * sha256 fingerprint, a changed index moves it, and an index over the cap answers `undefined`.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RunGit } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import type { ReviewScope } from "./scope.ts";
import { createReviewState, MAX_INDEX_BYTES } from "./state.ts";

const SCOPE: ReviewScope = { from: { kind: "index" }, to: { kind: "index" } };
const HEAD = "1".repeat(40);
const MAIN = "2".repeat(40);
const FEATURE = "3".repeat(40);

/** Write a plain checkout's HEAD, branch refs and index so the state probe needs no process for them. */
function writeCheckout(base: string, branch = "main"): void {
	mkdirSync(join(base, ".git", "refs", "heads"), { recursive: true });
	writeFileSync(join(base, ".git", "HEAD"), `ref: refs/heads/${branch}\n`);
	writeFileSync(join(base, ".git", "refs", "heads", branch), `${HEAD}\n`);
}

function fakeRun(indexPath: string): RunGit {
	return async (args) => {
		const key = args.join(" ");
		const ok = (stdout: string) => ({ stdout, stderr: "", code: 0 });
		if (key === "rev-parse --verify --quiet HEAD") return ok(`${HEAD}\n`);
		if (key === "rev-parse --path-format=absolute --git-path index") return ok(`${indexPath}\n`);
		if (args[0] === "--no-optional-locks") return ok("");
		return { stdout: "", stderr: "", code: 1 };
	};
}

describe("the review state probe and .git/index", () => {
	let base = "";
	let indexPath = "";

	beforeEach(() => {
		base = mkdtempSync(join(tmpdir(), "pi-state-"));
		mkdirSync(join(base, ".git"), { recursive: true });
		indexPath = join(base, ".git", "index");
	});

	afterEach(() => {
		rmSync(base, { recursive: true, force: true });
	});

	test("keeps a stable digest for one index and moves it when the bytes change", async () => {
		writeFileSync(indexPath, "first index bytes");
		const probe = createReviewState(fakeRun(indexPath), base);
		const first = await probe.scope(base, SCOPE);
		expect(first).toMatch(/^[a-f0-9]{64}$/);
		expect(await probe.scope(base, SCOPE)).toBe(first);
		writeFileSync(indexPath, "second index bytes");
		expect(await probe.scope(base, SCOPE)).not.toBe(first);
	});

	test("refuses an index larger than the cap instead of reading it whole", async () => {
		writeFileSync(indexPath, "");
		truncateSync(indexPath, MAX_INDEX_BYTES + 1);
		const probe = createReviewState(fakeRun(indexPath), base);
		expect(await probe.scope(base, SCOPE)).toBeUndefined();
	});

	test("reads HEAD from the checkout's files and asks one rev-parse for the other ref", async () => {
		writeCheckout(base);
		writeFileSync(indexPath, "index bytes");
		const calls: string[][] = [];
		const run: RunGit = async (args) => {
			calls.push(args);
			if (args.join(" ") === "rev-parse --verify --quiet main") return { stdout: `${MAIN}\n`, stderr: "", code: 0 };
			return { stdout: "", stderr: "", code: 1 };
		};
		const probe = createReviewState(run, base);
		const branch: ReviewScope = { from: { kind: "rev", ref: "main" }, to: { kind: "rev", ref: "HEAD" } };
		const first = await probe.scope(base, branch);
		expect(first).toMatch(/^[a-f0-9]{64}$/);
		expect(calls).toEqual([["rev-parse", "--verify", "--quiet", "main"]]);
		expect(await probe.scope(base, branch)).toBe(first);
	});

	test("reads the index from the checkout without a path probe and moves when its bytes move", async () => {
		writeCheckout(base);
		writeFileSync(indexPath, "index bytes");
		const calls: string[][] = [];
		const run: RunGit = async (args) => {
			calls.push(args);
			if (args[0] === "--no-optional-locks") return { stdout: "", stderr: "", code: 0 };
			return { stdout: "", stderr: "", code: 1 };
		};
		const probe = createReviewState(run, base);
		const worktree: ReviewScope = { from: { kind: "index" }, to: { kind: "tree" } };
		const first = await probe.scope(base, worktree);
		expect(calls.map((args) => args[0])).toEqual(["--no-optional-locks"]);
		expect(first).toMatch(/^[a-f0-9]{64}$/);
		writeFileSync(indexPath, "index bytes moved");
		expect(await probe.scope(base, worktree)).not.toBe(first);
	});

	test("batches a two-ref scope into one rev-parse and falls back per ref when one is missing", async () => {
		writeCheckout(base);
		writeFileSync(indexPath, "index bytes");
		const calls: string[][] = [];
		const run: RunGit = async (args) => {
			calls.push(args);
			const key = args.join(" ");
			if (key === "rev-parse main feature") return { stdout: `${MAIN}\n${FEATURE}\n`, stderr: "", code: 0 };
			return { stdout: "", stderr: "", code: 1 };
		};
		const probe = createReviewState(run, base);
		const pair: ReviewScope = { from: { kind: "rev", ref: "main" }, to: { kind: "rev", ref: "feature" } };
		expect(await probe.scope(base, pair)).toMatch(/^[a-f0-9]{64}$/);
		expect(calls).toEqual([["rev-parse", "main", "feature"]]);

		calls.length = 0;
		const missing: RunGit = async (args) => {
			calls.push(args);
			const key = args.join(" ");
			if (key === "rev-parse --verify --quiet main") return { stdout: `${MAIN}\n`, stderr: "", code: 0 };
			return { stdout: "", stderr: "", code: 1 };
		};
		expect(await createReviewState(missing, base).scope(base, pair)).toMatch(/^[a-f0-9]{64}$/);
		expect(calls.map((args) => args.join(" "))).toEqual([
			"rev-parse main feature",
			"rev-parse --verify --quiet main",
			"rev-parse --verify --quiet feature",
		]);
	});

	test("fingerprints refs from one for-each-ref and the checkout's own HEAD", async () => {
		writeCheckout(base);
		const calls: string[][] = [];
		const run: RunGit = async (args) => {
			calls.push(args);
			if (args[0] === "for-each-ref") return { stdout: `refs/heads/main ${HEAD}\n`, stderr: "", code: 0 };
			return { stdout: "", stderr: "", code: 1 };
		};
		const probe = createReviewState(run, base);
		const first = await probe.refs();
		expect(first).toMatch(/^[a-f0-9]{64}$/);
		expect(calls.map((args) => args[0])).toEqual(["for-each-ref"]);
		expect(await probe.refs()).toBe(first);
		expect(calls.map((args) => args[0])).toEqual(["for-each-ref", "for-each-ref"]);
		writeFileSync(join(base, ".git", "HEAD"), `${FEATURE}\n`);
		expect(await probe.refs()).not.toBe(first);
	});
});
