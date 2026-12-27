import { describe, expect, test } from "bun:test";
import { JOB_FIELDS, JobParams, MAX_COMMAND, MAX_LABEL, MAX_STDIN, normalizeCall, type JobCall } from "./schema.ts";
import { JOB_ACTIONS } from "./types.ts";

function start(call: JobCall): Extract<JobCall, { action: "start" }> {
	if (call.action !== "start") throw new Error(`expected start, got ${call.action}`);
	return call;
}

describe("job schema", () => {
	test("rejects an unknown action", () => {
		expect(() => normalizeCall({ action: "explode" })).toThrow("action must be one of");
		expect(() => normalizeCall({})).toThrow("action must be one of");
	});

	test("accepts every action with its minimal fields", () => {
		expect(normalizeCall({ action: "list" })).toEqual({ action: "list" });
		expect(normalizeCall({ action: "clear" })).toEqual({ action: "clear" });
		expect(normalizeCall({ action: "status", id: "j1" })).toEqual({ action: "status", id: "j1" });
		expect(normalizeCall({ action: "logs", id: "j1" })).toEqual({ action: "logs", id: "j1" });
		expect(normalizeCall({ action: "kill", id: "j1" })).toEqual({ action: "kill", id: "j1" });
		expect(normalizeCall({ action: "wait", id: "j1" })).toEqual({ action: "wait", id: "j1" });
		expect(normalizeCall({ action: "send", id: "j1", eof: true })).toEqual({
			action: "send",
			id: "j1",
			eof: true,
		});
	});

	test("start trims the command and keeps the fields it was given", () => {
		const parsed = start(
			normalizeCall({
				action: "start",
				command: "  bun test  ",
				label: "tests",
				cwd: "/repo",
				wake: true,
				detached: true,
				timeoutMs: 5000,
			}),
		);
		expect(parsed).toEqual({
			action: "start",
			command: "bun test",
			label: "tests",
			cwd: "/repo",
			wake: true,
			detached: true,
			timeoutMs: 5000,
		});
	});

	test("start refuses an empty or over-long command and an over-long label", () => {
		expect(() => normalizeCall({ action: "start" })).toThrow("requires a command");
		expect(() => normalizeCall({ action: "start", command: "   " })).toThrow("requires a command");
		expect(() => normalizeCall({ action: "start", command: "x".repeat(MAX_COMMAND + 1) })).toThrow("command is");
		expect(() => normalizeCall({ action: "start", command: "ls", label: "x".repeat(MAX_LABEL + 1) })).toThrow(
			"label is",
		);
	});

	test("start refuses stdin together with detached", () => {
		expect(() => normalizeCall({ action: "start", command: "cat", stdin: true, detached: true })).toThrow("not both");
		expect(start(normalizeCall({ action: "start", command: "cat", stdin: true })).stdin).toBe(true);
		expect(start(normalizeCall({ action: "start", command: "sleep 1", detached: true })).detached).toBe(true);
	});

	test("start bounds timeoutMs, and wait bounds it to the schema range", () => {
		expect(() => normalizeCall({ action: "start", command: "ls", timeoutMs: 0 })).toThrow("timeoutMs must be");
		expect(() => normalizeCall({ action: "wait", id: "j1", timeoutMs: -1 })).toThrow("timeoutMs must be");
		expect(normalizeCall({ action: "wait", id: "j1", timeoutMs: 0 })).toEqual({
			action: "wait",
			id: "j1",
			timeoutMs: 0,
		});
	});

	test("each id-taking action requires an id", () => {
		for (const action of ["status", "logs", "kill", "wait"] as const) {
			expect(() => normalizeCall({ action })).toThrow("requires an id");
		}
		expect(() => normalizeCall({ action: "send" })).toThrow("requires an id");
	});

	test("logs bounds its line count", () => {
		expect(() => normalizeCall({ action: "logs", id: "j1", lines: 0 })).toThrow("lines must be");
		expect(normalizeCall({ action: "logs", id: "j1", lines: 40 })).toEqual({
			action: "logs",
			id: "j1",
			lines: 40,
		});
	});

	test("send needs input or eof, bounds input, and keeps newline", () => {
		expect(() => normalizeCall({ action: "send", id: "j1" })).toThrow("requires");
		expect(() => normalizeCall({ action: "send", id: "j1", input: "x".repeat(MAX_STDIN + 1) })).toThrow("input is");
		expect(normalizeCall({ action: "send", id: "j1", input: "hi", newline: false })).toEqual({
			action: "send",
			id: "j1",
			input: "hi",
			newline: false,
		});
	});

	test("kill accepts only the three offered signals", () => {
		expect(() => normalizeCall({ action: "kill", id: "j1", signal: "SIGHUP" })).toThrow("signal must be");
		expect(normalizeCall({ action: "kill", id: "j1", signal: "SIGINT" })).toEqual({
			action: "kill",
			id: "j1",
			signal: "SIGINT",
		});
	});

	test("clear keeps an id and the all flag", () => {
		expect(normalizeCall({ action: "clear", id: "j1", all: true })).toEqual({
			action: "clear",
			id: "j1",
			all: true,
		});
	});

	test("a field the action never reads is refused before any branch runs", () => {
		expect(() => normalizeCall({ action: "list", command: "echo hi" })).toThrow("list does not act on");
		expect(() => normalizeCall({ action: "status", id: "j1", lines: 3 })).toThrow("status does not act on");
		expect(() => normalizeCall({ action: "start", command: "ls", id: "j1" })).toThrow("start does not act on");
	});

	test("the field table and the schema publish each other", () => {
		const published = Object.keys(JobParams.properties)
			.filter((field) => field !== "action")
			.sort();
		const declared = [...new Set(JOB_ACTIONS.flatMap((action) => JOB_FIELDS[action]))].sort();
		expect(declared).toEqual(published);
		expect(Object.keys(JOB_FIELDS).sort()).toEqual([...JOB_ACTIONS].sort());
	});
});
