/**
 * Running one subagent subprocess, driven through the injected spawn and kill seams.
 *
 * Every case hands the runner a scripted child and a temp agent directory, so no test launches
 * `pi`, writes outside its own temp directory, or waits on a real timer.
 */

import type { ChildProcess, SpawnOptions } from "node:child_process";
import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, jest, test } from "bun:test";
import { ENV_GIT_READ_ONLY } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import type { AgentConfig } from "./agents.ts";
import { CHILD_ENV, CHILD_REFUSAL, runSingleAgent, type RunOptions } from "./run.ts";
import { getFinalOutput, toRecord } from "./stream.ts";
import type { SingleResult } from "./types.ts";

interface FakeChild extends EventEmitter {
	stdout: EventEmitter;
	stderr: EventEmitter;
	pid?: number;
}

interface SpawnCall {
	command: string;
	args: string[];
	options: SpawnOptions;
	child: FakeChild;
}

function fakeChild(pid?: number): FakeChild {
	const child = new EventEmitter() as FakeChild;
	child.stdout = new EventEmitter();
	child.stderr = new EventEmitter();
	if (pid !== undefined) child.pid = pid;
	return child;
}

function spawner(child: FakeChild, calls: SpawnCall[], onSpawn?: (call: SpawnCall) => void) {
	return (command: string, args: string[], options: SpawnOptions): ChildProcess => {
		const call: SpawnCall = { command, args, options, child };
		calls.push(call);
		onSpawn?.(call);
		return child as unknown as ChildProcess;
	};
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

/** Set env vars for one case and restore them, including deleting any that were unset. */
async function withEnv<T>(vars: Record<string, string | undefined>, run: () => Promise<T>): Promise<T> {
	const saved = new Map<string, string | undefined>();
	for (const [key, value] of Object.entries(vars)) {
		saved.set(key, process.env[key]);
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
	try {
		return await run();
	} finally {
		for (const [key, value] of saved) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
	}
}

/** One temp agent dir per case, with the env pointed at it and the delegation marker cleared. */
async function withAgentDir(run: (dir: string) => Promise<void>): Promise<void> {
	const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "pi-subagent-agent-"));
	try {
		await withEnv({ PI_CODING_AGENT_DIR: dir, [CHILD_ENV]: undefined, [ENV_GIT_READ_ONLY]: undefined }, () => run(dir));
	} finally {
		await fs.promises.rm(dir, { recursive: true, force: true });
	}
}

function baseOptions(overrides: Partial<RunOptions> = {}): RunOptions {
	return {
		defaultCwd: "/tmp/project",
		defaults: {},
		agentName: "worker",
		task: "do the thing",
		makeDetails: (results) => ({ mode: "single", results: results.map(toRecord) }),
		...overrides,
	};
}

const assistantEvent = (patch: Record<string, unknown> = {}): string =>
	JSON.stringify({
		type: "message_end",
		message: {
			role: "assistant",
			content: [{ type: "text", text: "final words" }],
			provider: "deepseek",
			model: "deepseek-flash",
			stopReason: "end",
			usage: {
				input: 10,
				output: 5,
				cacheRead: 2,
				cacheWrite: 1,
				cost: { total: 0.25 },
				totalTokens: 42,
			},
			...patch,
		},
	});

