/**
 * The changelog plan on its own: three trees in, the file a merge must leave or the sentence that
 * stops it.
 *
 * Driven through the plan's own seam rather than a landing, because this module is the whole of the
 * policy the verb applies and the verb's suite can only reach it after fetch, equality, ancestry and
 * the signed verb have all spoken. A case here says what the plan read and what it returned; nothing
 * merges, proves, undoes or pushes.
 */

import { describe, expect, test } from "bun:test";
import { type Answer, BASE, BULLET, CARD, CHANGELOG, fakeGit, LANDED, REVIEWED } from "../../test/helpers/land-git.ts";
import { changelogPlan } from "./changelog-plan.ts";
import type { GitCall } from "./git-call.ts";

/** The plan's seam over a script: the verb folds git's answer into one flag and one string, so this does too. */
function seamFor(script: Record<string, Answer | Answer[]>) {
	const git = fakeGit(script);
	const call: GitCall = async (args) => {
		const answer = await git.run(args, { cwd: "/checkout" });
		return { ok: answer.code === 0, out: `${answer.stdout}${answer.stderr}`.trim() };
	};
	return { call, calls: git.calls };
}

/** The three reads every plan makes before it decides anything. */
function threeTrees(branch: string, base: string = CHANGELOG) {
	return {
		[`merge-base ${BASE}`]: { stdout: `${BASE}\n` },
		[`show ${BASE}:CHANGELOG.md`]: { stdout: base },
		[`show ${REVIEWED}:CHANGELOG.md`]: { stdout: branch },
	};
}

/** The verbs a scripted plan ran, in order. */
function verbs(calls: string[][]): string[] {
	return calls.map((args) => args[0] ?? "");
}

/** The sentence a refusal answers with; a plan that returned one is the premise of every case here. */
function refusedBy(plan: Awaited<ReturnType<typeof changelogPlan>>): string {
	if (!("error" in plan)) throw new Error("expected a refusal, and the plan returned a file");
	return plan.error;
}

describe("the changelog a landing will leave", () => {
	test("reads the three trees and returns the file, without a merge or a push", async () => {
		const { call, calls } = seamFor(threeTrees(CHANGELOG));
		const plan = await changelogPlan(call, BASE, REVIEWED, CARD, { kind: "same" }, "main");
		expect(plan).toEqual({ bullet: BULLET, text: LANDED, write: true, stated: false });
		// The plan's blast radius is these four reads: main's tip is not the edit baseline, so the fork
		// is asked for before the trees are.
		expect(verbs(calls)).toEqual(["merge-base", "show", "show", "show"]);
	});

	test("a base that already carries the card's line writes nothing, and says so", async () => {
		// A re-landing: `insertBullet` hands the file back unchanged, so the plan reports the no-op
		// rather than a write that would add the same bullet twice.
		const { call, calls } = seamFor(threeTrees(LANDED, LANDED));
		const plan = await changelogPlan(call, BASE, REVIEWED, CARD, { kind: "same" }, "main");
		expect(plan).toEqual({ bullet: BULLET, text: LANDED, write: false, stated: true });
		expect(verbs(calls)).toEqual(["merge-base", "show", "show", "show"]);
	});

	test("a branch that edited the file refuses before anything is written", async () => {
		const typed = CHANGELOG.replace("### Changed\n\n", "### Changed\n\n- a bullet the branch typed itself\n\n");
		const { call, calls } = seamFor(threeTrees(typed));
		const plan = await changelogPlan(call, BASE, REVIEWED, CARD, { kind: "same" }, "main");
		expect(refusedBy(plan)).toContain("the branch edits CHANGELOG.md");
		expect(refusedBy(plan)).toContain(BULLET);
		expect(verbs(calls)).toEqual(["merge-base", "show", "show", "show"]);
	});

	test("a file with no `[Unreleased]` window names the one place a bullet may go", async () => {
		const closed = CHANGELOG.replace("## [Unreleased]\n", "");
		const { call } = seamFor(threeTrees(closed, closed));
		const plan = await changelogPlan(call, BASE, REVIEWED, CARD, { kind: "same" }, "main");
		expect(refusedBy(plan)).toContain("has no `## [Unreleased]` window");
	});
});

describe("the bootstrap path", () => {
	test("a tree carrying a different verb returns its own file, and writes nothing", async () => {
		const { call } = seamFor(threeTrees(LANDED));
		const plan = await changelogPlan(
			call,
			BASE,
			REVIEWED,
			CARD,
			{ kind: "differs", paths: ["lib/workflow/land.ts"] },
			"main",
		);
		expect(plan).toEqual({ bullet: BULLET, text: LANDED, write: false, stated: false });
	});

	test("a tree carrying a different verb and no line is told the line, and the branch it holds", async () => {
		const { call } = seamFor(threeTrees(CHANGELOG));
		const plan = await changelogPlan(
			call,
			BASE,
			REVIEWED,
			CARD,
			{ kind: "differs", paths: ["lib/workflow/land.ts"] },
			"main",
		);
		expect(refusedBy(plan)).toContain("the signed tree changes the landing verb");
		expect(refusedBy(plan)).toContain("holds the verb from `main`");
		expect(refusedBy(plan)).toContain(BULLET);
	});
});

describe("a link a move left behind", () => {
	/** The fixture with a historical bullet's link, and the same bullet after the move repaired it. */
	const dead = CHANGELOG.replace(
		"- an earlier feature\n",
		"- an earlier feature ([the schema](./lib/tool-schema.ts))\n",
	);
	const repaired = dead.replace("./lib/tool-schema.ts", "./lib/host/tool-schema.ts");

	test("is proven against the branch's tree and carried into main's copy", async () => {
		// The branch changed only the link target, which the edit comparison sets aside; the tree then
		// says the old path is gone and the new one is there, so the merge keeps the repaired link.
		const { call, calls } = seamFor({
			...threeTrees(repaired, dead),
			"ls-tree -r": { stdout: "lib/host/tool-schema.ts\n" },
		});
		const plan = await changelogPlan(call, BASE, REVIEWED, CARD, { kind: "same" }, "main");
		expect(plan).toMatchObject({ write: true });
		expect("text" in plan && plan.text).toContain("./lib/host/tool-schema.ts");
		expect("text" in plan && plan.text).not.toContain("./lib/tool-schema.ts");
		expect(verbs(calls)).toEqual(["merge-base", "show", "show", "show", "ls-tree"]);
	});

	test("a rewrite to a path the tree does not carry is refused", async () => {
		const { call } = seamFor({ ...threeTrees(repaired, dead), "ls-tree -r": { stdout: "lib/host/other.ts\n" } });
		const plan = await changelogPlan(call, BASE, REVIEWED, CARD, { kind: "same" }, "main");
		expect(refusedBy(plan)).toContain("this tree carries no `lib/host/tool-schema.ts`");
	});
});
