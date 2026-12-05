import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { AgentToolResult } from "@earendil-works/pi-agent-core";
import {
	Container,
	getKeybindings,
	KeybindingsManager,
	setKeybindings,
	TUI_KEYBINDINGS,
	visibleWidth,
} from "@earendil-works/pi-tui";
import { emptyUsage } from "./stream.ts";
import { renderSubagentCall, renderSubagentResult, type StreamedSubagentArgs } from "./render.ts";
import type { SubagentDetails } from "./types.ts";
import { assistantMessage, runRecord } from "../../test/helpers/fixtures/subagent.ts";
import { coloringTheme, fakeTheme } from "../../test/helpers/fakes.ts";

const theme = fakeTheme;

/** Fixed render time, so elapsed labels never depend on the wall clock. */
const NOW = 1_000_000;

const single = runRecord;

function toolResult(details: SubagentDetails, content = "fallback"): AgentToolResult<unknown> {
	return { content: [{ type: "text", text: content }], details };
}

function render(component: { render(width: number): readonly string[] }, width = 80): string {
	return component.render(width).join("\n");
}

/** What a test may vary about the rendered block. */
interface ViewOptions {
	expanded?: boolean;
	isPartial?: boolean;
	now?: number;
	theme?: Theme;
	/** The result's fallback text, when a test needs its own. */
	content?: string;
}

/** The rendered result block for one details object, collapsed unless asked. */
function view(details: SubagentDetails, options: ViewOptions = {}): readonly string[] {
	return renderSubagentResult(
		toolResult(details, options.content),
		{ expanded: options.expanded ?? false, isPartial: options.isPartial, now: options.now },
		options.theme ?? theme,
	).render(80);
}

/** The same block as one string, for the tests that match text rather than lines. */
function viewText(details: SubagentDetails, options: ViewOptions = {}): string {
	return view(details, options).join("\n");
}

