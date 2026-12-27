import { describe, expect, test } from "bun:test";
import { compareJobs, formatLogs, formatCompletion, waitState } from "./format.ts";
import type { JobRecord } from "./types.ts";

function record(overrides: Partial<JobRecord> = {}): JobRecord {
	return {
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
		logPath: "/repo/jobs/j1/log",
		droppedBytes: 0,
		detached: false,
		wake: false,
		stdin: false,
		sessionId: "me",
		seen: false,
		held: false,
		lastLine: "",
		statusPath: null,
		startToken: null,
		...overrides,
	};
}

describe("job list ordering", () => {
	test("a peer's unseen settled job does not outrank this session's running job", () => {
		const mine = record({ id: "j1", sessionId: "me", status: "running", startedAt: 100 });
		const peer = record({
			id: "j2",
			sessionId: "other",
			status: "exited",
			exitCode: 0,
			finishedAt: 200,
			startedAt: 200,
			seen: false,
		});
		expect(compareJobs(mine, peer, "me")).toBeLessThan(0);
		expect(compareJobs(mine, peer)).toBeGreaterThan(0);
	});

	test("this session's unreported outcome ranks above a peer's failure", () => {
		const mine = record({ id: "j1", sessionId: "me", status: "exited", exitCode: 0, finishedAt: 200, startedAt: 100 });
		const peer = record({
			id: "j2",
			sessionId: "other",
			status: "failed",
			exitCode: 1,
			finishedAt: 200,
			startedAt: 200,
		});
		expect(compareJobs(mine, peer, "me")).toBeLessThan(0);
	});
});

describe("job log header", () => {
	test("states the trim loss only when a trim actually happened", () => {
		const job = record({ status: "exited", exitCode: 0 });
		const plain = formatLogs(job, ["hello"], 1024, 0);
		expect(plain.text).not.toContain("trimmed");
		expect(plain.text).toContain("hello");
		const trimmed = formatLogs(job, ["hello"], 1024, 4096);
		expect(trimmed.text).toContain("4096 bytes");
	});
});

describe("job wait wording", () => {
	test("completion names the last line once and wait state stays empty when it settled", () => {
		const job = record({
			status: "exited",
			exitCode: 0,
			finishedAt: 2200,
			lastLine: "done",
		});
		const line = formatCompletion(job, 2200);
		expect(line).toBe("j1 exited after 1.2s (build) — done");
		expect(waitState({ timedOut: false, cancelled: false })).toBe("");
	});
});
