import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import { runSingleAgent, type RunOptions } from "./run.ts";
import {
	applyEvent,
	createResult,
	emptyUsage,
	getFinalOutput,
	getResultOutput,
	isFailedResult,
	mapWithConcurrencyLimit,
	parseJsonLine,
	toRecord,
	truncateOutput,
} from "./stream.ts";
import type { RunRecord, SingleResult, SubagentDetails } from "./types.ts";
import { assistantMessage, detailsOf, makeFakeSpawn } from "../../test/helpers/fixtures/subagent.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import { settle, waitFor } from "../../test/helpers/process.ts";

/** A delay inside the probe's own work: the concurrency limit is the subject, not a write. */
const WORK_DELAY_MS = 1;

/** The window a cleared deadline is given to show it cannot fire. */
const DEADLINE_QUIET_MS = 20;

const temps = makeTempTracker();
afterAll(() => temps.flush());

const makeDetails = (results: SingleResult[]): SubagentDetails => detailsOf("single", results);

/** A zeroed result for the pure stream helpers. */
function emptyResult(): SingleResult {
	return { agent: "explorer", task: "t", exitCode: 0, messages: [], stderr: "", usage: emptyUsage() };
}

/**
 * An agent with no system prompt, so a run needs no temp prompt file.
 *
 * The deadline tests only care about kill semantics, and writing the prompt goes
 * through the host's process-wide file queue, which a loaded machine can stall
 * past a short timeout. Removing that dependency keeps them about one thing.
 */
const MUTE_AGENT = { name: "mute", description: "No prompt", systemPrompt: "", source: "user" as const };

function options(overrides: Partial<RunOptions>): RunOptions {
	return {
		defaultCwd: "/repo",
		defaults: {},
		agentName: "explorer",
		task: "inspect the code",
		makeDetails,
		...overrides,
	};
}

function promptPath(args: string[]): string | undefined {
	const index = args.indexOf("--append-system-prompt");
	return index === -1 ? undefined : args[index + 1];
}

