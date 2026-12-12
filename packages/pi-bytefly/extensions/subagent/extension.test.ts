import { mkdirSync, writeFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { callTool } from "../../../../test/helpers/tools.ts";
import subagent from "./index.ts";
import { aggregateUsage, clip, clipPath, formatToolCall, formatUsageStats } from "./format.ts";
import type { RunOptions } from "./run.ts";
import { emptyUsage } from "./stream.ts";
import type { SingleResult } from "./types.ts";
import { ENV_DISABLED_EXTENSIONS } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { SUBAGENT_FINISHED_CHANNEL } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { tempDir, useEnv, withEnv } from "../../../../test/helpers/env.ts";
import { fakeTheme, emit, makeFakePi } from "../../../../test/helpers/fakes.ts";
import {
	assistantMessage,
	fakeToolCtx,
	headlessToolCtx,
	projectToolCtx,
	registerSubagentTool as register,
	waitFor,
} from "../../../../test/helpers/fixtures/subagent.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

// The effective root is read from the environment; clear a developer's
// worktree root so the fake ctx.cwd is used. The preload restores it afterwards.
beforeEach(() => {
	useEnv({ PI_WORKTREE_ROOT: undefined });
});

function success(agent: string, text: string): SingleResult {
	return { agent, task: "t", exitCode: 0, messages: [assistantMessage(text)], stderr: "", usage: emptyUsage() };
}

function failure(agent: string, message: string): SingleResult {
	return {
		agent,
		task: "t",
		exitCode: 1,
		messages: [],
		stderr: "",
		usage: emptyUsage(),
		stopReason: "error",
		errorMessage: message,
	};
}

function call(tool: unknown, params: unknown, ctx: unknown = fakeToolCtx()) {
	return callTool(tool, params, ctx);
}

describe("subagent registration", () => {
	test("registers nothing when disabled through PI_DISABLED_EXTENSIONS", async () => {
		await withEnv({ [ENV_DISABLED_EXTENSIONS]: "subagent" }, () => {
			const { pi, tools } = makeFakePi();
			subagent(pi);
			expect(tools.size).toBe(0);
		});
	});

	test("registers a direct, parallel tool with its safety annotations", () => {
		const tool = register(async (options) => success(options.agentName, "ok"));
		expect(tool).toBeDefined();
		expect([tool.exposure, tool.defaultActive]).toEqual([undefined, undefined]);
		expect(tool.executionMode).toBeUndefined();
		expect(tool.annotations).toEqual({ readOnlyHint: false, destructiveHint: true, openWorldHint: true });
	});
});

describe("subagent run settings", () => {
	test("reads the deadline from the shared config and applies it to every run", async () => {
		const repo = tempDir("subagent-repo-");
		mkdirSync(join(repo, ".pi"), { recursive: true });
		writeFileSync(join(repo, ".pi", "bytefly.json"), JSON.stringify({ subagent: { timeoutMs: 1234 } }));

		const seen: Array<number | undefined> = [];
		const tool = register(async (options) => {
			seen.push(options.timeoutMs);
			return success(options.agentName, "ok");
		});

		await call(
			tool,
			{
				steps: [
					{ id: "auth", agent: "explorer", task: "auth" },
					{ id: "billing", agent: "explorer", task: "billing" },
				],
			},
			fakeToolCtx({ cwd: repo }),
		);

		expect(seen).toEqual([1234, 1234]);
	});
});

describe("subagent mode validation", () => {
	test("rejects an empty call without running anything and lists the roster", async () => {
		const tool = register(async () => success("explorer", "ok"));
		const result = await call(tool, {});
		expect(result.content[0].text).toContain("Provide one mode: `agent`+`task`, or `steps`");
		expect(result.content[0].text).toContain("explorer");
		expect(result.details.results).toEqual([]);
	});
});

describe("subagent single mode", () => {
	test("returns the final output and dispatch defaults", async () => {
		const seen: RunOptions[] = [];
		const tool = register(async (options) => {
			seen.push(options);
			return success(options.agentName, "found it");
		});

		const result = await call(tool, { agent: "explorer", task: "find it" });
		expect(result.content[0].text).toBe("found it");
		expect(result.details.mode).toBe("single");
		expect(seen[0]).toMatchObject({
			agentName: "explorer",
			task: "find it",
			defaultCwd: "/repo",
			defaults: { model: "anthropic/claude-sonnet-4-5", thinkingLevel: "medium" },
		});
	});

	test("marks a failed run as an error", async () => {
		const tool = register(async () => failure("explorer", "no luck"));
		const result = await call(tool, { agent: "explorer", task: "find it" });
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("no luck");
	});

	test("a run's details say whether the child may write", async () => {
		// The todo nudge classifies a subagent call from this field and never from the hint, so it is a
		// contract between two extensions: a rename here would leave every writing child counting as no
		// work at all, and only this case can catch it — the nudge's own cases build their own
		// `{ readOnly }` object and would stay green while the reminder went missing.
		const tool = register(async (options) => success(options.agentName, "ok"));
		const args = { agent: "explorer", task: "audit the routes" };

		const writing = await call(tool, args);
		const reading = await call(tool, { ...args, readOnly: true });

		expect(writing.details.readOnly).toBe(false);
		expect(reading.details.readOnly).toBe(true);
	});
});

describe("subagent steps mode", () => {
	test("runs every root and summarizes the outcomes", async () => {
		const tasks: string[] = [];
		const tool = register(async (options) => {
			tasks.push(options.task);
			return success(options.agentName, `out:${options.task}`);
		});

		const result = await call(tool, {
			steps: [
				{ id: "auth", agent: "explorer", task: "auth" },
				{ id: "billing", agent: "planner", task: "billing" },
			],
		});

		expect(tasks).toEqual(["auth", "billing"]);
		expect(result.details.mode).toBe("workflow");
		expect(result.details.results).toHaveLength(2);
		expect(result.content[0].text).toContain("2/2 steps · 2 runs");
		expect(result.content[0].text).toContain("[auth] explorer · completed");
	});

	test("reports a failed step without dropping the run that succeeded", async () => {
		const tool = register(async (options) =>
			options.agentName === "planner" ? failure("planner", "boom") : success("explorer", "ok"),
		);
		const result = await call(tool, {
			steps: [
				{ id: "a", agent: "explorer", task: "a" },
				{ id: "b", agent: "planner", task: "b" },
			],
		});
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("1/2 steps");
		expect(result.content[0].text).toContain("[b] planner · failed");
		expect(result.content[0].text).toContain("[a] explorer · completed");
	});
});

describe("subagent project agents", () => {
	/** A temp repo whose `.pi/agents` holds one project agent. */
	function projectRepo(): string {
		const root = temps.track(tempDir("pi-subagent-ctx-"));
		const agentsDir = join(root, ".pi", "agents");
		mkdirSync(agentsDir, { recursive: true });
		writeFileSync(join(agentsDir, "auditor.md"), "---\nname: auditor\ndescription: Audits\n---\nYou audit.\n", "utf-8");
		return root;
	}

	test("asks before running a project agent and cancels on decline", async () => {
		const root = projectRepo();
		let confirmed = 0;
		const tool = register(async (options) => success(options.agentName, "ok"));
		const result = await call(
			tool,
			{ agent: "auditor", task: "x", agentScope: "both" },
			projectToolCtx(root, false, () => confirmed++),
		);
		expect(confirmed).toBe(1);
		expect(result.content[0].text).toContain("not approved");
	});

	test("refuses project agents without a UI for an untrusted project", async () => {
		const root = projectRepo();
		const tool = register(async (options) => success(options.agentName, "ok"));
		const headless = headlessToolCtx(root);
		const result = await call(tool, { agent: "auditor", task: "x", agentScope: "both" }, headless);
		expect(result.content[0].text).toContain("Refusing");
	});

	test("runs a project agent without prompting for a trusted project", async () => {
		const root = projectRepo();
		let confirmed = 0;
		const tool = register(async (options) => success(options.agentName, "ok"));
		const result = await call(
			tool,
			{ agent: "auditor", task: "x", agentScope: "both" },
			projectToolCtx(root, true, () => confirmed++),
		);
		expect(confirmed).toBe(0);
		expect(result.content[0].text).toBe("ok");
	});
});

describe("a step's hand-off", () => {
	test("passes each output forward via {previous}", async () => {
		const tasks: string[] = [];
		const templates: (string | undefined)[] = [];
		const tool = register(async (options) => {
			tasks.push(options.task);
			templates.push(options.taskTemplate);
			return success(options.agentName, `out-${tasks.length}`);
		});

		const result = await call(tool, {
			steps: [
				{ id: "find", agent: "explorer", task: "find" },
				{ id: "plan", agent: "planner", task: "plan using {previous}", from: ["find"] },
			],
		});

		expect(tasks).toEqual(["find", "plan using out-1"]);
		expect(templates).toEqual(["find", "plan using {previous}"]);
		expect(result.details.mode).toBe("workflow");
		expect(result.content[0].text).toContain("out-2");
	});

	test("starves the steps below a failing one and names where it stopped", async () => {
		const tool = register(async () => failure("planner", "step failed"));

		const result = await call(tool, {
			steps: [
				{ id: "one", agent: "explorer", task: "one" },
				{ id: "two", agent: "planner", task: "two", from: ["one"] },
				{ id: "three", agent: "worker", task: "three", from: ["two"] },
			],
		});

		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("2/3 steps");
		expect(result.content[0].text).toContain("not reached · waits on one");
	});
});

describe("a child in flight when the session ends", () => {
	/**
	 * A child that only ever settles by aborting, the way the real runner does: it records
	 * the signal it was handed and rejects with the run's abort when that signal fires.
	 */
	function hangingChild() {
		const signals: AbortSignal[] = [];
		const runner = (options: RunOptions) => {
			if (!options.signal) throw new Error("the call handed the run no signal");
			signals.push(options.signal);
			return new Promise<SingleResult>((_resolve, reject) => {
				options.signal?.addEventListener("abort", () => reject(new Error("Subagent was aborted")), { once: true });
			});
		};
		return { runner, signals };
	}

	test("is signalled by session_shutdown, and the call rejects as aborted", async () => {
		const { runner, signals } = hangingChild();
		const tool = register(runner);

		const call = callTool(tool, { agent: "explorer", task: "t" }, fakeToolCtx());
		await waitFor(() => signals.length === 1);
		expect(signals[0].aborted, "nothing has aborted the child yet").toBe(false);

		await emit(tool.pi, "session_shutdown", {}, fakeToolCtx());

		expect(signals[0].aborted, "shutdown must abort the child the session started").toBe(true);
		await expect(call).rejects.toThrow("Subagent was aborted");
	});

	test("mirrors the host's abort into the signal the run watches", async () => {
		const { runner, signals } = hangingChild();
		const tool = register(runner);
		const caller = new AbortController();

		const call = tool.execute("call-1", { agent: "explorer", task: "t" }, caller.signal, undefined, fakeToolCtx());
		await waitFor(() => signals.length === 1);
		expect(signals[0].aborted).toBe(false);

		caller.abort();

		expect(signals[0].aborted).toBe(true);
		await expect(call).rejects.toThrow("Subagent was aborted");
	});
});

describe("subagent accounting", () => {
	/** A run that reports one assistant turn with usage and a model. */
	function spending(agent: string, input = 1000, output = 200, cost = 0.02): SingleResult {
		return {
			agent,
			task: "t",
			exitCode: 0,
			messages: [assistantMessage("done")],
			stderr: "",
			provider: "anthropic",
			model: "opus-4.5",
			usage: { ...emptyUsage(), input, output, cacheRead: 50, cacheWrite: 0, cost, turns: 1 },
			finishedAt: 1_700_000_000_000,
		};
	}

	/** Record every event a tool emits, by wrapping its `pi.events.emit`. */
	function recordEvents(tool: { pi: ExtensionAPI }): unknown[] {
		const seen: unknown[] = [];
		tool.pi.events.on(SUBAGENT_FINISHED_CHANNEL, (event: unknown) => seen.push(event));
		return seen;
	}

	test("a single run publishes what it spent", async () => {
		const tool = register(async () => spending("explorer"));
		const events = recordEvents(tool);

		await call(tool, { agent: "explorer", task: "look" });

		expect(events).toEqual([
			{
				agent: "explorer",
				provider: "anthropic",
				model: "opus-4.5",
				input: 1000,
				output: 200,
				cacheRead: 50,
				cacheWrite: 0,
				recordedCost: 0.02,
				at: 1_700_000_000_000,
				exitCode: 0,
			},
		]);
	});

	test("a graph publishes one event per run", async () => {
		const tool = register(async (options) => spending(options.agentName));
		const events = recordEvents(tool);

		await call(tool, {
			steps: [
				{ id: "a", agent: "explorer", task: "a" },
				{ id: "b", agent: "worker", task: "b" },
			],
		});

		expect(events).toHaveLength(2);
		expect((events as Array<{ agent: string }>).map((event) => event.agent).sort()).toEqual(["explorer", "worker"]);
	});

	test("a wave below a parent publishes its own event", async () => {
		const tool = register(async (options) => spending(options.agentName));
		const events = recordEvents(tool);

		await call(tool, {
			steps: [
				{ id: "a", agent: "explorer", task: "a" },
				{ id: "b", agent: "worker", task: "b {previous}", from: ["a"] },
			],
		});

		expect(events).toHaveLength(2);
	});

	test("a run with no usage publishes nothing", async () => {
		const tool = register(async () => failure("ghost", "Unknown agent"));
		const events = recordEvents(tool);

		await call(tool, { agent: "ghost", task: "look" });

		expect(events).toEqual([]);
	});

	test("a throwing event bus does not fail the call", async () => {
		const tool = register(async () => spending("explorer"));
		tool.pi.events.on(SUBAGENT_FINISHED_CHANNEL, () => {
			throw new Error("listener exploded");
		});

		const result = await call(tool, { agent: "explorer", task: "look" });

		expect(result.isError).toBeUndefined();
		expect(result.details.results[0].exitCode).toBe(0);
	});
});

describe("formatUsageStats", () => {
	test("omits zero fields and leads with the model", () => {
		const text = formatUsageStats(
			{ turns: 2, input: 1200, output: 300, cacheRead: 800, cacheWrite: 0, cost: 0.0042, contextTokens: 2000 },
			"claude-sonnet-4-5",
		);
		expect(text).toBe("claude-sonnet-4-5 · 2 turns · in 1.2k · out 300 · cached 800 · ctx 2.0k");
	});

	test("never prints money, because the footer prices the run", () => {
		expect(formatUsageStats({ turns: 1, cost: 0.0042 })).toBe("1 turn");
		expect(formatUsageStats({ cost: 1.5 })).toBe("");
	});

	test("returns an empty string when there is nothing to show", () => {
		expect(formatUsageStats({})).toBe("");
	});

	test("singularizes one turn", () => {
		expect(formatUsageStats({ turns: 1, input: 10 })).toBe("1 turn · in 10");
	});
});

describe("aggregateUsage", () => {
	test("sums every counter", () => {
		const total = aggregateUsage([
			{ usage: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4, cost: 0.5, contextTokens: 0, turns: 1 } },
			{ usage: { input: 10, output: 20, cacheRead: 30, cacheWrite: 40, cost: 0.25, contextTokens: 0, turns: 2 } },
		]);
		expect(total).toMatchObject({ input: 11, output: 22, cacheRead: 33, cacheWrite: 44, turns: 3 });
		expect(total.cost).toBeCloseTo(0.75);
	});
});

