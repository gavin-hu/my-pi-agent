import { describe, expect, test } from "bun:test";
import { createRowCache } from "./row-cache.ts";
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
		detached: false,
		wake: false,
		stdin: false,
		sessionId: "me",
		seen: false,
		held: false,
		lastLine: "",
		...overrides,
	};
}

describe("job row cache", () => {
	test("a replay accepts only addressed rows and marks them owed", () => {
		const cache = createRowCache();
		const mine = record({ status: "exited", exitCode: 0, finishedAt: 1500 });
		const peer = record({ id: "j2", sessionId: "other" });
		expect(cache.replay([mine, peer], "me")).toEqual([mine]);
		expect(cache.get("j1")).toEqual(mine);
		expect(cache.get("j2")).toBeUndefined();
		expect(cache.pending()).toEqual([mine]);
	});

	test("a broadcast row updates the cache without owing its outcome", () => {
		const cache = createRowCache();
		const settled = record({ status: "exited", exitCode: 0, finishedAt: 1500 });
		expect(cache.row(settled)).toEqual(settled);
		expect(cache.get("j1")).toEqual(settled);
		expect(cache.pending()).toEqual([]);
	});

	test("an outcome is cached and owed only for the addressed session", () => {
		const cache = createRowCache();
		const peer = record({ sessionId: "other", status: "exited", exitCode: 0, finishedAt: 1500 });
		expect(cache.outcome(peer, "me")).toBeUndefined();
		expect(cache.get("j1")).toBeUndefined();
		const mine = record({ status: "exited", exitCode: 0, finishedAt: 1500 });
		expect(cache.outcome(mine, "me")).toEqual(mine);
		expect(cache.pending()).toEqual([mine]);
	});

	test("a listing refresh drops stale rows but keeps an owed row the list has not named", () => {
		const cache = createRowCache();
		const stale = record({ id: "j1" });
		const kept = record({ id: "j3" });
		const owed = record({ id: "j2", status: "exited", exitCode: 0, finishedAt: 1500 });
		cache.set(stale);
		cache.set(kept);
		cache.replay([owed], "me");
		cache.replaceListed([kept]);
		expect(cache.get("j1")).toBeUndefined();
		expect(cache.get("j3")).toEqual(kept);
		expect(cache.get("j2")).toEqual(owed);
	});

	test("markReported clears owed markers and sets seen; forgetting an owed marker leaves the row", () => {
		const cache = createRowCache();
		const done = record({ status: "exited", exitCode: 0, finishedAt: 1500 });
		cache.replay([done], "me");
		cache.markReported(["j1"]);
		expect(cache.pending()).toEqual([]);
		expect(cache.get("j1")).toEqual({ ...done, seen: true });

		const claimed = record({ id: "j2", sessionId: "other" });
		cache.replay([record({ id: "j2", sessionId: "me", status: "exited" })], "me");
		cache.set(claimed);
		cache.forgetUnreported("j2");
		expect(cache.pending()).toEqual([]);
		expect(cache.get("j2")).toEqual(claimed);
	});

	test("clear drops settled rows by scope while keeping running jobs and peers", () => {
		const cache = createRowCache();
		const mineRunning = record({ id: "j1" });
		const mineSettled = record({ id: "j2", status: "exited", exitCode: 0, finishedAt: 1500 });
		const peerSettled = record({ id: "j3", sessionId: "other", status: "exited", exitCode: 0, finishedAt: 1500 });
		cache.set(mineRunning);
		cache.set(mineSettled);
		cache.set(peerSettled);
		expect(cache.clear(undefined, false, "me")).toEqual(["j2"]);
		expect(cache.get("j1")).toEqual(mineRunning);
		expect(cache.get("j3")).toEqual(peerSettled);
		expect(cache.clear(undefined, true, "me")).toEqual(["j3"]);
	});
});
