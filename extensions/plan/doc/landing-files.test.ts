/**
 * The argv that names a landing's files: its shape, the call site that spends it, and the merge it
 * reads.
 *
 * Three proofs, and each covers what the others cannot. The pin fails if `-m` or `--first-parent`
 * is dropped. The call-site cases drive `filesDeviationAt` through a recording runner, so a call
 * site that kept the old invocation — or never called it — goes red here, which a pin on a
 * constant can never do. The gated case is the behaviour both stand for, on a real `--no-ff`
 * merge; it skips on a default run, which is why it is not the only proof.
 */

import { describe, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { planRecordingPi } from "../../../test/helpers/fixtures/plan.ts";
import { runSlowSuites } from "../../../test/helpers/slow-suite.ts";
import { filesDeviationAt } from "../index.ts";
import { LANDING_FILES_ARGV } from "./contract.ts";

const SHA = "43c49fb48563f828b77c85a513db7879ad57d3bd";
/** A plan that declared two files, so a landing can touch one and leave one. */
const PLAN = [
	"# A plan",
	"## File changes",
	"- ~ `extensions/plan/index.ts`",
	"- ~ `docs/extensions/plan.md`",
	"",
].join("\n");

describe("the argv", () => {
	test("asks a merge for its first parent's delta, with no header line to parse as a path", () => {
		expect(LANDING_FILES_ARGV(SHA)).toEqual(["show", "-m", "--first-parent", "--name-only", "--format=", SHA]);
	});
});

describe("the call site that spends it", () => {
	test("hands the landing's argv to the runner, and a touched file records no deviation", async () => {
		// The half a pin cannot see: `index.ts` itself must spend it. A call site that kept the old
		// invocation fails here, and one that never called it fails by recording no call at all.
		const { pi, calls } = planRecordingPi("extensions/plan/index.ts\ndocs/extensions/plan.md\n");

		const deviation = await filesDeviationAt(pi, "/repo", PLAN, SHA);

		expect(calls).toEqual([["git", ...LANDING_FILES_ARGV(SHA)]]);
		expect(deviation).toBeUndefined();
	});

	test("names the declared file the merge left out, and none it touched", async () => {
		const { pi } = planRecordingPi("extensions/plan/index.ts\n");

		const deviation = await filesDeviationAt(pi, "/repo", PLAN, SHA);

		expect(deviation?.section).toBe("File changes");
		expect(deviation?.did).toBe("left 1 file(s) of the plan untouched: docs/extensions/plan.md");
		expect(deviation?.did).not.toContain("extensions/plan/index.ts");
	});

	test("is silent rather than wrong when git answers nothing", async () => {
		// A merge this build cannot read is not evidence the plan was wrong, so the row is absent.
		const { pi } = planRecordingPi("", 1);

		expect(await filesDeviationAt(pi, "/repo", PLAN, SHA)).toBeUndefined();
	});
});

describe.skipIf(!runSlowSuites)("the argv over a real merge", () => {
	test("answers with the branch's own file, and with none of the trunk's", async () => {
		const root = mkdtempSync(join(tmpdir(), "pi-landing-files-"));
		/** git in the temporary repository, its output trimmed. */
		const git = (args: readonly string[]): string =>
			execFileSync("git", [...args], { cwd: root, encoding: "utf-8" }).trim();
		try {
			git(["init", "-q", "-b", "main"]);
			git(["config", "user.email", "plan@example.test"]);
			git(["config", "user.name", "plan"]);
			writeFileSync(join(root, "trunk.txt"), "one\n");
			git(["add", "."]);
			git(["commit", "-qm", "the trunk"]);
			// The branch moves, then the trunk moves: the merge carries the branch's file and not the
			// trunk's, which is the difference `--first-parent` makes and an empty answer hides.
			git(["checkout", "-q", "-b", "branch"]);
			writeFileSync(join(root, "branch.txt"), "two\n");
			git(["add", "."]);
			git(["commit", "-qm", "the branch"]);
			git(["checkout", "-q", "main"]);
			writeFileSync(join(root, "trunk.txt"), "one, moved\n");
			git(["add", "."]);
			git(["commit", "-qm", "the trunk moves"]);
			git(["merge", "--no-ff", "-qm", "merge the branch", "branch"]);
			const sha = git(["rev-parse", "HEAD"]);

			const { createExecRunner, runGitOrThrow } = await import("../../../lib/shared/git/runner.ts");
			const run = createExecRunner({
				exec: async (command: string, args: string[]) => {
					const result = spawnSync(command, args, { cwd: root, encoding: "utf-8" });
					return {
						stdout: result.stdout ?? "",
						stderr: result.stderr ?? "",
						code: result.status ?? 1,
						killed: false,
						truncated: false,
					};
				},
			});
			const out = await runGitOrThrow(run, LANDING_FILES_ARGV(sha), { cwd: root });
			const landed = out
				.split("\n")
				.map((line) => line.trim())
				.filter((line) => line !== "");

			expect(landed).toContain("branch.txt");
			expect(landed).not.toContain("trunk.txt");
			// The bug this card fixes in one argument: without `-m` the same merge answers nothing.
			expect(landed.length).toBeGreaterThan(0);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});
