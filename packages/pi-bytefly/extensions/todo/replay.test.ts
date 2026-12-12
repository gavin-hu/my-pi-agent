/**
 * The todo session, written and read back: one funnel, and the list lives in `details`.
 *
 * The four suites beside this one are module suites — `tools.test.ts` calls `registerTools`,
 * `runtime.test.ts` drives `createTodoRuntime`, `lag-reminder.test.ts` calls the nudge policy.
 * This one crosses the boundary the host crosses: `todo(pi)`, a tool call, the branch row the
 * host appends, and a second session over that branch. That is the only place the invariant can
 * be asserted, because `todo` publishes no custom entry at all — `lib/record/todo/replay.ts` folds
 * tool-result `details`, so a double whose branch carried only custom entries could not replay
 * this extension in any form.
 *
 * The imports are the rule: the factory and its nudge type from `./index.ts`, the tool name from
 * `lib/`, the kernel, and the env helpers for a hermetic cwd. Nothing from `tools.ts`,
 * `runtime.ts`, `format.ts` or `nudge.ts`, so a red names a behaviour.
 *
 * Hermetic on purpose: `session_start` reads `<cwd>/.pi/bytefly.json` and the agent directory's
 * copy, so both are temp dirs here. Otherwise the widget under test would be whatever this
 * developer's own config says, and the case would pass on one machine and fail on another.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { useAgentDir, tempDir } from "../../../../test/helpers/env.ts";
import { lastWidget } from "../../../../test/helpers/entries.ts";
import { fakeTheme, fakeTui, screenText } from "../../../../test/helpers/fakes.ts";
import { openSession, type Session } from "../../../../test/kernel/session.ts";
import { TODO_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import todo, { TODO_NUDGE_CONTEXT_TYPE } from "./index.ts";

const OPEN_LIST = [
	{ content: "Write the kernel", status: "in_progress", activeForm: "Writing the kernel" },
	{ content: "Read it back", status: "pending" },
];

/** Two items in progress, which the list's own rules refuse. */
const TWO_IN_FLIGHT = [
	{ content: "One", status: "in_progress", activeForm: "Doing one" },
	{ content: "Two", status: "in_progress", activeForm: "Doing two" },
];

let cwd = "";
let restoreAgentDir = (): void => {};

beforeAll(() => {
	cwd = tempDir("pi-todo-replay-");
	const agent = useAgentDir("pi-todo-replay-agent-");
	restoreAgentDir = agent.restore;
});

afterAll(() => {
	restoreAgentDir();
	rmSync(cwd, { recursive: true, force: true });
});

/** A session on a temp cwd; `print` mode reads the list through `/todos`' notice. */
function open(options: { mode?: string } = {}): Promise<Session> {
	return openSession(todo, { mode: options.mode ?? "tui", cwd });
}

/** The rail as a reader sees it, or `undefined` when the session draws none. */
function railOf(view: Session): string | undefined {
	const content = lastWidget(view.record.widgetCalls);
	if (content === undefined) return undefined;
	if (typeof content !== "function") throw new Error("the todo rail is a widget factory");
	const component = content(fakeTui(24), fakeTheme) as Parameters<typeof screenText>[0];
	return screenText(component, 80);
}

/** What `/todos` prints in a non-interactive session. */
function listingOf(view: Session): string {
	return view.record.notifications.at(-1) ?? "";
}

/** The branch rows that are a tool result for the `todo` tool. */
function todoRows(view: Session): unknown[] {
	return view.branch().filter((row) => {
		const message = (row as { message?: { toolName?: string } }).message;
		return message?.toolName === TODO_TOOL;
	});
}