describe("renderSubagentCall", () => {
	test("single mode names the agent and leaves the task to the result", () => {
		// One owner per fact: the call states the request, the result states the task and its verdict.
		// Naming the task in both is what made this block the tallest in the package.
		const text = render(renderSubagentCall({ agent: "explorer", task: "find the retry logic" }, theme));
		expect(text).toBe("subagent explorer");
	});

	test("names the agent in the label role, not the faintest", () => {
		const text = render(renderSubagentCall({ agent: "explorer", task: "find the retry logic" }, coloringTheme));
		expect(text).toContain("[text]explorer");
	});

	test("marks a read-only call", () => {
		const text = render(renderSubagentCall({ agent: "explorer", task: "find", readOnly: true }, theme));
		expect(text).toContain("read-only");
	});

	test("strips control characters from a model-supplied agent name", () => {
		const text = render(renderSubagentCall({ agent: "explorer\u001b[31m", task: "find" }, theme));
		expect(text).toContain("explorer");
		expect(text).not.toContain("\u001b");
	});

	test("parallel mode shows the count and no task list", () => {
		// A parallel run reports a placeholder for every task as soon as the tool starts, so the plan
		// is named within a frame and the call line owes only the count.
		const text = render(
			renderSubagentCall(
				{
					tasks: [
						{ agent: "explorer", task: "a" },
						{ agent: "planner", task: "b" },
					],
				},
				theme,
			),
		);
		expect(text).toBe("subagent parallel · 2 tasks");
	});

	test("the chain's shape row carries no indent of its own", () => {
		// The tool-block frame indents everything after the headline by `BODY_INDENT`.
		const lines = render(
			renderSubagentCall(
				{
					chain: [
						{ agent: "explorer", task: "a" },
						{ agent: "planner", task: "b" },
					],
				},
				theme,
			),
		).split("\n");
		expect(lines).toHaveLength(2);
		expect(lines[1]?.startsWith("explorer")).toBe(true);
		expect(lines[1]).toContain("planner");
	});

	test("keeps a chain's plan to one row and counts the agents it dropped", () => {
		// `MAX_CHAIN_STEPS` is eight: a row per step would be eight rows of the block's ten.
		const chain = Array.from({ length: 8 }, (_, index) => ({ agent: `agent${index}`, task: `task ${index}` }));
		const lines = render(renderSubagentCall({ chain }, theme)).split("\n");
		expect(lines).toHaveLength(2);
		expect(lines[0]).toContain("chain · 8 steps");
		expect(lines[1]).toContain("agent0");
		expect(lines[1]).toContain("+5");
		expect(lines[1]).not.toContain("agent7");
	});

	test("chain mode names the agents in order and no task", () => {
		const text = render(
			renderSubagentCall(
				{
					chain: [
						{ agent: "explorer", task: "find {previous}" },
						{ agent: "worker", task: "build" },
					],
				},
				theme,
			),
		);
		expect(text).toContain("chain · 2 steps");
		expect(text).toContain("explorer");
		expect(text).toContain("worker");
		expect(text).not.toContain("{previous}");
	});

	test("notes a per-task cwd that differs from the session cwd", () => {
		const text = render(
			renderSubagentCall({ agent: "explorer", task: "x", cwd: "/tmp/elsewhere" }, theme, { cwd: "/repo" }),
		);
		expect(text).toContain("in /tmp/elsewhere");
		expect(render(renderSubagentCall({ agent: "explorer", task: "x" }, theme, { cwd: "/repo" }))).not.toContain("in ");
	});

	test("a multi-line task does not reach the call line", () => {
		const text = render(renderSubagentCall({ agent: "worker", task: "First line\nSecond line" }, theme));
		expect(text).toBe("subagent worker");
	});

	test("survives a partially-streamed call", () => {
		// Pi renders every snapshot of the streaming arguments: an element can arrive
		// before its fields, and a value can still carry a type the schema rejects.
		const partials: (StreamedSubagentArgs | undefined)[] = [
			undefined,
			{},
			{ chain: [] },
			{ tasks: [] },
			{ chain: "nope" },
			{ tasks: {} },
			{ chain: [{}] },
			{ tasks: [{}] },
			{ chain: [{ agent: 1, task: null, cwd: 2 }] },
			{ tasks: [{ task: "x" }, null] },
			{ agent: 1, task: 2, readOnly: "yes" },
		];
		for (const args of partials) {
			expect(() => render(renderSubagentCall(args, theme)), JSON.stringify(args)).not.toThrow();
		}
	});

	test("reads a step whose fields have not arrived as a placeholder", () => {
		const text = render(renderSubagentCall({ chain: [{}] }, theme));
		expect(text).toContain("chain · 1 step");
		expect(text.split("\n")[1]).toBe("…");
	});

	test("reads a list that is not an array as absent", () => {
		const text = render(renderSubagentCall({ chain: "nope", agent: "explorer", task: "go" }, theme));
		expect(text).toContain("explorer");
		expect(text).not.toContain("chain ·");
	});

	test("reuses the slot Text", () => {
		const first = renderSubagentCall({ agent: "explorer", task: "a" }, theme, { lastComponent: undefined });
		const second = renderSubagentCall({ agent: "explorer", task: "b" }, theme, { lastComponent: first });
		expect(second).toBe(first);
		expect(render(first)).toContain("b");
	});
});

