import { describe, expect, test } from "bun:test";
import { toJobStructured } from "./result.ts";
import type { JobRecord } from "./types.ts";

const record: JobRecord = {
	id: "j1",
	label: "build",
	command: "bun run build",
	cwd: "/repo",
	pid: 123,
	status: "running",
	exitCode: null,
	signal: null,
	startedAt: 1000,
	finishedAt: null,
	logPath: "/logs/j1.log",
	droppedBytes: 0,
	detached: false,
	wake: true,
	stdin: false,
	sessionId: "s1",
	seen: false,
	held: false,
	lastLine: "building",
	statusPath: "/logs/j1.exit",
	startToken: "abc",
};

describe("job structuredContent", () => {
	test("mirrors a job record and omits absent details", () => {
		expect(toJobStructured({ action: "start", job: record })).toEqual({
			action: "start",
			job: {
				id: "j1",
				label: "build",
				command: "bun run build",
				cwd: "/repo",
				pid: 123,
				status: "running",
				exitCode: null,
				signal: null,
				startedAt: 1000,
				finishedAt: null,
				logPath: "/logs/j1.log",
				droppedBytes: 0,
				detached: false,
				wake: true,
				stdin: false,
				sessionId: "s1",
				seen: false,
				held: false,
				lastLine: "building",
				statusPath: "/logs/j1.exit",
				startToken: "abc",
			},
		});
	});

	test("mirrors list, logs, wait and error details", () => {
		expect(toJobStructured({ action: "list", jobs: [record], sessionId: "s1" })).toEqual({
			action: "list",
			jobs: [expect.objectContaining({ id: "j1" })],
			sessionId: "s1",
		});
		expect(toJobStructured({ action: "logs", job: record, logs: "a\nb", truncated: true })).toEqual({
			action: "logs",
			job: expect.objectContaining({ id: "j1" }),
			logs: "a\nb",
			truncated: true,
		});
		expect(
			toJobStructured({
				action: "wait",
				job: record,
				timedOut: true,
				cancelled: false,
				capped: { askedMs: 900_000, usedMs: 600_000 },
			}),
		).toEqual({
			action: "wait",
			job: expect.objectContaining({ id: "j1" }),
			timedOut: true,
			cancelled: false,
			capped: { askedMs: 900_000, usedMs: 600_000 },
		});
		expect(toJobStructured({ action: "status", error: "no job" })).toEqual({
			action: "status",
			error: "no job",
		});
	});
});
