/**
 * The argv that names a landing's files: its shape, the call site that spends it, and the merge it
 * reads.
 *
 * Three proofs, and each covers what the others cannot. The pin fails if `-m` or `--first-parent`
 * is dropped. The call-site cases drive `filesDeviationAt` through a recording runner, so a call
 * site that kept the old invocation — or never called it — goes red here, which a pin on a
 * constant can never do. The gated case is the behaviour both stand for, on a real `--no-ff`
 * merge; it skips on a default run, which is why it is not the only proof.
 *
 * The marks are the other half of the same promise: a surface names its files (`— files:`), the
 * section is composed from them, and the close's row says which surface promised a file — or that
 * none did. Those cases are here because this is the suite whose subject is "where the plan
 * declared its files", and the parser they drive is the one the close reads.
 */

import { describe, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { planRecordingPi } from "../../../../../test/helpers/fixtures/plan.ts";
import { runSlowSuites } from "../../../../../test/helpers/slow-suite.ts";
import { filesDeviationAt } from "../index.ts";
import { composeSchemaTwo } from "../plan-compose.ts";
import { declaredFiles, filesDeviation, LANDING_FILES_ARGV, markedFiles } from "./files.ts";
import { sectionProblems } from "./contract.ts";
import { sectionText } from "./scan.ts";

const SHA = "43c49fb48563f828b77c85a513db7879ad57d3bd";
/** A plan that declared two files, so a landing can touch one and leave one. */
const PLAN = ["# A plan", "## Files", "- ~ `extensions/plan/index.ts`", "- ~ `docs/extensions/plan.md`", ""].join("\n");

/** A mark line, as a writer types it: a marker, then a bare or backticked path. */
function marks(...files: string[]): string {
	return `— files: ${files.join(" · ")}`;
}

/**
 * A whole plan whose files live as marks under its context, with no `## Files` section at
 * all — the shape the composition exists for.
 *
 * `marks` is also written as a section in the cases that hand a body where the two disagree.
 */
function markedBody(marked: string): string {
	return [
		"# A plan",
		"## Goal",
		"It still works.",
		"— not-doing: Nothing else.",
		"",
		"## Context",
		"Why it is needed.",
		marked,
		"",
		"## Contracts",
		"",
		"— none: no interface moves in this plan",
		"",
		"## Risks",
		"- A bucket per host could leak — guard: the suite shows it",
		"## Verification",
		"— keeps: it shows → it still shows",
		"",
		"- [ ] It still shows — run: `bun test`.",
		"## Steps",
		"- One move — gate: judged.",
		"",
	].join("\n");
}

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

		expect(deviation?.section).toBe("Files");
		expect(deviation?.did).toBe(
			"left 1 file(s) of the plan untouched: docs/extensions/plan.md (no surface claimed it)",
		);
		expect(deviation?.did).not.toContain("extensions/plan/index.ts");
	});

	test("is silent rather than wrong when git answers nothing", async () => {
		// A merge this build cannot read is not evidence the plan was wrong, so the row is absent.
		const { pi } = planRecordingPi("", 1);

		expect(await filesDeviationAt(pi, "/repo", PLAN, SHA)).toBeUndefined();
	});
});

describe("the plan's file marks", () => {
	test("are read off a surface's own line, with the markers the section takes", () => {
		const body = markedBody(marks("+ extensions/plan/doc/contract.ts", "~ `a path/with a space.md`"));
		expect(markedFiles(body)).toEqual([
			{ mark: "~", path: "a path/with a space.md", surface: "Context" },
			{ mark: "+", path: "extensions/plan/doc/contract.ts", surface: "Context" },
		]);
		// Nothing is written as a section yet, so the declared list is the marks' own paths.
		expect(declaredFiles(body)).toEqual(["a path/with a space.md", "extensions/plan/doc/contract.ts"]);
	});

	test("compose the section a plan no longer types, in path order with the markers kept", () => {
		const body = markedBody(marks("~ extensions/plan/doc/landing-files.test.ts", "+ extensions/plan/doc/contract.ts"));
		const composed = composeSchemaTwo({ content: body });
		expect(composed.ok).toBe(true);
		if (!composed.ok) return;
		const section = sectionText(composed.body, "Files") ?? "";
		expect(section).toContain("- + `extensions/plan/doc/contract.ts`");
		expect(section).toContain("- ~ `extensions/plan/doc/landing-files.test.ts`");
		// Path order, not the order the writer named them in: the same marks compose one section.
		expect(section.indexOf("contract.ts")).toBeLessThan(section.indexOf("landing-files.test.ts"));
		expect(sectionProblems(composed.body)).toEqual([]);
	});

	test("replace a hand-written section with the composition from the marks", () => {
		const written = markedBody(marks("~ docs/x.md")) + "## Files\n\n- ~ `src/other.ts`\n";
		const kept = composeSchemaTwo({ content: written });
		expect(kept.ok).toBe(true);
		if (!kept.ok) return;
		expect(sectionText(kept.body, "Files")).toContain("`docs/x.md`");
		expect(sectionText(kept.body, "Files")).not.toContain("src/other.ts");

		// A stored plan hand-edited so still carries the disagreement row on the review side.
		expect(sectionProblems(written).join("\n")).toContain("only the section: src/other.ts");
	});

	test("refuse malformed marks naming the canonical `·` production and the single-line rule", () => {
		const malformed = ["— files: ~ a.ts, ~ b.ts", "— files:", "— files: ~ a.ts\n  - ~ b.ts", "— files: ~ src/"];
		for (const mark of malformed) {
			const refused = composeSchemaTwo({ content: markedBody(mark) });
			expect(refused.ok, mark).toBe(false);
			if (refused.ok) continue;
			expect(refused.message, mark).toContain("malformed file mark");
			expect(refused.message, mark).toContain("·");
			expect(refused.message, mark).toContain("<path>");
			expect(refused.message, mark).toContain("one — files: line");
		}
	});

	test("refuse a second `— files:` line as one line only", () => {
		const refused = composeSchemaTwo({ content: markedBody("— files: ~ a.ts\n— files: + b.ts") });
		expect(refused.ok).toBe(false);
		if (refused.ok) return;
		expect(refused.message).toContain("has a second — files: line");
		expect(refused.message).toContain("one line only");
	});

	test("refuse a hand-written section with no marks, naming the Context line", () => {
		const written = markedBody("Why it is needed.") + "## Files\n\n- ~ `docs/x.md`\n";
		const refused = composeSchemaTwo({ content: written });
		expect(refused.ok).toBe(false);
		if (!refused.ok) {
			expect(refused.message).toContain("`## Context`");
			expect(refused.message).toContain("must not be hand-written");
		}
	});

	test("name the surface a landing promised a file on, or say no surface claimed it", () => {
		const surfaces = markedFiles(markedBody(marks("~ docs/x.md")));
		const untouched = filesDeviation(["docs/x.md", "src/gone.ts"], [], SHA, surfaces);
		expect(untouched?.did).toContain("docs/x.md (promised by ## Context)");
		expect(untouched?.did).toContain("src/gone.ts (no surface claimed it)");

		// Without the marks a caller gets the bare paths, which is what a plan predating them earns.
		expect(filesDeviation(["docs/x.md"], [], SHA)?.did).toBe("left 1 file(s) of the plan untouched: docs/x.md");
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

			const { createExecRunner, runGitOrThrow } = await import("@gavin-hu/pi-bytefly/lib/host/git/runner.ts");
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
