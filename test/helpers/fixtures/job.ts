/**
 * The shapes a job suite shares: a context, a record, the store's facts.
 *
 * The daemon is the only writer now, so a fixture here builds records rather than a runtime:
 * a suite that drives the tool uses `job-runtime.ts`, and one that reads the store writes
 * `jobFacts` through `daemon/records.ts`.
 */

import type { JobFacts } from "@gavin-hu/pi-bytefly/extensions/job/daemon/records.ts";
import type { JobCall } from "@gavin-hu/pi-bytefly/extensions/job/schema.ts";
import type { JobRecord } from "@gavin-hu/pi-bytefly/extensions/job/types.ts";
import { fakeCtx as sharedFakeCtx, type FakeCtxResult } from "../context.ts";
import { tempDir } from "../env.ts";
import type { TempTracker } from "../git.ts";

interface FakeCtx extends FakeCtxResult {
	/** Legacy alias for `notices` used by job tests. */
	notices: Array<{ message: string; kind?: string }>;
}

/** A minimal `ExtensionContext` for the entry and its surfaces. */
export function makeCtx(options: { cwd?: string; mode?: string; sessionId?: string } = {}): FakeCtx {
	return sharedFakeCtx({
		mode: options.mode ?? "print",
		hasUI: false,
		cwd: options.cwd ?? "/tmp/jobs-work",
		sessionId: options.sessionId ?? "s1",
	});
}

/**
 * A job record for a suite that reads one, with the defaults they all share.
 *
 * `sessionId` defaults to a peer's, which is what a fixture writes when it is not about
 * this session's own jobs. Named for the capability rather than `record`, so the one-file
 * suites that build their own keep their own; only a suite that shares one imports this.
 */
export function jobRecord(overrides: Partial<JobRecord> = {}): JobRecord {
	return {
		id: "j1",
		label: "build",
		command: "sleep 99",
		cwd: "/repo",
		pid: 777,
		status: "running",
		exitCode: null,
		signal: null,
		startedAt: 1,
		finishedAt: null,
		logPath: "/tmp/j1.log",
		droppedBytes: 0,
		statusPath: null,
		detached: false,
		wake: false,
		stdin: false,
		sessionId: "old",
		seen: false,
		held: false,
		lastLine: "",
		startToken: null,
		...overrides,
	};
}

/** The facts `meta.json` holds, as the two daemon suites write them. */
export function jobFacts(overrides: Partial<JobFacts> = {}): JobFacts {
	return {
		id: "j1",
		command: "sleep 99",
		cwd: "/repo",
		label: "sleep",
		startedAt: 10,
		pid: 4242,
		startToken: null,
		detached: false,
		wake: false,
		stdin: false,
		sessionId: "session-a",
		deadlineAt: null,
		...overrides,
	};
}

/** A job record as the tool's suites read one, with the defaults they all share. */
export function recordOf(overrides: Partial<JobRecord> = {}): JobRecord {
	return jobRecord({ label: "tests", command: "bun test", pid: 1234, startedAt: 1000, sessionId: "s1", ...overrides });
}

/** Narrow a normalized call to one action, or fail the test. */
export function asAction<A extends JobCall["action"]>(call: JobCall, action: A): Extract<JobCall, { action: A }> {
	if (call.action !== action) throw new Error(`expected ${action}, got ${call.action}`);
	return call as Extract<JobCall, { action: A }>;
}

/** A temp directory for a status file, registered with the caller's tracker. */
export function statusDir(temps: TempTracker): string {
	return temps.track(tempDir("pi-jobs-status-"));
}