describe("clip", () => {
	test("keeps surrogate pairs intact", () => {
		const out = clip(`${"a".repeat(59)}😀tail`, 60);
		expect(out.endsWith("…")).toBe(true);
		expect(out).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
		expect(out).not.toMatch(/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
	});

	test("accounts for wide characters by display width", () => {
		const out = clip("界".repeat(40), 20);
		expect(out.endsWith("…")).toBe(true);
		expect([...out].length).toBeLessThanOrEqual(12);
	});
});

describe("clipPath", () => {
	test("preserves the basename when eliding the middle", () => {
		const out = clipPath("/Users/gavin/Repositories/company/project/src/deeply/nested/module/file.ts", 40);
		expect(out.endsWith("file.ts")).toBe(true);
		expect(out).toContain("…");
	});

	test("returns a short path unchanged", () => {
		expect(clipPath("/tmp/a.ts", 40)).toBe("/tmp/a.ts");
	});
});

describe("formatToolCall", () => {
	const theme = fakeTheme;
	/** The columns a row of an 80-column block has, once its arrow is paid for. */
	const COLUMNS = 74;

	test("formats built-in tools", () => {
		expect(formatToolCall("bash", { command: "ls -la" }, theme, COLUMNS)).toBe("$ ls -la");
		expect(formatToolCall("read", { file_path: "/tmp/a.ts", offset: 10, limit: 5 }, theme, COLUMNS)).toContain(
			"/tmp/a.ts:10-14",
		);
		expect(formatToolCall("grep", { pattern: "foo", path: "/tmp" }, theme, COLUMNS)).toContain("/foo/");
		expect(formatToolCall("find", { pattern: "*.ts", path: "." }, theme, COLUMNS)).toContain("*.ts");
		expect(formatToolCall("write", { file_path: "/tmp/a.ts", content: "a\nb" }, theme, COLUMNS)).toContain("(2 lines)");
	});

	test("collapses newlines so a tool call stays on one preview line", () => {
		expect(formatToolCall("bash", { command: "echo a\necho b" }, theme, COLUMNS)).toBe("$ echo a echo b");
	});

	test("spends the columns it is given, and no more", () => {
		// A constant here was why a grep row stopped twenty columns short of a wide block and then
		// overflowed a narrow one: the row is fitted to the caller's budget, not to 80 columns.
		const args = { pattern: "p".repeat(60), path: `${`d`.repeat(40)}/target.ts` };
		const width = (columns: number) => visibleWidth(formatToolCall("grep", args, theme, columns));
		expect([width(40) <= 40, width(74) <= 74, width(74) > width(40), width(120) > width(74)]).toEqual([
			true,
			true,
			true,
			true,
		]);
	});

	test("gives the pattern and the path a share each, the path the larger one", () => {
		const args = { pattern: "p".repeat(60), path: `/tmp/${"d".repeat(30)}/target.ts` };
		const row = formatToolCall("grep", args, theme, 40);
		expect(visibleWidth(row)).toBeLessThanOrEqual(40);
		// The basename survives the clip, which is the point of spending the columns on the path.
		expect(row).toContain("target.ts");
	});

	test("clips an overlong path and marks the cut", () => {
		const out = formatToolCall("read", { file_path: `/tmp/${"a".repeat(200)}` }, theme, COLUMNS);
		expect(visibleWidth(out)).toBeLessThanOrEqual(COLUMNS);
		expect(out).toContain("…");
	});

	test("does not throw on malformed arguments", () => {
		for (const args of [undefined, null]) {
			for (const name of ["bash", "read", "grep", "write", "ls", "find", "edit", "custom"]) {
				expect(() => formatToolCall(name, args as never, theme, COLUMNS)).not.toThrow();
			}
		}
	});

	test("falls back to a JSON preview for unknown tools", () => {
		expect(formatToolCall("custom", { a: 1 }, theme, COLUMNS)).toContain('{"a":1}');
	});
});