describe("renderSubagentResult", () => {
	test("collapsed single success shows output and usage", () => {
		const text = viewText({ mode: "single", results: [single()] });
		expect(text).toContain("✓");
		expect(text).toContain("explorer");
		expect(text).toContain("all done");
		expect(text).toContain("1 turn");
	});

	test("the collapsed footer is one faint row carrying the usage and the hint", () => {
		const long = Array.from({ length: 40 }, (_, i) => `line ${i}`).join("\n");
		const block = view({ mode: "single", results: [single({ messages: [assistantMessage(long)] })] });

		// The affordance shares the metrics row: a block does not spend a row on a key it can
		// print at the end of another, and the row above it is the body's last line, not a gap.
		expect(block.at(-1)).toContain("1 turn");
		expect(block.at(-1)).toContain("to expand");
		expect(block.at(-2)?.trim()).not.toBe("");
	});

	test("omits the metrics row when the child reported no usage", () => {
		const blank = single({ usage: emptyUsage() });
		const block = view({ mode: "single", results: [blank] });
		expect(block.at(-1)?.trim()).toBe("all done");
		expect(block.join("\n")).not.toContain("turn");
	});

	test("prints no money in either view, because the footer prices the run", () => {
		const priced = single({ usage: { ...emptyUsage(), turns: 1, cost: 1.5 } });
		for (const expanded of [false, true]) {
			expect(view({ mode: "single", results: [priced] }, { expanded }).join("\n")).not.toContain("$");
		}
	});

	test("spends no accent inside the result: the agent is body text, bold", () => {
		// `accent` is selection and focus, and the frame spends it on the block's headline. A second
		// accent in the body is a second thing claiming to be the one you are on.
		const text = viewText({ mode: "single", results: [single()] }, { theme: coloringTheme });
		expect(text).toContain("[text][bold]explorer");
		expect(text).not.toContain("[accent]");
	});

	test("names the source of a non-builtin agent", () => {
		const custom = single({ agent: "auditor", agentSource: "user" });
		const text = viewText({ mode: "single", results: [custom] });
		expect(text).toContain("auditor [user]");
	});

	test("collapsed single failure shows the error", () => {
		const failed = single({ exitCode: 1, stopReason: "error", errorMessage: "quota exceeded" });
		const text = viewText({ mode: "single", results: [failed] });
		expect(text).toContain("✗");
		expect(text).toContain("quota exceeded");
	});

	test("expanded single names the task on its row, with no section rule above the body", () => {
		const lines = view({ mode: "single", results: [single()] }, { expanded: true });
		const text = lines.join("\n");
		expect(text).toContain("find auth");
		expect([text.includes("Output"), text.includes("Task")]).toEqual([false, false]);
		expect(lines.some((line) => line.trim() === "")).toBe(false);
	});

	test("a timed-out run reports its deadline in both views", () => {
		const late = single({ exitCode: 1, timedOut: true, timeoutMs: 600_000, errorMessage: "Timed out after 10m00s" });
		const details: SubagentDetails = { mode: "single", results: [late] };
		expect(viewText(details)).toContain("Timed out after 10m00s");
		expect(viewText(details, { expanded: true })).toContain("Timed out after 10m00s");
	});

	test("collapsed parallel reports the count and a total", () => {
		const text = viewText({
			mode: "parallel",
			results: [single(), single({ agent: "planner" })],
		});
		expect(text).toContain("2/2 tasks");
		expect(text).toContain("Total:");
	});

	test("the parallel total names the model the tasks agree on", () => {
		const results = [
			single({ model: "claude-sonnet-4-5", usage: { ...emptyUsage(), turns: 1, contextTokens: 900 } }),
			single({ agent: "planner", model: "claude-sonnet-4-5" }),
		];
		const text = viewText({ mode: "parallel", results });
		expect(text).toContain("Total: 2 turns · claude-sonnet-4-5");
		// Every child has its own window, so an aggregate says nothing about context.
		expect(text).not.toContain("ctx:");
	});

	test("a mixed-model total names no model", () => {
		const results = [single({ model: "claude-sonnet-4-5" }), single({ agent: "planner", model: "gpt-5" })];
		const text = viewText({ mode: "parallel", results });
		expect(text).toContain("Total: 2 turns");
		expect(text).not.toContain("claude-sonnet-4-5");
		expect(text).not.toContain("gpt-5");
	});

	test("parallel shows a running placeholder before completion", () => {
		const running = single({ exitCode: -1, messages: [] });
		const details: SubagentDetails = { mode: "parallel", results: [running, single()] };
		const text = viewText(details);
		expect(text).toContain("running");
	});

	test("chain labels steps", () => {
		const details: SubagentDetails = {
			mode: "chain",
			results: [single({ step: 1 }), single({ step: 2, agent: "worker" })],
		};
		const text = viewText(details, { expanded: true });
		expect(text).toContain("1. explorer");
		expect(text).toContain("2. worker");
	});

	test("falls back to content when there are no results", () => {
		const text = viewText({ mode: "single", results: [] }, { content: "nothing here" });
		expect(text.trim()).toBe("nothing here");
	});

	test("multi view surfaces the failure count and error detail", () => {
		const failed = single({ agent: "worker", exitCode: 1, stopReason: "error", errorMessage: "permission denied" });
		const details: SubagentDetails = { mode: "parallel", results: [single(), failed] };
		const text = viewText(details);
		expect(text).toContain("1/2 tasks");
		expect(text).toContain("1 failed");
		expect(text).toContain("Error: permission denied");
	});

	test("multi expanded view surfaces the error too", () => {
		const failed = single({ agent: "worker", exitCode: 1, stopReason: "error", errorMessage: "boom" });
		const details: SubagentDetails = { mode: "parallel", results: [single(), failed] };
		const text = viewText(details, { expanded: true });
		expect(text).toContain("Error: boom");
	});

	test("falls back to stderr when a failure has no error message", () => {
		const failed = single({ exitCode: 1, stderr: "fatal: EACCES\n" });
		const text = viewText({ mode: "single", results: [failed] });
		expect(text).toContain("Error: fatal: EACCES");
	});

	test("expanded view keeps intermediate assistant text", () => {
		const messages = [
			{ role: "assistant", content: [{ type: "text", text: "thinking out loud" }] },
			{
				role: "assistant",
				content: [
					{ type: "text", text: "intermediate note" },
					{ type: "toolCall", name: "bash", arguments: { command: "ls" } },
				],
			},
			assistantMessage("final answer"),
		] as never;
		const result = single({ messages });
		const text = viewText({ mode: "single", results: [result] }, { expanded: true });
		expect(text).toContain("thinking out loud");
		expect(text).toContain("intermediate note");
		expect(text).toContain("final answer");
	});

	test("running results show an elapsed-time label", () => {
		const running = single({ exitCode: -1, messages: [], startedAt: NOW - 12000 });
		const text = viewText({ mode: "single", results: [running] }, { now: NOW });
		expect(text).toContain("12.0s");
	});

	test("the running glyph animates on the repaint clock", () => {
		const running = single({ exitCode: -1, messages: [], startedAt: NOW });
		const renderAt = (now: number) => viewText({ mode: "single", results: [running] }, { now });
		const frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
		const first = renderAt(NOW);
		const second = renderAt(NOW + 1000);
		expect(first).not.toContain("⏳");
		expect(frames.some((frame) => first.includes(frame))).toBe(true);
		expect(frames.some((frame) => second.includes(frame))).toBe(true);
		expect(first).not.toBe(second);
	});

	test("an in-flight streamed parallel task shows as running, not failed", () => {
		const streaming = single({ agent: "explorer", exitCode: -1, messages: [assistantMessage("working")] });
		const details: SubagentDetails = { mode: "parallel", results: [streaming, single({ agent: "planner" })] };
		const text = viewText(details, { isPartial: true });
		expect(text).toContain("1. explorer");
		expect(text).not.toContain("✗");
		expect(text).toContain("1/2 tasks · 1 running");
	});

	test("a failed result with many items still offers to expand", () => {
		const messages = Array.from({ length: 12 }, (_, i) => assistantMessage(`note ${i}`));
		const failed = single({ exitCode: 1, stopReason: "error", errorMessage: "boom", messages });
		const text = viewText({ mode: "single", results: [failed] });
		expect(text).toContain("Error: boom");
		expect(text).toContain("to expand");
	});

	test("a single-step chain is not a list: no index, and the noun carries the mode", () => {
		const details: SubagentDetails = { mode: "chain", results: [single({ step: 1 })] };
		const text = viewText(details);
		expect(text).toContain("1/1 steps");
		expect(text).toContain("explorer");
		expect(text).not.toContain("1. explorer");
	});

	test("offers to expand when a single message is line-truncated", () => {
		const long = Array.from({ length: 40 }, (_, i) => `line ${i}`).join("\n");
		const text = viewText({ mode: "single", results: [single({ messages: [assistantMessage(long)] })] });
		expect(text).toContain("to expand");
	});

	test("expanded keeps output order when the last message has no text", () => {
		const messages = [
			assistantMessage("EARLY ANSWER"),
			{ role: "assistant", content: [{ type: "toolCall", name: "bash", arguments: { command: "ls" } }] },
		] as never;
		const text = viewText({ mode: "single", results: [single({ messages })] }, { expanded: true });
		expect(text.indexOf("EARLY ANSWER")).toBeLessThan(text.indexOf("ls"));
	});

	test("clips long error detail in the collapsed view", () => {
		const stderr = Array.from({ length: 30 }, (_, i) => `stderr line ${i}`).join("\n");
		const failed = single({ exitCode: 1, stopReason: "error", stderr });
		const text = viewText({ mode: "single", results: [failed] });
		expect(text).toContain("Error: stderr line 0");
		expect(text).toContain("…");
		expect(text).not.toContain("stderr line 29");
	});

	test("a stopped chain counts the requested steps", () => {
		const failed = single({ agent: "planner", exitCode: 1, stopReason: "error", errorMessage: "boom", step: 1 });
		const details: SubagentDetails = { mode: "chain", results: [failed], total: 3 };
		const text = viewText(details);
		expect(text).toContain("0/3 steps");
		expect(text).toContain("1 failed, stopped at step 1");
	});

	test("collapsed parallel labels each task by index and task text", () => {
		const details: SubagentDetails = {
			mode: "parallel",
			results: [single({ agent: "explorer", task: "map auth" }), single({ agent: "explorer", task: "map billing" })],
		};
		const text = viewText(details);
		expect(text).toContain("1. explorer");
		expect(text).toContain("map auth");
		expect(text).toContain("2. explorer");
		expect(text).toContain("map billing");
	});

	test("a running header still reports an already-failed task", () => {
		const details: SubagentDetails = {
			mode: "parallel",
			results: [
				single({ agent: "planner", exitCode: 1, stopReason: "error", errorMessage: "boom" }),
				single({ agent: "worker", exitCode: -1 }),
			],
		};
		const text = viewText(details, { isPartial: true });
		expect(text).toContain("1 running");
		expect(text).toContain("1 failed");
	});

	test("offers to expand when a single error is truncated", () => {
		const failed = single({ exitCode: 1, stopReason: "error", errorMessage: "x".repeat(1000) });
		const text = viewText({ mode: "single", results: [failed] });
		expect(text).toContain("to expand");
	});

	test("offers to expand when a multi error is truncated", () => {
		const failed = single({ agent: "planner", exitCode: 1, stopReason: "error", stderr: "e".repeat(1000) });
		const details: SubagentDetails = { mode: "parallel", results: [failed, single({ agent: "worker" })] };
		const text = viewText(details);
		expect(text).toContain("to expand");
	});

	test("expanded blank output falls back to (no output)", () => {
		const blank = single({
			messages: [{ role: "assistant", content: [{ type: "text", text: "   " }] }] as never,
		});
		const text = viewText({ mode: "single", results: [blank] }, { expanded: true });
		expect(text).toContain("(no output)");
	});

	test("surfaces a tool-error count in the usage line", () => {
		expect(viewText({ mode: "single", results: [single({ toolErrors: 2 })] })).toContain("2 tool errors");
		expect(viewText({ mode: "single", results: [single({ toolErrors: 1 })] })).toContain("1 tool error");
	});

	test("multi Total sums tool errors across results", () => {
		const text = viewText({
			mode: "parallel",
			results: [single({ toolErrors: 1 }), single({ toolErrors: 2 })],
		});
		expect(text).toContain("Total:");
		expect(text).toContain("3 tool errors");
	});

	test("strips terminal control characters from collapsed and expanded text", () => {
		const messages = [assistantMessage("early \u001b[1mBOLD"), assistantMessage("Result: \u001b[31mRED")];
		const result = single({ messages });
		const collapsed = viewText({ mode: "single", results: [result] });
		expect(collapsed).not.toContain("\u001b");
		const expanded = viewText({ mode: "single", results: [result] }, { expanded: true });
		expect(expanded).not.toContain("\u001b");
		expect(expanded).toContain("early");
	});

	test("expanded chain shows the original task template, not the substituted output", () => {
		const step = single({
			agent: "planner",
			step: 2,
			task: "plan using PRIOR-OUTPUT",
			taskTemplate: "plan using {previous}",
		});
		const text = viewText({ mode: "chain", results: [step] }, { expanded: true });
		expect(text).toContain("plan using {previous}");
		expect(text).not.toContain("PRIOR-OUTPUT");
	});

	test("collapsed chain row shows the original task template", () => {
		const first = single({ agent: "explorer", step: 1, task: "find" });
		const second = single({
			agent: "planner",
			step: 2,
			task: "plan using PRIOR-OUTPUT",
			taskTemplate: "plan using {previous}",
		});
		const details: SubagentDetails = { mode: "chain", results: [first, second] };
		const text = viewText(details);
		expect(text).toContain("plan using {previous}");
		expect(text).not.toContain("PRIOR-OUTPUT");
	});

	test("a message-less failure names its exit code in the error line", () => {
		const failed = single({ exitCode: 1, messages: [], stderr: "" });
		const text = viewText({ mode: "single", results: [failed] });
		expect(text).toContain("code 1");
		expect(text).toContain("Subprocess exited with code 1");
	});

	test("a quiet success draws no body row", () => {
		// `(no output)` is the expanded view's word: collapsed, the row already carries the state,
		// and a success that adds no fact draws nothing beneath it.
		const block = view({ mode: "single", results: [single({ messages: [] })] });
		expect(block.join("\n")).not.toContain("(no output)");
		expect(block).toHaveLength(2);
	});

	test("the collapsed multi keeps the last four tasks and counts the rest", () => {
		const results = Array.from({ length: 8 }, (_, index) =>
			single({ agent: "explorer", task: `task ${index}`, messages: [] }),
		);
		const text = viewText({ mode: "parallel", results });
		expect(text).toContain("… 4 earlier tasks");
		expect(text).toContain("task 7");
		expect(text).not.toContain("task 2");
	});

	test("a failure behind the cap is named in the cap row", () => {
		const results = [
			single({ agent: "worker", exitCode: 1, stopReason: "error", errorMessage: "boom" }),
			...Array.from({ length: 4 }, () => single({ messages: [] })),
		];
		const text = viewText({ mode: "parallel", results });
		expect(text).toContain("1 earlier task (1 failed)");
	});

	test("a task row fits the block's width, so the verdict never wraps off it", () => {
		// The note is the only cell without a bound of its own: it takes what the row has left.
		// Pi's `Text` pads what it draws, so the row is measured with its padding off.
		const long = "x".repeat(400);
		const block = view({ mode: "single", results: [single({ agent: "explorer", task: long })] });
		const row = (block.find((line) => line.includes("explorer")) ?? "").trimEnd();
		expect(visibleWidth(row)).toBeLessThanOrEqual(78);
		expect(row.startsWith("✓")).toBe(true);
	});
});

