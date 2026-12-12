/**
 * The one case that checks the session double against Pi itself.
 *
 * `test/kernel/session.ts` writes two kinds of branch row, and every extension that replays reads them through
 * `lib/`'s folds — `lastGoal`, `lastList`, `toolResultDetails`. Those folds are the contract: if a consumer cannot
 * tell a branch the double wrote from a branch the host wrote, the double is faithful where it counts, and if it
 * can, the double is wrong in the place a suite would never notice.
 *
 * So this case does not compare row shapes textually. It writes the same state twice — once through a real
 * `SessionManager`, once through `openSession` and a tool call — and asserts both folds return the same answer over
 * both branches, plus that the host's own reader accepts the double's tool-result row.
 *
 * Real here means the host's own `SessionManager`, which is constructible with a directory and nothing else:
 * measured, `SessionManager.create(cwd, sessionDir)` needs no model, no credential and no network. `ExtensionRunner`
 * is deliberately not used — it wants a `ModelRegistry`, which wants a `ModelRuntime`, and none of that is needed to
 * answer the question this case asks.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { GOAL_ENTRY_TYPE, type Goal } from "@gavin-hu/pi-bytefly/lib/record/goal/record.ts";
import { lastGoal } from "@gavin-hu/pi-bytefly/lib/record/goal/replay.ts";
import { GOAL_TOOL, TODO_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { toolResultDetails } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import { lastList } from "@gavin-hu/pi-bytefly/lib/record/todo/replay.ts";
import goal from "@gavin-hu/pi-bytefly/extensions/goal/index.ts";
import todo from "@gavin-hu/pi-bytefly/extensions/todo/index.ts";
import { tempDir } from "../helpers/env.ts";
import { openSession } from "../kernel/session.ts";

const GOAL: Goal = { objective: "ship it", status: "active" };
const TODOS = [
	{ content: "Write the kernel", status: "in_progress" as const },
	{ content: "Read it back", status: "pending" as const },
];

const dirs: string[] = [];

afterAll(() => {
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** A real session, as the host builds one: a branch in a temp directory and nothing else. */
function realBranch(): SessionManager {
	const dir = tempDir("pi-acceptance-");
	dirs.push(dir);
	return SessionManager.create(dir, dir);
}

/** What Pi appends when a tool returns; spelled out because the host takes the whole message. */
function appendedResult(manager: SessionManager, toolName: string, details: unknown): void {
	manager.appendMessage({
		role: "toolResult",
		toolCallId: "call-1",
		toolName,
		content: [{ type: "text", text: "ok" }],
		details,
		isError: false,
		timestamp: Date.now(),
	} as never);
}

describe("the session double against the host", () => {
	test("the folds read a real branch and the double's branch the same way", async () => {
		const real = realBranch();
		real.appendCustomEntry(GOAL_ENTRY_TYPE, { goal: GOAL });
		appendedResult(real, TODO_TOOL, { todos: TODOS, action: "write" });

		const wrote = await openSession(goal);
		await wrote.call(GOAL_TOOL, { objective: "ship it" });
		const listed = await openSession(todo, { cwd: dirs.at(-1) });
		await listed.call(TODO_TOOL, { todos: TODOS });

		// The goal fold is the same reader for both kinds of branch, and it answers the same.
		expect(lastGoal(real.getBranch())).toEqual(GOAL);
		expect(lastGoal(wrote.branch())).toEqual(GOAL);

		// But `goal` publishes *two* fold arms — the custom entry and the result's `details` — and the arm the
		// double claims is the entry. Read the entries alone, or a broken `customType` is answered by the
		// legacy arm and this case passes for the wrong reason (#1225 found the same blind spot in the funnel).
		expect(lastGoal(wrote.entries)).toEqual(GOAL);

		// The todo fold has one arm, so the whole branch is the assertion: its only record is `details`.
		expect(lastList(real.getBranch())).toEqual(lastList(listed.branch()));

		// And the host's own reader accepts the row the double wrote, not merely its own.
		expect(toolResultDetails(listed.branch().at(-1), TODO_TOOL)?.todos).toEqual(TODOS);
	});
});