describe("stream helpers", () => {
	test("createResult starts in the running-sentinel state", () => {
		const result = createResult("explorer", "t", { step: 2 });
		expect(result.exitCode).toBe(-1);
		expect(result.messages).toEqual([]);
		expect(result.stderr).toBe("");
		expect(result.usage.turns).toBe(0);
		expect(result.step).toBe(2);
	});

	test("a task's own directory reaches the record", () => {
		const record: RunRecord = toRecord(createResult("explorer", "t", { cwd: "/elsewhere" }));
		expect(record.cwd).toBe("/elsewhere");
		expect(toRecord(createResult("explorer", "t")).cwd).toBeUndefined();
	});

	test("parseJsonLine parses objects and ignores blanks and garbage", () => {
		expect(parseJsonLine('{"type":"message_end"}')).toEqual({ type: "message_end" });
		expect(parseJsonLine("")).toBeUndefined();
		expect(parseJsonLine("   ")).toBeUndefined();
		expect(parseJsonLine("not json")).toBeUndefined();
		expect(parseJsonLine("42")).toBeUndefined();
	});

	test("applyEvent records assistant messages and sums usage across turns", () => {
		const target = emptyResult();
		applyEvent(target, {
			type: "message_end",
			message: assistantMessage("one", { input: 10, output: 2, totalTokens: 12, cost: 0.1 }),
		});
		applyEvent(target, {
			type: "message_end",
			message: assistantMessage("two", {
				input: 5,
				output: 3,
				cacheRead: 4,
				cacheWrite: 1,
				totalTokens: 20,
				cost: 0.2,
			}),
		});

		expect(target.messages).toHaveLength(2);
		expect(target.usage).toMatchObject({
			turns: 2,
			input: 15,
			output: 5,
			cacheRead: 4,
			cacheWrite: 1,
			contextTokens: 20,
		});
		expect(target.usage.cost).toBeCloseTo(0.3);
		expect(target.model).toBe("claude-sonnet-4-5");
	});

	test("applyEvent ignores a usage payload that is not a set of numbers", () => {
		const target = emptyResult();
		applyEvent(target, {
			type: "message_end",
			message: {
				role: "assistant",
				content: [{ type: "text", text: "x" }],
				usage: { input: "12", output: Number.NaN, cacheRead: null, totalTokens: "20", cost: { total: "0.5" } },
			},
		});

		// The turn is still counted, so "turns but no tokens" stays visible.
		expect(target.usage.turns).toBe(1);
		expect(target.usage).toMatchObject({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 });
		expect(target.usage.contextTokens).toBe(0);
	});

	test("applyEvent keeps the last reported context size", () => {
		const target = emptyResult();
		applyEvent(target, { type: "message_end", message: assistantMessage("one", { totalTokens: 12, cost: 0.1 }) });
		// A later message that reports no window occupancy must not erase it.
		applyEvent(target, {
			type: "message_end",
			message: { role: "assistant", content: [{ type: "text", text: "two" }], usage: { cost: { total: 0.2 } } },
		});

		expect(target.usage.cost).toBeCloseTo(0.3);
		expect(target.usage.contextTokens).toBe(12);
	});

	test("applyEvent keeps the first model and the latest stop reason", () => {
		const target = emptyResult();
		applyEvent(target, {
			type: "message_end",
			message: assistantMessage("x", { model: "first", stopReason: "error", errorMessage: "boom" }),
		});
		applyEvent(target, { type: "message_end", message: assistantMessage("y", { model: "second" }) });
		expect(target.model).toBe("first");
		expect(target.stopReason).toBe("stop");
		expect(target.errorMessage).toBe("boom");
	});

	test("applyEvent records non-assistant messages without touching usage", () => {
		const target = emptyResult();
		applyEvent(target, { type: "message_end", message: { role: "user", content: "hi" } });
		expect(target.messages).toHaveLength(1);
		expect(target.usage.turns).toBe(0);
	});

	test("applyEvent counts tool execution errors but does not fail the run", () => {
		const target = emptyResult();
		expect(applyEvent(target, { type: "tool_execution_end", isError: true })).toBe(true);
		expect(applyEvent(target, { type: "tool_execution_end", isError: false })).toBe(false);
		expect(target.toolErrors).toBe(1);
		expect(isFailedResult(target)).toBe(false);
	});

	test("applyEvent ignores unrelated events", () => {
		expect(applyEvent(emptyResult(), { type: "tool_execution_start" })).toBe(false);
		expect(applyEvent(emptyResult(), null)).toBe(false);
	});

	test("getFinalOutput returns the last assistant text", () => {
		const target = emptyResult();
		target.messages.push(assistantMessage("first"), assistantMessage("last"));
		expect(getFinalOutput(target.messages)).toBe("last");
		expect(getFinalOutput([])).toBe("");
	});

	test("isFailedResult covers exit code and stop reasons", () => {
		expect(isFailedResult(emptyResult())).toBe(false);
		expect(isFailedResult({ ...emptyResult(), exitCode: 1 })).toBe(true);
		expect(isFailedResult({ ...emptyResult(), stopReason: "error" })).toBe(true);
		expect(isFailedResult({ ...emptyResult(), stopReason: "aborted" })).toBe(true);
	});

	test("getResultOutput prefers error detail over output", () => {
		const target = emptyResult();
		target.messages.push(assistantMessage("partial"));
		target.stopReason = "error";
		target.errorMessage = "model exploded";
		expect(getResultOutput(target)).toBe("model exploded");
		target.errorMessage = undefined;
		target.stderr = "stderr text";
		expect(getResultOutput(target)).toBe("stderr text");
		target.stderr = "";
		expect(getResultOutput(target)).toBe("partial");
		expect(getResultOutput(emptyResult())).toBe("(no output)");
	});

	test("truncateOutput leaves short output unchanged", () => {
		expect(truncateOutput("hello", 100)).toBe("hello");
	});

	test("truncateOutput caps UTF-8 bytes and reports what was omitted", () => {
		const text = "é".repeat(100); // 200 bytes
		const truncated = truncateOutput(text, 50);
		expect(Buffer.byteLength(truncated, "utf8")).toBeGreaterThan(50);
		expect(truncated).toContain("Output truncated");
		expect(truncated.startsWith("é".repeat(25))).toBe(true);
	});
});

describe("mapWithConcurrencyLimit", () => {
	test("preserves input order", async () => {
		const output = await mapWithConcurrencyLimit([1, 2, 3, 4, 5], 2, async (value) => {
			await settle((6 - value) * 2);
			return value * 10;
		});
		expect(output).toEqual([10, 20, 30, 40, 50]);
	});

	test("never exceeds the concurrency limit", async () => {
		let active = 0;
		let peak = 0;
		await mapWithConcurrencyLimit([1, 2, 3, 4, 5, 6], 2, async () => {
			active++;
			peak = Math.max(peak, active);
			await settle(WORK_DELAY_MS);
			active--;
		});
		expect(peak).toBeLessThanOrEqual(2);
	});

	test("returns an empty array for no items", async () => {
		expect(await mapWithConcurrencyLimit([], 4, async () => 1)).toEqual([]);
	});
});

