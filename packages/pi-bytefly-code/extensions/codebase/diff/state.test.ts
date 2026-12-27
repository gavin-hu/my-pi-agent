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
});