describe("keybinding and reuse", () => {
	const ctx = () => ({ state: {}, invalidate: () => {}, lastComponent: undefined });

	test("the expand hint follows the bound app.tools.expand key", () => {
		const previous = getKeybindings();
		setKeybindings(
			new KeybindingsManager({
				...TUI_KEYBINDINGS,
				"app.tools.expand": { defaultKeys: "ctrl+o", description: "Toggle tool output" },
			}),
		);
		try {
			const long = Array.from({ length: 40 }, (_, i) => `line ${i}`).join("\n");
			const text = viewText({ mode: "single", results: [single({ messages: [assistantMessage(long)] })] });
			expect(text).toContain("ctrl+o to expand");
		} finally {
			setKeybindings(previous);
		}
	});

	test("collapsed result reuses the slot Text", () => {
		const first = renderSubagentResult(
			toolResult({ mode: "single", results: [single()] }),
			{ expanded: false },
			theme,
			ctx(),
		);
		const second = renderSubagentResult(
			toolResult({ mode: "single", results: [single({ agent: "planner" })] }),
			{ expanded: false },
			theme,
			{ ...ctx(), lastComponent: first },
		);
		expect(second).toBe(first);
		expect(render(first)).toContain("planner");
	});

	test("expanded result reuses the slot Container", () => {
		const first = renderSubagentResult(
			toolResult({ mode: "single", results: [single()] }),
			{ expanded: true },
			theme,
			ctx(),
		);
		expect(first).toBeInstanceOf(Container);
		const second = renderSubagentResult(
			toolResult({ mode: "single", results: [single({ agent: "planner" })] }),
			{ expanded: true },
			theme,
			{ ...ctx(), lastComponent: first },
		);
		expect(second).toBe(first);
		expect(render(first)).toContain("planner");
	});
});
