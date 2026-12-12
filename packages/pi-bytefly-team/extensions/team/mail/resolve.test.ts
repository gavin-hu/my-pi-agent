/**
 * Claim paths, resolved the one way approval and the bus both store them.
 *
 * The paths that must be real are temp directories, compared through
 * `realpathSync.native` because that is the spelling the resolver returns: the
 * non-native call keeps Windows' 8.3 short name, which never compares equal.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, realpathSync, symlinkSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { canCreateSymlinks } from "../../../../../test/helpers/platform.ts";
import { normalizePathHints } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { claimPathMessage, resolveClaimPaths, storedPaths } from "./resolve.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** A repository root with `src/` already in it, resolved as the OS spells it. */
function repo(): string {
	const root = temps.track(tempDir("pi-claim-paths-"));
	mkdirSync(join(root, "src"));
	return realpathSync.native(root);
}

describe("resolveClaimPaths", () => {
	test("canonicalises a spelling and collapses duplicates, in input order", () => {
		const root = repo();
		expect(resolveClaimPaths(root, ["./src/core/", "src//core", "src/limit"])).toEqual({
			paths: ["src/core", "src/limit"],
		});
	});

	test("accepts a directory the work has not created yet", () => {
		const root = repo();
		expect(resolveClaimPaths(root, ["src/limit/core"])).toEqual({ paths: ["src/limit/core"] });
	});

	test("refuses a path that leaves the repository", () => {
		const root = repo();
		const escaped = resolveClaimPaths(root, ["../elsewhere"]);
		expect(escaped).toMatchObject({ error: { path: "../elsewhere" } });
		if ("error" in escaped)
			expect(claimPathMessage(escaped.error)).toBe('path "../elsewhere" does not resolve to a file in the repository.');
	});

	test("refuses the root itself, which would own the repository", () => {
		const root = repo();
		expect(resolveClaimPaths(root, ["."])).toMatchObject({
			error: { path: ".", reason: "is the repository, not a path in it" },
		});
		expect(resolveClaimPaths(root, [""])).toMatchObject({ error: { path: "" } });
		// The spelling a caller used survives into the refusal they read.
		expect(resolveClaimPaths(root, ["src/../."])).toMatchObject({ error: { path: "src/../." } });
	});

	test("refuses the first bad path of a list, before writing anything", () => {
		const root = repo();
		expect(resolveClaimPaths(root, ["src/core", "../x", "../y"])).toMatchObject({ error: { path: "../x" } });
	});

	test.skipIf(!canCreateSymlinks())("resolves a symlinked spelling to the directory it names", () => {
		const root = repo();
		mkdirSync(join(root, "real", "target"), { recursive: true });
		symlinkSync(join(root, "real", "target"), join(root, "link"), "dir");
		expect(resolveClaimPaths(root, ["link"])).toEqual({ paths: ["real/target"] });
	});

	test.skipIf(!canCreateSymlinks())("refuses a link that leaves the repository", () => {
		const root = repo();
		const outside = temps.track(tempDir("pi-claim-outside-"));
		symlinkSync(outside, join(root, "out"), "dir");
		expect(resolveClaimPaths(root, ["out"])).toMatchObject({ error: { path: "out" } });
	});

	test("names the file it kept when the root is reached through a link too", () => {
		const root = repo();
		const link = temps.track(join(dirname(root), `${basename(root)}-link`));
		if (!canCreateSymlinks()) return;
		symlinkSync(root, link, "dir");
		expect(resolveClaimPaths(link, ["src/core"])).toEqual({ paths: ["src/core"] });
	});
});

describe("one prefix, two answers", () => {
	test("a claim from a worktree stores what the board's path hint stores, and both refuse what climbs", async () => {
		// The disagreement #1656 found, held in one case: the board's hint reading and the bus's claim
		// reading answered one prefix two ways. They are two functions with two jobs — a hint is never
		// resolved against the filesystem, a claim is — so what a case can hold is that the verdicts and
		// the stored spelling agree, and that one file cannot be claimed twice under two spellings.
		const checkout = repo();
		const worktree = temps.track(join(dirname(checkout), `${basename(checkout)}-wt`));
		mkdirSync(join(worktree, "lib", "base"), { recursive: true });
		mkdirSync(join(checkout, "lib", "base"), { recursive: true });
		const prefix = "lib/base";

		// A worktree session's record: `repoRoot` is the worktree, `cwd` the checkout it started in.
		expect(await storedPaths({ repoRoot: worktree, cwd: checkout }, [prefix])).toEqual([prefix]);
		expect(await storedPaths({ repoRoot: checkout, cwd: checkout }, [prefix])).toEqual([prefix]);
		expect(normalizePathHints([prefix])).toEqual({ paths: [prefix] });

		// What genuinely climbs is refused by both, each in its own sentence.
		expect(normalizePathHints(["../elsewhere"])).toHaveProperty("error");
		await expect(storedPaths({ repoRoot: worktree, cwd: checkout }, ["../elsewhere"])).rejects.toThrow(
			'path "../elsewhere" is outside the repository.',
		);
	});
});