describe("agent resolution and the child refusal", () => {
	test("an unknown agent fails before any child is spawned", async () => {
		await withAgentDir(async () => {
			const calls: SpawnCall[] = [];
			const result = await runSingleAgent(baseOptions({ agentName: "ghost", spawn: spawner(fakeChild(), calls) }));
			expect(result.exitCode).toBe(1);
			expect(result.finishedAt).toBeDefined();
			expect(result.stderr).toContain('Unknown agent: "ghost"');
			expect(result.stderr).toContain("Available agents:");
			expect(calls).toHaveLength(0);
		});
	});

	test("a delegated child is refused before an unknown agent is reported", async () => {
		await withAgentDir(async () => {
			const calls: SpawnCall[] = [];
			const result = await withEnv({ [CHILD_ENV]: "1" }, () =>
				runSingleAgent(baseOptions({ agentName: "ghost", spawn: spawner(fakeChild(), calls) })),
			);
			expect(result.exitCode).toBe(1);
			expect(result.errorMessage).toBe(CHILD_REFUSAL);
			expect(result.stderr).toBe(CHILD_REFUSAL);
			expect(result.exitCode).toBe(1);
			expect(calls).toHaveLength(0);
		});
	});

	test("a delegation marker is set on every child, git only reads when forced, and env merges", async () => {
		await withAgentDir(async () => {
			await withEnv({ KEEP_ME: "kept", [ENV_GIT_READ_ONLY]: undefined }, async () => {
				const child = fakeChild();
				const calls: SpawnCall[] = [];
				const spawned = deferred<SpawnCall>();
				const pending = runSingleAgent(
					baseOptions({ readOnly: true, spawn: spawner(child, calls, (c) => spawned.resolve(c)), killTree: () => {} }),
				);
				const call = await spawned.promise;
				expect(call.options.env?.[CHILD_ENV]).toBe("1");
				expect(call.options.env?.[ENV_GIT_READ_ONLY]).toBe("1");
				expect(call.options.env?.KEEP_ME).toBe("kept");
				expect(call.options.shell).toBe(false);
				expect(call.args).toContain("--mode");
				expect(call.args).toContain("json");
				expect(call.args).toContain("--no-session");
				const promptAt = call.args.indexOf("--append-system-prompt");
				const promptPath = call.args[promptAt + 1] ?? "";
				expect(promptPath).toContain("pi-subagent-");
				expect(fs.existsSync(promptPath)).toBe(true);
				child.emit("close", 0, null);
				const result = await pending;
				expect(result.exitCode).toBe(0);
				expect(fs.existsSync(promptPath)).toBe(false);
			});
		});
	});

	test("inherits model and thinking, drops subagent from tools, and omits the git marker", async () => {
		await withAgentDir(async () => {
			const agent: AgentConfig = {
				name: "worker",
				description: "test worker",
				tools: ["read", "subagent"],
				systemPrompt: "You are a worker.",
				source: "builtin",
			};
			const child = fakeChild();
			const calls: SpawnCall[] = [];
			const spawned = deferred<SpawnCall>();
			const pending = runSingleAgent(
				baseOptions({
					agents: [agent],
					defaults: { model: "deepseek/deepseek-flash", thinkingLevel: "high" },
					spawn: spawner(child, calls, (c) => spawned.resolve(c)),
					killTree: () => {},
				}),
			);
			const call = await spawned.promise;
			expect(call.args).toContain("--model");
			expect(call.args[call.args.indexOf("--model") + 1]).toBe("deepseek/deepseek-flash");
			expect(call.args).toContain("--thinking");
			expect(call.args[call.args.indexOf("--thinking") + 1]).toBe("high");
			expect(call.args[call.args.indexOf("--tools") + 1]).toBe("read");
			expect(call.options.env?.[CHILD_ENV]).toBe("1");
			expect(call.options.env?.[ENV_GIT_READ_ONLY]).toBeUndefined();
			child.emit("close", 0, null);
			await pending;
		});
	});
});

describe("streaming and exit handling", () => {
	test("folds lines across chunks, flushes the tail, logs both streams, and counts tool errors", async () => {
		await withAgentDir(async (dir) => {
			const child = fakeChild();
			const spawned = deferred<SpawnCall>();
			const updates: SingleResult[] = [];
			const pending = runSingleAgent(
				baseOptions({
					spawn: spawner(child, [], (c) => spawned.resolve(c)),
					killTree: () => {},
					onUpdate: (_partial, current) => updates.push(current),
				}),
			);
			await spawned.promise;
			const assistant = assistantEvent();
			const toolError = JSON.stringify({ type: "tool_execution_end", isError: true });
			child.stdout.emit("data", Buffer.from(assistant.slice(0, 25)));
			child.stdout.emit("data", Buffer.from(`${assistant.slice(25)}\n${toolError}\nnot-json-tail`));
			child.stderr.emit("data", Buffer.from("warned"));
			expect(updates.length).toBeGreaterThan(0);
			child.emit("close", 0, null);
			const result = await pending;
			expect(result.exitCode).toBe(0);
			expect(getFinalOutput(result.messages)).toBe("final words");
			expect(result.usage).toEqual({
				input: 10,
				output: 5,
				cacheRead: 2,
				cacheWrite: 1,
				cost: 0.25,
				contextTokens: 42,
				turns: 1,
			});
			expect(result.toolErrors).toBe(1);
			expect(result.stopReason).toBe("end");
			expect(result.provider).toBe("deepseek");
			expect(result.model).toBe("deepseek-flash");
			expect(result.stderr).toBe("warned");
			expect(result.startedAt).toBeDefined();
			expect(result.finishedAt).toBeDefined();
			expect(result.logPath).toStartWith(path.join(dir, "subagent-runs"));
			expect(result.logTruncated).toBe(false);
			const log = fs.readFileSync(result.logPath ?? "", "utf8");
			expect(log).toContain(toolError);
			expect(log).toContain("not-json-tail");
			expect(log).toContain("[stderr] warned");
		});
	});

	test("a signal-terminated child and a spawn error are both failed runs", async () => {
		await withAgentDir(async () => {
			const child = fakeChild();
			const spawned = deferred<SpawnCall>();
			const pending = runSingleAgent(
				baseOptions({ spawn: spawner(child, [], (c) => spawned.resolve(c)), killTree: () => {} }),
			);
			await spawned.promise;
			child.emit("close", null, "SIGSEGV");
			const terminated = await pending;
			expect(terminated.exitCode).toBe(1);
			expect(terminated.stderr).toBe("Terminated by SIGSEGV");

			const failing = fakeChild();
			const spawnedFailing = deferred<SpawnCall>();
			const pendingFailing = runSingleAgent(
				baseOptions({ spawn: spawner(failing, [], (c) => spawnedFailing.resolve(c)), killTree: () => {} }),
			);
			await spawnedFailing.promise;
			failing.emit("error", new Error("spawn went wrong"));
			const errored = await pendingFailing;
			expect(errored.exitCode).toBe(1);
			expect(errored.stderr).toBe("Error: spawn went wrong");
		});
	});
});

