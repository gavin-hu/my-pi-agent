/**
 * The reconcile a start runs, and the deadline that keeps it out of `/reload`'s way.
 *
 * Pi awaits every `session_start` handler with no timeout, and a reload is one of those starts: a
 * git call that never answers would freeze the reload box exactly as a hung close did, and the box
 * takes no keys. So every call this module makes carries {@link RECONCILE_GIT_MS}. A suite states
 * that as a shape — each recorded call's `timeout` — because a hung git cannot be provoked, and the
 * answer it gives on expiry is the second case's: nothing reconciled, and the next start asks again.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { tempDir, withEnv } from "../../../../../test/helpers/env.ts";
import { testConfig } from "../../../../../test/helpers/fixtures/worktree.ts";
import { realPathOfNearest } from "@gavin-hu/pi-bytefly/lib/host/real-path.ts";
import { claimLock } from "./git.ts";
import { RECONCILE_GIT_MS, reconcileOwnLocks } from "./locks.ts";
import { ENV_ROOT } from "./runtime.ts";

/** One call the reconcile made, as the seam saw it. */
interface Call {
	args: readonly string[];
	timeout: number | undefined;
}

/**
 * A `pi` whose git answers by argument, and the calls it kept.
 *
 * The repository's own root is answered the way git would answer it, because a path that resolves to
 * no repository makes `repoKeyFor` fall back to the cwd it was handed — which here is the standing
 * tree, not the checkout the managed listing hangs off.
 */
function recordingPi(
	root: string,
	worktreeList: { code: number; stdout?: string },
): {
	pi: ExtensionAPI;
	calls: Call[];
} {
	const calls: Call[] = [];
	const pi = {
		exec: async (_command: string, args: string[], options: { timeout?: number } = {}) => {
			calls.push({ args, timeout: options.timeout });
			if (args[0] === "rev-parse") {
				const stdout = args.includes("--git-common-dir") ? join(root, ".git") : root;
				return { stdout, stderr: "", code: 0 };
			}
			if (args[0] !== "worktree") return { stdout: "", stderr: "", code: 1 };
			if (args[1] === "list") return { stdout: worktreeList.stdout ?? "", stderr: "", code: worktreeList.code };
			return { stdout: "", stderr: "", code: 0 };
		},
	} as unknown as ExtensionAPI;
	return { pi, calls };
}

/** A start's context, narrowed to what the reconcile reads: the cwd and the session id it runs as. */
function startCtx(cwd: string): ExtensionContext {
	return {
		cwd,
		sessionManager: { getSessionId: () => "this-session" },
	} as unknown as ExtensionContext;
}

/** A `worktree list --porcelain` naming one managed tree locked under `reason`. */
function porcelain(root: string, reason = `pi:${process.pid}:older-session`): string {
	const path = realPathOfNearest(join(root, testConfig().dir, "standing"));
	return [
		`worktree ${path}`,
		"HEAD 0123456789abcdef",
		"branch refs/heads/worktree-standing",
		`locked ${reason}`,
		"",
	].join("\n");
}

describe("the reconcile a start runs", () => {
	test("gives every git call a deadline, so a repository that never answers cannot hold the start", async () => {
		const root = tempDir("worktree-reconcile-");
		const { pi, calls } = recordingPi(root, { code: 0, stdout: porcelain(root) });
		// Canonical, because the listing canonicalizes: a compared path is a resolved path.
		const standing = realPathOfNearest(join(root, testConfig().dir, "standing"));
		// The tree exists, because the listing canonicalizes it: a path with a missing tail resolves to
		// its nearest existing ancestor and would read as outside the managed directory.
		mkdirSync(standing, { recursive: true });

		// The tree this session stands in, so the reconcile unlocks and re-locks it rather than only
		// releasing: the two verbs after the listing are the ones a reload would wait on too.
		const note = await withEnv({ [ENV_ROOT]: standing }, () => reconcileOwnLocks(pi, startCtx(root)));

		expect(note).toContain("Renewed this session's lock on standing");
		const verbs = calls.filter((call) => call.args[0] === "worktree").map((call) => call.args.slice(0, 2).join(" "));
		expect(verbs).toEqual(["worktree list", "worktree unlock", "worktree lock"]);
		for (const call of calls) expect(call.timeout).toBe(RECONCILE_GIT_MS);
	});

	test("a listing that runs out reconciles nothing, and the start still settles", async () => {
		// What `pi.exec` answers on expiry: a killed call, no output. The listing is where a wedged
		// repository surfaces, and nothing must be released on a list nobody could read.
		const root = tempDir("worktree-reconcile-late-");
		const { pi, calls } = recordingPi(root, { code: 124 });

		const note = await withEnv({ [ENV_ROOT]: join(root, testConfig().dir, "standing") }, () =>
			reconcileOwnLocks(pi, startCtx(root)),
		);

		expect(note).toBeUndefined();
		expect(calls.some((call) => call.args.slice(0, 2).join(" ") === "worktree unlock")).toBe(false);
	});
});

describe("the claim a binding makes", () => {
	/** The verbs a run sent, so a case can say which writes it paid for. */
	function verbsOf(calls: readonly Call[]): string[] {
		return calls.filter((call) => call.args[0] === "worktree").map((call) => call.args.slice(0, 2).join(" "));
	}

	/** The session the claim is made for: what `lockSelfFor` hands `claimLock` in a real start. */
	const SELF = { pid: process.pid, sessionId: "this-session" };

	test("a tree recorded by a session that is gone is claimed under the one running now", async () => {
		// The restore case: the branch still says this session is isolated, and the lock names a
		// session id this process no longer runs. Without the claim the tree stays open, and a
		// peer's prune reads the old reason as stale and may remove it underneath the session.
		const root = tempDir("worktree-claim-");
		const { pi, calls } = recordingPi(root, { code: 0, stdout: porcelain(root) });
		const standing = realPathOfNearest(join(root, testConfig().dir, "standing"));
		mkdirSync(standing, { recursive: true });

		const claim = await claimLock(pi, root, standing, SELF);

		expect(claim).toMatchObject({
			status: "held",
			reason: `pi:${process.pid}:this-session`,
			replaced: "older-session",
		});
		expect(verbsOf(calls)).toEqual(["worktree list", "worktree unlock", "worktree lock"]);
	});

	test("a tree a live peer holds is refused, and nothing is written over it", async () => {
		const root = tempDir("worktree-claim-peer-");
		// Another process's pid: live, and not this session's, so the reason is not stale.
		const { pi, calls } = recordingPi(root, { code: 0, stdout: porcelain(root, `pi:${process.ppid}:peer-session`) });
		const standing = realPathOfNearest(join(root, testConfig().dir, "standing"));
		mkdirSync(standing, { recursive: true });

		const claim = await claimLock(pi, root, standing, SELF);

		expect(claim.status).toBe("refused");
		expect(claim.held).toBe(`pi:${process.ppid}:peer-session`);
		expect(verbsOf(calls)).toEqual(["worktree list"]);
	});
});
