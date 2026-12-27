import { describe, expect, test } from "bun:test";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { RunGit } from "@gavin-hu/pi-bytefly/lib/host/git/runner.ts";
import { landCard, publishLocalTrunk, resolveLandingTrunk, type LandTrunk } from "./land.ts";
import type { LandingVerb } from "./verb.ts";

/** One git call a fake answered, with the tree it ran in. */
interface FakeCall {
	args: string[];
	cwd: string;
}

/** The answer a fake runner gives: git's streams and exit, or nothing for an unexpected call. */
interface FakeResult {
	stdout?: string;
	stderr?: string;
	code?: number;
}

/** A runner over a handler, recording every call it answers. */
function fakeRunner(handler: (args: string[], cwd: string) => FakeResult | undefined, calls: FakeCall[] = []): RunGit {
	return async (args, options) => {
		calls.push({ args, cwd: options.cwd });
		const answer = handler(args, options.cwd);
		if (answer === undefined) throw new Error(`unexpected git call: ${args.join(" ")}`);
		return { stdout: answer.stdout ?? "", stderr: answer.stderr ?? "", code: answer.code ?? 0 };
	};
}

/** A runner that answers mode resolution: the remote url, the default branch, and the current branch. */
function originRunner(origin: string | undefined, seen: string[][] = [], branch = "main"): RunGit {
	const ok = (stdout: string) => ({ stdout, stderr: "", code: 0 });
	const fail = { stdout: "", stderr: "", code: 1 };
	return async (args) => {
		seen.push(args);
		const joined = args.join(" ");
		if (args[0] === "config" && args[1] === "--get" && args[2] === "remote.origin.url") {
			return origin === undefined ? fail : ok(`${origin}\n`);
		}
		if (joined === "symbolic-ref --quiet --short refs/remotes/origin/HEAD") return fail;
		if (joined === `rev-parse --verify --quiet refs/heads/${branch}`) return ok("abc\n");
		if (joined.startsWith("rev-parse --verify --quiet refs/heads/")) return fail;
		if (joined === "rev-parse --abbrev-ref HEAD") return ok(`${branch}\n`);
		throw new Error(`unexpected git call: ${joined}`);
	};
}

/** One `git worktree list --porcelain` entry, exercised for the branch it holds. */
function worktree(path: string, branch?: string): string {
	return `worktree ${path}\nHEAD abcdef12\n${branch === undefined ? "" : `branch refs/heads/${branch}\n`}\n`;
}

/** The pinned trunk and the merge the local publication would advance it to. */
const BASE = "a".repeat(40);
const MERGE = "b".repeat(40);
const ARENA = "/repo/.pi/landing/token";

describe("landing trunk resolution", () => {
	test("auto with an origin resolves the remote trunk", async () => {
		expect(await resolveLandingTrunk(originRunner("git@github.com:gavin-hu/my-pi-agent.git"), "/repo")).toEqual({
			trunk: { mode: "remote", branch: "main", ref: "origin/main", label: "origin main" },
		});
	});

	test("auto without an origin resolves the local trunk", async () => {
		expect(await resolveLandingTrunk(originRunner(undefined), "/repo")).toEqual({
			trunk: { mode: "local", branch: "main", ref: "refs/heads/main", label: "local main" },
		});
	});

	test("explicit local chooses local even when an origin exists", async () => {
		expect(
			await resolveLandingTrunk(originRunner("git@github.com:gavin-hu/my-pi-agent.git"), "/repo", "local"),
		).toEqual({
			trunk: { mode: "local", branch: "main", ref: "refs/heads/main", label: "local main" },
		});
	});

	test("auto follows a local master default when no main exists", async () => {
		expect(await resolveLandingTrunk(originRunner(undefined, [], "master"), "/repo")).toEqual({
			trunk: { mode: "local", branch: "master", ref: "refs/heads/master", label: "local master" },
		});
	});

	test("explicit remote refuses without an origin, naming the local mode and the remote", async () => {
		const refused = await resolveLandingTrunk(originRunner(undefined), "/repo", "remote");
		expect("error" in refused).toBe(true);
		if ("error" in refused) {
			expect(refused.error).toContain("origin");
			expect(refused.error).toContain("local");
			expect(refused.error).toContain("team.land.mode");
		}
	});
});