describe("deadline and abort", () => {
	test("a deadline fails the run and escalates SIGTERM to SIGKILL while the child lives", async () => {
		jest.useFakeTimers();
		try {
			await withAgentDir(async () => {
				const child = fakeChild(4242);
				const kills: Array<{ pid: number; signal: NodeJS.Signals; force: boolean }> = [];
				const spawned = deferred<SpawnCall>();
				const pending = runSingleAgent(
					baseOptions({
						timeoutMs: 5000,
						escalationMs: 100,
						spawn: spawner(child, [], (c) => spawned.resolve(c)),
						killTree: (pid, signal, force) => kills.push({ pid, signal, force: force === true }),
					}),
				);
				await spawned.promise;
				jest.advanceTimersByTime(5000);
				expect(kills).toEqual([{ pid: 4242, signal: "SIGTERM", force: false }]);
				jest.advanceTimersByTime(100);
				expect(kills[1]).toEqual({ pid: 4242, signal: "SIGKILL", force: true });
				child.emit("close", null, "SIGTERM");
				const result = await pending;
				expect(result.exitCode).toBe(1);
				expect(result.timedOut).toBe(true);
				expect(result.errorMessage).toContain("Timed out after");
			});
		} finally {
			jest.useRealTimers();
		}
	});

	test("a child that exits before the escalation is not SIGKILLed", async () => {
		jest.useFakeTimers();
		try {
			await withAgentDir(async () => {
				const child = fakeChild(4343);
				const kills: NodeJS.Signals[] = [];
				const spawned = deferred<SpawnCall>();
				const pending = runSingleAgent(
					baseOptions({
						timeoutMs: 5000,
						escalationMs: 100,
						spawn: spawner(child, [], (c) => spawned.resolve(c)),
						killTree: (_pid, signal) => kills.push(signal),
					}),
				);
				await spawned.promise;
				jest.advanceTimersByTime(5000);
				expect(kills).toEqual(["SIGTERM"]);
				child.emit("close", 1, null);
				jest.advanceTimersByTime(500);
				expect(kills).toEqual(["SIGTERM"]);
				const result = await pending;
				expect(result.exitCode).toBe(1);
				expect(result.timedOut).toBe(true);
			});
		} finally {
			jest.useRealTimers();
		}
	});

	test("an aborted run throws with its partial result, or returns it when asked", async () => {
		await withAgentDir(async () => {
			const controller = new AbortController();
			const child = fakeChild(555);
			const kills: NodeJS.Signals[] = [];
			const spawned = deferred<SpawnCall>();
			const pending = runSingleAgent(
				baseOptions({
					signal: controller.signal,
					spawn: spawner(child, [], (c) => spawned.resolve(c)),
					killTree: (_pid, signal) => kills.push(signal),
				}),
			);
			await spawned.promise;
			child.stdout.emit("data", Buffer.from(`${assistantEvent()}\n`));
			controller.abort();
			expect(kills).toEqual(["SIGTERM"]);
			child.emit("close", null, "SIGTERM");
			let thrown: unknown;
			try {
				await pending;
			} catch (error) {
				thrown = error;
			}
			expect(thrown).toBeInstanceOf(Error);
			expect((thrown as Error).message).toBe("Subagent was aborted");
			const partial = (thrown as { result?: SingleResult }).result;
			expect(partial?.messages).toHaveLength(1);
			expect(getFinalOutput(partial?.messages ?? [])).toBe("final words");

			const second = new AbortController();
			const secondChild = fakeChild(556);
			const secondSpawned = deferred<SpawnCall>();
			const asResult = runSingleAgent(
				baseOptions({
					abortAsResult: true,
					signal: second.signal,
					spawn: spawner(secondChild, [], (c) => secondSpawned.resolve(c)),
					killTree: () => {},
				}),
			);
			await secondSpawned.promise;
			second.abort();
			secondChild.emit("close", null, "SIGTERM");
			const aborted = await asResult;
			expect(aborted.exitCode).toBe(1);
			expect(aborted.stopReason).toBe("aborted");
			expect(aborted.errorMessage).toBe("Aborted");
		});
	});

	test("a signal already aborted before the spawn still kills the child and rejects", async () => {
		await withAgentDir(async () => {
			const controller = new AbortController();
			controller.abort();
			const child = fakeChild(777);
			const kills: NodeJS.Signals[] = [];
			const spawned = deferred<SpawnCall>();
			const pending = runSingleAgent(
				baseOptions({
					signal: controller.signal,
					spawn: spawner(child, [], (c) => spawned.resolve(c)),
					killTree: (_pid, signal) => kills.push(signal),
				}),
			);
			await spawned.promise;
			expect(kills).toEqual(["SIGTERM"]);
			child.emit("close", null, "SIGTERM");
			await expect(pending).rejects.toThrow("Subagent was aborted");
		});
	});
});
