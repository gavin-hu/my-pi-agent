/**
 * End-to-end wiring for the goal extension: registration, the `/goal` command
 * grammar and flow, the session hooks, the injected reminder, and the widget.
 * Pure formatting, the tool and runtime state live in their own suites.
 */
import { describe, expect, test } from "bun:test";
import { ENV_DISABLED_EXTENSIONS } from "../../lib/host/env.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { lastWidget, otherMessage } from "../../test/helpers/entries.ts";
import { withEnv } from "../../test/helpers/env.ts";
import { emitCollect as emit, makeFakePi } from "../../test/helpers/fakes.ts";
import { goalContextMessage, resultEntry, todoEntry } from "../../test/helpers/fixtures/goal.ts";
import { GOAL_VERBS, type GoalCommand, completeGoalArg, parseGoalCommand } from "./commands.ts";
import { GOAL_HELP } from "./format.ts";
import goal, { GOAL_CONTEXT_MARKER } from "./index.ts";
import { TOOL_NAME } from "./tools.ts";
import { WIDGET_KEY } from "./tui.ts";
import type { Goal } from "./types.ts";

const active = (objective: string): Goal => ({ objective, status: "active" });
const done = (objective: string): Goal => ({ objective, status: "done" });

describe("/goal argument grammar", () => {
	const cases: Array<[string, GoalCommand]> = [
		["", { kind: "show" }],
		["   ", { kind: "show" }],
		["help", { kind: "usage" }],
		["HELP", { kind: "usage" }],
		["clear", { kind: "clear" }],
		["Clear", { kind: "clear" }],
		["done", { kind: "done" }],
		["DONE", { kind: "done" }],
		["ship the parser", { kind: "prompt", text: "ship the parser" }],
		// Nothing takes an argument, so a word that is not alone is the objective.
		["clear the cache", { kind: "prompt", text: "clear the cache" }],
		["done already", { kind: "prompt", text: "done already" }],
		["help me refactor", { kind: "prompt", text: "help me refactor" }],
		// And the verbs this build does not have are objectives, not commands.
		["set", { kind: "prompt", text: "set" }],
		["set ship the parser", { kind: "prompt", text: "set ship the parser" }],
		["edit", { kind: "prompt", text: "edit" }],
		["raw ship the parser", { kind: "prompt", text: "raw ship the parser" }],
		["achieved", { kind: "prompt", text: "achieved" }],
		["-h", { kind: "prompt", text: "-h" }],
	];

	for (const [input, expected] of cases) {
		test(`parses ${JSON.stringify(input)}`, () => {
			expect(parseGoalCommand(input)).toEqual(expected);
		});
	}

	test("the verb table is the only list: every verb completes and is named in the help", () => {
		for (const verb of GOAL_VERBS) {
			expect(completeGoalArg(verb.word)).toContainEqual({ value: verb.word, label: verb.word });
			expect(GOAL_HELP).toContain(verb.word);
		}
	});

	test("completes a keyword in any case, as the parser accepts it", () => {
		expect(completeGoalArg("D")).toContainEqual({ value: "done", label: "done" });
		expect(completeGoalArg("CL")).toContainEqual({ value: "clear", label: "clear" });
		expect(completeGoalArg("fix the bug")).toBeNull();
	});

	test("a bare verb is never treated as a prompt or as the show form", () => {
		for (const verb of GOAL_VERBS) {
			const kind = parseGoalCommand(verb.word).kind;
			expect(kind).not.toBe("prompt");
			expect(kind).not.toBe("show");
		}
	});
});