describe("local landing publication", () => {
	interface PublishFixture {
		worktrees: string;
		tip?: string;
		status?: string;
		update?: FakeResult;
		fastForward?: FakeResult;
	}

	function publishRunner(fixture: PublishFixture, calls: FakeCall[] = []): RunGit {
		return fakeRunner((args) => {
			if (args[0] === "worktree" && args[1] === "list") return { stdout: fixture.worktrees };
			if (args[0] === "rev-parse") return { stdout: fixture.tip ?? "" };
			if (args[0] === "-c" && args[2] === "status") return { stdout: fixture.status ?? "" };
			if (args[0] === "update-ref") return fixture.update ?? {};
			if (args[0] === "merge" && args[1] === "--ff-only") return fixture.fastForward ?? {};
			return undefined;
		}, calls);
	}

	test("publishes a non-checked-out local main with a compare-and-swap update-ref", async () => {
		const calls: FakeCall[] = [];
		const run = publishRunner({ worktrees: worktree("/repo", "other") }, calls);
		expect(await publishLocalTrunk({ run, cwd: ARENA, branch: "main", base: BASE, merge: MERGE })).toEqual({
			published: "local main",
		});
		expect(calls.find((call) => call.args[0] === "update-ref")?.args).toEqual([
			"update-ref",
			"refs/heads/main",
			MERGE,
			BASE,
		]);
		expect(calls.some((call) => call.args[0] === "merge")).toBe(false);
	});

	test("refuses a local main that moved off the pinned base, before touching the checkout", async () => {
		const calls: FakeCall[] = [];
		const moved = "c".repeat(40);
		const run = publishRunner({ worktrees: worktree("/repo", "main"), tip: `${moved}\n` }, calls);
		const answer = await publishLocalTrunk({ run, cwd: ARENA, branch: "main", base: BASE, merge: MERGE });
		expect("error" in answer).toBe(true);
		if ("error" in answer) {
			expect(answer.error).toContain("moved");
			expect(answer.error).toContain("nothing was published");
		}
		expect(calls.some((call) => call.args[0] === "merge")).toBe(false);
		expect(calls.some((call) => call.args[0] === "update-ref")).toBe(false);
	});

	test("refuses a dirty checkout holding local main, naming the path", async () => {
		const calls: FakeCall[] = [];
		const run = publishRunner(
			{ worktrees: worktree("/repo", "main"), tip: `${BASE}\n`, status: " M src/a.ts\n" },
			calls,
		);
		const answer = await publishLocalTrunk({ run, cwd: ARENA, branch: "main", base: BASE, merge: MERGE });
		expect("error" in answer).toBe(true);
		if ("error" in answer) {
			expect(answer.error).toContain("uncommitted");
			expect(answer.error).toContain("/repo");
			expect(answer.error).toContain("src/a.ts");
			expect(answer.error).toContain("nothing was published");
		}
		expect(calls.some((call) => call.args[0] === "merge")).toBe(false);
	});

	test("fast-forwards a clean checkout holding local main, then reports the local trunk", async () => {
		const calls: FakeCall[] = [];
		const run = publishRunner({ worktrees: worktree("/repo", "main"), tip: `${BASE}\n`, status: "" }, calls);
		expect(await publishLocalTrunk({ run, cwd: ARENA, branch: "main", base: BASE, merge: MERGE })).toEqual({
			published: "local main",
		});
		const merged = calls.find((call) => call.args[0] === "merge");
		expect(merged?.cwd).toBe("/repo");
		expect(merged?.args).toEqual(["merge", "--ff-only", MERGE]);
		expect(calls.some((call) => call.args[0] === "update-ref")).toBe(false);
	});

	test("refuses a failed update-ref and a failed fast-forward without claiming publication", async () => {
		const refusedUpdate = await publishLocalTrunk({
			run: publishRunner({
				worktrees: worktree("/repo", "other"),
				update: { code: 1, stdout: "fatal: cannot lock ref" },
			}),
			cwd: ARENA,
			branch: "main",
			base: BASE,
			merge: MERGE,
		});
		expect("error" in refusedUpdate && refusedUpdate.error).toContain("nothing was published");

		const refusedMerge = await publishLocalTrunk({
			run: publishRunner({
				worktrees: worktree("/repo", "main"),
				tip: `${BASE}\n`,
				status: "",
				fastForward: { code: 1, stdout: "fatal: Not possible to fast-forward" },
			}),
			cwd: ARENA,
			branch: "main",
			base: BASE,
			merge: MERGE,
		});
		expect("error" in refusedMerge && refusedMerge.error).toContain("nothing was published");
	});

	test("refuses when more than one worktree claims local main", async () => {
		const calls: FakeCall[] = [];
		const run = publishRunner({ worktrees: worktree("/repo", "main") + worktree("/other", "main") }, calls);
		const answer = await publishLocalTrunk({ run, cwd: ARENA, branch: "main", base: BASE, merge: MERGE });
		expect("error" in answer && answer.error).toContain("more than one");
		expect(calls.some((call) => call.args[0] === "merge")).toBe(false);
		expect(calls.some((call) => call.args[0] === "update-ref")).toBe(false);
	});
});

describe("landCard on the local trunk", () => {
	const card = {
		id: "1871",
		title: "Support local and remote landing modes in the card land verb",
		paths: ["packages/pi-bytefly-team/extensions/team/card"],
		lane: "execute",
	} as Card;
	const verb: LandingVerb = {
		landCard: async () => {
			throw new Error("unexpected nested landing");
		},
		landSubject: () => "feat(team): local landing",
		landScopeProblem: () => undefined,
	};

	test("passes the resolved local trunk to resume, announces it, and never fetches", async () => {
		const calls: FakeCall[] = [];
		const run = fakeRunner((args) => {
			const joined = args.join(" ");
			if (args[0] === "config" && args[1] === "--get" && args[2] === "remote.origin.url") {
				return { code: 1 };
			}
			if (joined === "symbolic-ref --quiet --short refs/remotes/origin/HEAD") return { code: 1 };
			if (joined === "rev-parse --verify --quiet refs/heads/main") return { stdout: "abc\n" };
			if (joined.startsWith("rev-parse --verify --quiet refs/heads/")) return { code: 1 };
			if (joined === "rev-parse --abbrev-ref HEAD") return { stdout: "main\n" };
			if (args[0] === "branch" && args[1] === "-d") return {};
			return undefined;
		}, calls);
		const seen: LandTrunk[] = [];
		const answer = await landCard({
			card,
			cwd: "/repo",
			reviewed: { sha: "d".repeat(40), branch: "worktree-card-1871", tree: "e".repeat(40) },
			run,
			verb,
			resume: async (trunk) => {
				seen.push(trunk);
				return { merge: MERGE, subject: "feat(team): local landing" };
			},
		});
		expect(seen).toEqual([{ mode: "local", branch: "main", ref: "refs/heads/main", label: "local main" }]);
		if ("error" in answer) throw new Error(answer.error);
		expect(answer.resumed).toBe(true);
		expect(answer.published).toBe("local main");
		expect(calls.some((call) => call.args[0] === "fetch")).toBe(false);
	});
});