describe("todo through one session", () => {
	test("a write leaves one tool result on the branch and no custom entry", async () => {
		const view = await open();

		const result = await view.call(TODO_TOOL, { todos: OPEN_LIST });

		expect(result.details).toEqual({ todos: OPEN_LIST, action: "write" });
		expect(view.entries).toEqual([]);
		expect(todoRows(view)).toHaveLength(1);
		// The rail draws the in-progress row's activeForm, not its content.
		expect(railOf(view)).toContain("Writing the kernel");
	});

	test("a second session over that branch lists the same items", async () => {
		const live = await open();
		await live.call(TODO_TOOL, { todos: OPEN_LIST });

		// The revived session never saw the call: `details` on the branch is its only route.
		const revived = await live.restart({ mode: "print" });
		await revived.command("todos", "");

		const listing = listingOf(revived);
		for (const item of OPEN_LIST) expect(listing).toContain(item.content);
	});

	test("a refused write carries the previous list and is ignored by the fold", async () => {
		const view = await open();
		await view.call(TODO_TOOL, { todos: OPEN_LIST });

		const refused = await view.call(TODO_TOOL, { todos: TWO_IN_FLIGHT });

		expect(refused.isError).toBe(true);
		// The host records the failed call on the branch too, so the fold has to skip it rather
		// than the double having quietly dropped it.
		expect(todoRows(view)).toHaveLength(2);
		expect((refused.details as { todos?: unknown }).todos).toEqual(OPEN_LIST);
		expect((refused.details as { error?: unknown }).error).toBeString();

		const revived = await view.restart({ mode: "print" });
		await revived.command("todos", "");
		const listing = listingOf(revived);
		expect(listing).toContain("Write the kernel");
		expect(listing).not.toContain("Doing one");
	});

	test("a clear is the branch's fact: a third session draws no rail", async () => {
		const live = await open();
		await live.call(TODO_TOOL, { todos: OPEN_LIST });

		const cleared = await live.call(TODO_TOOL, { todos: [] });

		expect(cleared.details).toEqual({ todos: [], action: "clear" });
		expect(railOf(live)).toBeUndefined();

		const revived = await live.restart();
		expect(railOf(revived)).toBeUndefined();
	});

	test("a run that did work nudges once, through the host's own boundary", async () => {
		const view = await open({ mode: "print" });
		await view.call(TODO_TOOL, { todos: OPEN_LIST });

		// A new turn clears the lag window, then one file write sets it: the list still has an
		// open item, so a single mutation is enough evidence for the reminder.
		await view.emit("before_agent_start", {});
		await view.emit("tool_execution_end", { toolName: "write", isError: false, result: { details: {} } });

		const [settled] = await view.emit("agent_before_settle", {
			outcome: "completed",
			entries: [],
			context: { canContinue: true },
		});
		const asked = (settled as { entries?: Array<Record<string, unknown>>; continue?: unknown }).entries ?? [];

		expect(asked).toHaveLength(1);
		expect(asked[0]?.customType).toBe(TODO_NUDGE_CONTEXT_TYPE);
		expect(asked[0]?.display).toBe(false);
		expect(String(asked[0]?.content)).toContain("todo");

		// One reminder per turn, so a second settle asks for nothing.
		const [again] = await view.emit("agent_before_settle", {
			outcome: "completed",
			entries: [],
			context: { canContinue: true },
		});
		expect(again).toBeUndefined();
	});

	test("a session that ended draws no list and refuses a call", async () => {
		const view = await open();
		await view.call(TODO_TOOL, { todos: OPEN_LIST });

		await view.shutdown();

		expect(view.closed).toBe(true);
		expect(railOf(view)).toBeUndefined();
		// The same state `goal` proves: at two consumers it is the kernel's contract, not one hook's.
		await expect(view.call(TODO_TOOL, { todos: OPEN_LIST })).rejects.toThrow(/shut down/);
	});

	test("a print session draws no list and answers through the notice", async () => {
		const view = await open({ mode: "print" });

		// Written first, so the absence below is about the mode and not an empty list.
		await view.call(TODO_TOOL, { todos: OPEN_LIST });
		await view.command("todos", "");

		expect(lastWidget(view.record.widgetCalls)).toBeUndefined();
		expect(view.record.widgetCalls).toEqual([]);
		// In `print` the command answers with its listing instead of mounting the screen it opens in `tui`.
		expect(view.record.customCalls).toEqual([]);
		expect(listingOf(view)).toContain("Write the kernel");
	});
});