describe("goal extension registration and lifecycle", () => {
	test("registers nothing when disabled through PI_DISABLED_EXTENSIONS", async () => {
		await withEnv({ [ENV_DISABLED_EXTENSIONS]: "goal" }, () => {
			const { pi, tools, commands, handlers } = makeFakePi();
			goal(pi);
			expect(tools.size).toBe(0);
			expect(commands.size).toBe(0);
			expect(handlers.size).toBe(0);
		});
	});

	test("registers the tool and the /goal command", () => {
		const { pi, tools, commands } = makeFakePi();
		goal(pi);
		expect(tools.has(TOOL_NAME)).toBe(true);
		expect(commands.has("goal")).toBe(true);
	});

	test("completes the three keywords but leaves a free-form prompt alone", () => {
		const { pi, commands } = makeFakePi();
		goal(pi);
		const complete = (prefix: string): string[] =>
			(commands.get("goal").getArgumentCompletions(prefix) ?? []).map((item: { label: string }) => item.label);
		expect(complete("")).toEqual(["done", "clear", "help"]);
		expect(complete("d")).toEqual(["done"]);
		expect(complete("ship it")).toEqual([]);
	});

	test("reconstructs the goal from the branch on session start", async () => {
		const { pi, commands } = makeFakePi();
		goal(pi);
		const { ctx, notifications } = fakeCtx({
			mode: "print",
			branch: [resultEntry(active("first")), resultEntry(done("second"))],
		});

		await emit(pi, "session_start", { reason: "startup" }, ctx);
		await commands.get("goal").handler("", ctx);

		expect(notifications.at(-1)).toBe("Goal done: second");
	});

	test("reconstructs on session_tree", async () => {
		const { pi, commands } = makeFakePi();
		goal(pi);
		const { ctx, notifications } = fakeCtx({ mode: "print", branch: [resultEntry(active("branched"))] });

		await emit(pi, "session_tree", {}, ctx);
		await commands.get("goal").handler("", ctx);

		expect(notifications.at(-1)).toBe("Goal (active): branched");
	});

	test("reconstructs a goal set by the /goal command from a custom entry", async () => {
		const { pi, commands } = makeFakePi();
		goal(pi);
		const { ctx, notifications } = fakeCtx({
			mode: "print",
			branch: [{ type: "custom", customType: "goal", data: { goal: active("from command") } }],
		});

		await emit(pi, "session_start", { reason: "startup" }, ctx);
		await commands.get("goal").handler("", ctx);

		expect(notifications.at(-1)).toBe("Goal (active): from command");
	});

	test("reads a branch written by the older build", async () => {
		const { pi, commands } = makeFakePi();
		goal(pi);
		const { ctx, notifications } = fakeCtx({
			mode: "print",
			branch: [{ type: "custom", customType: "goal", data: { goal: { objective: "design it", status: "planning" } } }],
		});

		await emit(pi, "session_start", { reason: "startup" }, ctx);
		await commands.get("goal").handler("", ctx);

		expect(notifications.at(-1)).toBe("Goal (active): design it");
	});

	test("sets the widget on session start in interactive mode but not in print mode", async () => {
		const tui = makeFakePi();
		goal(tui.pi);
		const interactive = fakeCtx({ mode: "tui", branch: [resultEntry(active("one"))] });
		await emit(tui.pi, "session_start", { reason: "startup" }, interactive.ctx);
		expect(interactive.widgetCalls.at(-1)?.key).toBe(WIDGET_KEY);
		expect(lastWidget(interactive.widgetCalls)).toBeInstanceOf(Function);

		const print = makeFakePi();
		goal(print.pi);
		const headless = fakeCtx({ mode: "print", branch: [resultEntry(active("one"))] });
		await emit(print.pi, "session_start", { reason: "startup" }, headless.ctx);
		expect(headless.widgetCalls).toHaveLength(0);
	});

	test("a done goal from the branch sets no widget", async () => {
		const { pi } = makeFakePi();
		goal(pi);
		const { ctx, widgetCalls } = fakeCtx({ mode: "tui", branch: [resultEntry(done("finished it"))] });
		await emit(pi, "session_start", { reason: "startup" }, ctx);
		expect(widgetCalls.at(-1)).toEqual({ key: WIDGET_KEY, content: undefined });
	});

	test("clears the widget on shutdown", async () => {
		const { pi } = makeFakePi();
		goal(pi);
		const { ctx, widgetCalls } = fakeCtx({ mode: "tui", branch: [resultEntry(active("one"))] });
		await emit(pi, "session_start", { reason: "startup" }, ctx);
		await emit(pi, "session_shutdown", {}, ctx);
		expect(widgetCalls.at(-1)).toEqual({ key: WIDGET_KEY, content: undefined });
	});
});

