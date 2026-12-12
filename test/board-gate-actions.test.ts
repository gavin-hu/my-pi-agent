/**
 * The board's write gate against every tool it can see.
 *
 * Two halves of one table. `TOOL_LANES` says what the lane makes of each tool — judged in one of
 * four shapes, or exempt with the reason stated — and `judged()` reads nothing else, so a tool the
 * table has no row for is allowed by the run rather than refused. That is deliberate (a gate must
 * never brick work it has no reason to judge) and it is why this walk exists: the completeness of
 * the table is caught here, where the author can still fix it, and not by a session meeting an
 * unjudged tool in the wild.
 *
 * `ACTION_JUDGED` says which action of `job`, `watch` and `git` does the work. Their verb lists live in
 * their own modules, and `test/boundaries.test.ts` refuses an extension's tests importing another
 * extension's modules — so the walk that holds the two to each other lives here, the one place
 * allowed to read both.
 */

import { describe, expect, test } from "bun:test";
import { ACTION_JUDGED, POWERSHELL_TOOL, TOOL_LANES } from "@gavin-hu/pi-bytefly-team/extensions/team/write-gate.ts";
import { JOB_ACTIONS } from "@gavin-hu/pi-bytefly/extensions/job/types.ts";
import { WATCH_ACTIONS } from "@gavin-hu/pi-bytefly/extensions/job/watch/types.ts";
import { ROOT_TOOL_NAMES } from "@gavin-hu/pi-bytefly/extensions/git/worktree/root-tools.ts";
import { GIT_ACTIONS } from "@gavin-hu/pi-bytefly/lib/record/workflow/actions.ts";
import { GIT_TOOL, JOB_TOOL, WATCH_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { registeredTools } from "./helpers/registered.ts";

/**
 * What a tool with no row is told, one line per tool.
 *
 * The sentence names the tool and the two ways out, because a walk that fails without saying which
 * tool it is about leaves the reader to diff a list — and an unstated hole is what this table ends.
 */
function unclassified(tools: readonly string[]): string {
	return tools
		.map(
			(tool) =>
				`\`${tool}\` is a tool a session can call and TOOL_LANES does not judge it — judge it by the lane, or exempt it with the reason`,
		)
		.join("\n");
}

describe("the write gate's classification", () => {
	test("classifies every tool a session can call, and names nothing it cannot", async () => {
		const callable = new Set<string>([
			...(await registeredTools()).map((tool) => tool.name),
			...ROOT_TOOL_NAMES,
			POWERSHELL_TOOL,
		]);
		const classified = new Set(Object.keys(TOOL_LANES));
		const missing = [...callable].filter((tool) => !classified.has(tool)).sort();
		const stale = [...classified].filter((tool) => !callable.has(tool)).sort();

		expect(missing, unclassified(missing)).toEqual([]);
		expect(stale, `TOOL_LANES names ${stale.join(", ")}, which no session can call`).toEqual([]);
	});

	test("states a reason for every exemption, because an unstated one is the omission this ends", () => {
		const thin = Object.entries(TOOL_LANES)
			.filter(([, verdict]) => "exempt" in verdict && verdict.exempt.trim().split(/\s+/).length < 4)
			.map(([tool]) => tool);
		expect(thin, "an exemption is a sentence that says why, not a word that says it was decided").toEqual([]);
	});

	test("points its action rows at the tools ACTION_JUDGED holds", () => {
		const actionJudged = Object.entries(TOOL_LANES)
			.filter(([, verdict]) => "judge" in verdict && verdict.judge === "action")
			.map(([tool]) => tool)
			.sort();
		expect(actionJudged).toEqual(Object.keys(ACTION_JUDGED).sort());
	});
});

describe("the write gate's action table", () => {
	test("classifies every action the two tools publish, and names nothing they do not", () => {
		expect(Object.keys(ACTION_JUDGED).sort()).toEqual([GIT_TOOL, JOB_TOOL, WATCH_TOOL].sort());
		const published: ReadonlyArray<readonly [string, readonly string[]]> = [
			[JOB_TOOL, JOB_ACTIONS],
			[WATCH_TOOL, WATCH_ACTIONS],
			[GIT_TOOL, GIT_ACTIONS],
		];
		for (const [tool, actions] of published) {
			const judged = ACTION_JUDGED[tool];
			if (judged === undefined) throw new Error(`${tool} is judged by no row at all`);
			// Both halves, so an action dropped from the record is a gap here rather than a silent
			// refusal at run time — the one failure a lane gate must not hide.
			expect([...judged.runs, ...judged.reads].sort()).toEqual([...actions].sort());
		}
	});
});