describe("runSingleAgent", () => {
	test("captures output, stderr, and usage from a successful run", async () => {
		const { spawn } = makeFakeSpawn((child) => {
			child.line({
				type: "message_end",
				message: assistantMessage("all done", { input: 7, output: 3, totalTokens: 10, cost: 0.02 }),
			});
			child.emitStderr("a warning");
			child.close(0);
		});

		const result = await runSingleAgent(options({ spawn }));
		expect(result.exitCode).toBe(0);
		expect(getFinalOutput(result.messages)).toBe("all done");
		expect(result.stderr).toBe("a warning");
		expect(result.usage).toMatchObject({ turns: 1, input: 7, output: 3, contextTokens: 10 });
		expect(result.usage.cost).toBeCloseTo(0.02);
		expect(result.model).toBe("claude-sonnet-4-5");
		expect(isFailedResult(result)).toBe(false);
	});

	test("marks the result as running while the process is in flight", async () => {
		const seen: (RunRecord | undefined)[] = [];
		const { spawn, children } = makeFakeSpawn((child) => {
			child.line({ type: "message_end", message: assistantMessage("working") });
		});

		const promise = runSingleAgent(
			options({
				spawn,
				onUpdate: (partial) => seen.push(partial.details?.results[0]),
			}),
		);
		await waitFor(() => seen.length > 0);
		expect(seen[0]?.exitCode).toBe(-1);

		children[0].close(0);
		await promise;
	});

	test("parses a final line that has no trailing newline", async () => {
		const { spawn } = makeFakeSpawn((child) => {
			child.write(JSON.stringify({ type: "message_end", message: assistantMessage("tail") }));
			child.close(0);
		});
		const result = await runSingleAgent(options({ spawn }));
		expect(getFinalOutput(result.messages)).toBe("tail");
	});

	test("reports a non-zero exit as failure", async () => {
		const { spawn } = makeFakeSpawn((child) => child.close(1));
		const result = await runSingleAgent(options({ spawn }));
		expect(result.exitCode).toBe(1);
		expect(isFailedResult(result)).toBe(true);
	});

	test("reports a signal-terminated child as a failure", async () => {
		const { spawn } = makeFakeSpawn((child) => child.close(null, "SIGKILL"));
		const result = await runSingleAgent(options({ spawn }));
		expect(result.exitCode).toBe(1);
		expect(isFailedResult(result)).toBe(true);
		expect(getResultOutput(result)).toContain("SIGKILL");
	});

	test("reports a spawn error as a failed run", async () => {
		const { spawn } = makeFakeSpawn((child) => child.fail(new Error("spawn failed")));
		const result = await runSingleAgent(options({ spawn }));
		expect(result.exitCode).toBe(1);
		expect(result.stderr).toContain("spawn failed");
		expect(isFailedResult(result)).toBe(true);
	});

	test("resolves a supplied cwd against the default root", async () => {
		const { spawn, children } = makeFakeSpawn((child) => child.close(0));
		const home = await runSingleAgent(options({ spawn, defaultCwd: "/repo" }));
		const relative = await runSingleAgent(options({ spawn, defaultCwd: "/repo", cwd: "sub" }));
		expect(children[1].options?.cwd).toBe(resolve("/repo", "sub"));
		const absolute = await runSingleAgent(options({ spawn, defaultCwd: "/repo", cwd: "/elsewhere" }));
		expect(children[2].options?.cwd).toBe(resolve("/elsewhere"));

		// The record carries the directory only when the task named one: the block prints it beside
		// the task, and a run at the session's own root names nothing the block's default does not.
		expect([home.cwd, relative.cwd, absolute.cwd]).toEqual([undefined, resolve("/repo", "sub"), resolve("/elsewhere")]);
	});

	test("propagates a model error and its message", async () => {
		const { spawn } = makeFakeSpawn((child) => {
			child.line({
				type: "message_end",
				message: assistantMessage("", { stopReason: "error", errorMessage: "quota exceeded" }),
			});
			child.close(0);
		});
		const result = await runSingleAgent(options({ spawn }));
		expect(isFailedResult(result)).toBe(true);
		expect(getResultOutput(result)).toBe("quota exceeded");
	});

	test("rejects an unknown agent without spawning", async () => {
		const { spawn, children } = makeFakeSpawn();
		const result = await runSingleAgent(options({ agentName: "ghost", spawn }));
		expect(children).toHaveLength(0);
		expect(result.exitCode).toBe(1);
		expect(result.agentSource).toBe("unknown");
		expect(result.stderr).toContain("Available agents");
		expect(result.stderr).toContain("explorer");
	});

	test("resolves an agent from the supplied pool and records its source", async () => {
		let seenPrompt = "";
		const { spawn } = makeFakeSpawn((child) => {
			seenPrompt = readFileSync(promptPath(child.args)!, "utf-8");
			child.line({ type: "message_end", message: assistantMessage("done") });
			child.close(0);
		});
		const custom = { name: "auditor", description: "Audits", systemPrompt: "You audit.", source: "user" as const };

		const result = await runSingleAgent(options({ agentName: "auditor", agents: [custom], spawn }));
		expect(result.exitCode).toBe(0);
		expect(result.agentSource).toBe("user");
		expect(seenPrompt).toContain("You audit.");
	});

	test("readOnly restricts the child tools and notes the constraint", async () => {
		let seenPrompt = "";
		let seenArgs: string[] = [];
		const { spawn } = makeFakeSpawn((child) => {
			seenArgs = child.args;
			seenPrompt = readFileSync(promptPath(child.args)!, "utf-8");
			child.close(0);
		});

		await runSingleAgent(options({ agentName: "worker", readOnly: true, spawn }));

		const toolsIndex = seenArgs.indexOf("--tools");
		expect(seenArgs[toolsIndex + 1]).toBe("read,grep,find,ls,read_doc");
		expect(seenPrompt).toContain("Read-only mode");
	});

	test("aborts the child and throws", async () => {
		const controller = new AbortController();
		const { spawn, children } = makeFakeSpawn(() => {
			/* hold the process open until the test closes it */
		});

		const promise = runSingleAgent(options({ signal: controller.signal, spawn }));
		await waitFor(() => children.length === 1);
		controller.abort();
		children[0].close(0);

		await expect(promise).rejects.toThrow("aborted");
		expect(children[0].killSignals).toContain("SIGTERM");
	});

	test("returns an aborted result when the caller asks for one", async () => {
		const controller = new AbortController();
		const { spawn, children } = makeFakeSpawn(() => {
			/* hold the process open until the test closes it */
		});

		const promise = runSingleAgent(options({ signal: controller.signal, abortAsResult: true, spawn }));
		await waitFor(() => children.length === 1);
		controller.abort();
		children[0].close(0);

		const result = await promise;
		expect(result.stopReason).toBe("aborted");
		expect(result.errorMessage).toBe("Aborted");
		expect(result.exitCode).toBe(1);
	});

	test("fails a run that outlives its deadline without aborting the call", async () => {
		const { spawn, children } = makeFakeSpawn(() => {
			/* hold the child open until the deadline kills it */
		});

		const promise = runSingleAgent(options({ spawn, timeoutMs: 5, agentName: "mute", agents: [MUTE_AGENT] }));
		await waitFor(() => children.length === 1 && children[0].killSignals.length > 0);
		children[0].close(null, "SIGTERM");

		const result = await promise;
		expect(result.timedOut).toBe(true);
		expect(result.timeoutMs).toBe(5);
		expect(result.exitCode).toBe(1);
		expect(isFailedResult(result)).toBe(true);
		expect(getResultOutput(result)).toContain("Timed out after 5ms");
	});

	test("clears the deadline once the child exits first", async () => {
		const { spawn, children } = makeFakeSpawn((child) => child.close(0));

		const result = await runSingleAgent(options({ spawn, timeoutMs: 5 }));
		expect(result.timedOut).toBeUndefined();
		await settle(DEADLINE_QUIET_MS);
		expect(children[0].killSignals).toEqual([]);
	});

	test("a zero deadline disables the limit", async () => {
		const { spawn, children } = makeFakeSpawn(() => {
			/* hold the child open past any plausible limit */
		});

		const promise = runSingleAgent(options({ spawn, timeoutMs: 0, agentName: "mute", agents: [MUTE_AGENT] }));
		await waitFor(() => children.length === 1);
		await settle(DEADLINE_QUIET_MS);
		expect(children[0].killSignals).toEqual([]);

		children[0].close(0);
		await promise;
	});

	test("removes the temporary system-prompt file", async () => {
		let seenPath: string | undefined;
		const { spawn } = makeFakeSpawn((child) => {
			seenPath = promptPath(child.args);
			expect(seenPath && existsSync(seenPath)).toBe(true);
			child.close(0);
		});

		await runSingleAgent(options({ spawn }));
		expect(seenPath).toBeTruthy();
		expect(existsSync(seenPath!)).toBe(false);
	});
});