describe("goal reminder", () => {
	test("injects the marker before the agent starts while active", async () => {
		const { pi } = makeFakePi();
		goal(pi);
		const { ctx } = fakeCtx({ branch: [resultEntry(active("ship it"))] });
		await emit(pi, "session_start", { reason: "startup" }, ctx);

		const [result] = await emit(pi, "before_agent_start", {}, ctx);
		expect(result.message.customType).toBe("goal-context");
		expect(result.message.content).toContain(GOAL_CONTEXT_MARKER);
		expect(result.message.content).toContain("ship it");
		expect(result.message.display).toBe(false);
	});

	test("the injection is the marker and the objective, and nothing else", async () => {
		const { pi } = makeFakePi();
		goal(pi);
		const { ctx } = fakeCtx({ branch: [resultEntry(active("ship it"))] });
		await emit(pi, "session_start", { reason: "startup" }, ctx);

		const [result] = await emit(pi, "before_agent_start", {}, ctx);
		expect(result.message.content).toBe(`${GOAL_CONTEXT_MARKER}\nship it`);
	});

	test("does not inject when the goal is absent or done", async () => {
		for (const branch of [[], [resultEntry(done("finished it"))]]) {
			const { pi } = makeFakePi();
			goal(pi);
			const { ctx } = fakeCtx({ branch });
			await emit(pi, "session_start", { reason: "startup" }, ctx);

			const [result] = await emit(pi, "before_agent_start", {}, ctx);
			expect(result).toBeUndefined();
		}
	});

	test("filters stale goal context when the goal is cleared", async () => {
		const { pi } = makeFakePi();
		goal(pi);
		const { ctx } = fakeCtx();
		await emit(pi, "session_start", { reason: "startup" }, ctx);

		const [result] = await emit(pi, "context", { messages: [goalContextMessage(), otherMessage()] }, ctx);
		expect(result.messages).toEqual([otherMessage()]);
	});

	test("filters stale goal context once the goal is done", async () => {
		const { pi } = makeFakePi();
		goal(pi);
		const { ctx } = fakeCtx({ branch: [resultEntry(done("finished it"))] });
		await emit(pi, "session_start", { reason: "startup" }, ctx);

		const [result] = await emit(pi, "context", { messages: [goalContextMessage(), otherMessage()] }, ctx);
		expect(result.messages).toEqual([otherMessage()]);
	});

	test("keeps messages while active and keeps only the newest injection", async () => {
		const { pi } = makeFakePi();
		goal(pi);
		const { ctx } = fakeCtx({ branch: [resultEntry(active("ship it"))] });
		await emit(pi, "session_start", { reason: "startup" }, ctx);

		const [only] = await emit(pi, "context", { messages: [goalContextMessage()] }, ctx);
		expect(only).toBeUndefined();

		const newest = goalContextMessage("newest");
		const [result] = await emit(pi, "context", { messages: [goalContextMessage(), otherMessage(), newest] }, ctx);
		expect(result.messages).toEqual([otherMessage(), newest]);
	});

	test("does not strip a user message that contains the marker", async () => {
		const { pi } = makeFakePi();
		goal(pi);
		const { ctx } = fakeCtx({ branch: [resultEntry(null)] });
		await emit(pi, "session_start", { reason: "startup" }, ctx);

		const user = { role: "user", content: "Why does my prompt show [SESSION GOAL] at the top?" };
		const [result] = await emit(pi, "context", { messages: [goalContextMessage(), user] }, ctx);
		expect(result.messages).toEqual([user]);
	});
});

describe("/goal command", () => {
	async function started(branch: unknown[] = [], ctxOptions = {}) {
		const fakePi = makeFakePi();
		goal(fakePi.pi);
		const fake = fakeCtx({ mode: "print", branch, ...ctxOptions });
		await emit(fakePi.pi, "session_start", { reason: "startup" }, fake.ctx);
		return {
			pi: fakePi.pi,
			command: fakePi.commands.get("goal"),
			entries: fakePi.entries,
			sentMessages: fakePi.sentMessages,
			...fake,
		};
	}

	test("shows usage when no goal is set and the goal when one is", async () => {
		const none = await started();
		await none.command.handler("", none.ctx);
		expect(none.notifications.at(-1)).toBe(GOAL_HELP);

		const some = await started([resultEntry(active("ship it"))]);
		await some.command.handler("", some.ctx);
		expect(some.notifications.at(-1)).toBe("Goal (active): ship it");
	});

	test("shows usage for /goal help with or without a goal", async () => {
		const none = await started();
		await none.command.handler("help", none.ctx);
		expect(none.notifications.at(-1)).toBe(GOAL_HELP);

		const some = await started([resultEntry(active("ship it"))]);
		await some.command.handler("help", some.ctx);
		expect(some.notifications.at(-1)).toBe(GOAL_HELP);
	});

	test("sets a goal, persists it, and starts the run", async () => {
		const { command, ctx, notifications, entries, sentMessages } = await started();
		await command.handler("  ship the parser  ", ctx);
		expect(notifications.at(-1)).toBe("Goal (active): ship the parser");
		expect(entries.at(-1)).toEqual({
			type: "custom",
			customType: "goal",
			data: { goal: { objective: "ship the parser", status: "active" } },
		});
		expect(sentMessages.at(-1)).toEqual({ content: "ship the parser", options: undefined });
	});

	test("replaces an active goal without asking", async () => {
		// The old objective is not lost: it is in the transcript, and the rail shows the new one.
		const { command, ctx, entries, sentMessages, confirms } = await started([resultEntry(active("old goal"))], {
			mode: "rpc",
			hasUI: true,
		});

		await command.handler("ship the parser", ctx);

		expect(confirms).toEqual([]);
		expect(entries.at(-1)?.data).toEqual({ goal: { objective: "ship the parser", status: "active" } });
		expect(sentMessages.at(-1)?.content).toBe("ship the parser");
	});

	test("submits the prompt as a follow-up while the agent is busy", async () => {
		const { command, ctx, sentMessages } = await started([], { isIdle: () => false });
		await command.handler("ship the parser", ctx);
		expect(sentMessages.at(-1)).toEqual({ content: "ship the parser", options: { deliverAs: "followUp" } });
	});

	test("refuses an over-long objective without recording anything", async () => {
		const { command, ctx, notifications, entries, sentMessages } = await started();
		await command.handler("x".repeat(2001), ctx);
		expect(entries).toHaveLength(0);
		expect(sentMessages).toHaveLength(0);
		expect(notifications.at(-1)).toStartWith("Goal not set:");
	});

	test("clears a goal and persists the clear", async () => {
		const { command, ctx, notifications, entries } = await started([resultEntry(active("ship it"))]);
		await command.handler("clear", ctx);
		expect(notifications.at(-1)).toBe("Goal cleared.");
		expect(entries.at(-1)?.data).toEqual({ goal: null });
	});

	test("clearing an unset goal is a no-op with a report", async () => {
		const { command, ctx, notifications, entries } = await started();
		await command.handler("clear", ctx);
		expect(notifications.at(-1)).toBe("No goal set.");
		expect(entries).toHaveLength(0);
	});

	test("marks a goal done and persists it", async () => {
		const { command, ctx, notifications, entries } = await started([resultEntry(active("ship it"))]);
		await command.handler("done", ctx);
		expect(notifications.at(-1)).toBe("Goal done: ship it");
		expect(entries.at(-1)?.data).toEqual({ goal: { objective: "ship it", status: "done" } });
	});

	test("names the todo items still open when /goal done finishes the goal", async () => {
		const { command, ctx, notifications } = await started([
			resultEntry(active("ship it")),
			todoEntry([
				{ content: "Close the docs", status: "completed" },
				{ content: "Ship the parser", status: "in_progress" },
			]),
		]);
		await command.handler("done", ctx);
		expect(notifications.at(-1)).toContain("1 todo item is still open");
	});

	test("marking a done goal done again is a no-op", async () => {
		const { command, ctx, notifications, entries } = await started([resultEntry(done("ship it"))]);
		await command.handler("done", ctx);
		expect(notifications.at(-1)).toBe("Goal already done: ship it");
		expect(entries).toHaveLength(0);
	});

	test("refuses to finish a missing goal", async () => {
		const { command, ctx, notifications, entries } = await started();
		await command.handler("done", ctx);
		expect(notifications.at(-1)).toBe("No goal set.");
		expect(entries).toHaveLength(0);
	});

	test("does not send a prompt when clearing or finishing", async () => {
		const { command, ctx, sentMessages } = await started([resultEntry(active("ship it"))]);
		await command.handler("clear", ctx);
		await command.handler("done", ctx);
		expect(sentMessages).toHaveLength(0);
	});
});
