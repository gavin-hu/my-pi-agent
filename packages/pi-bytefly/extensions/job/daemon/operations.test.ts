import { describe, expect, test } from "bun:test";
import { PROTOCOL_VERSION, type JobRequest } from "../protocol.ts";
import type { JobRecord } from "../types.ts";
import type { Connection, Connections } from "./connections.ts";
import type { Lifecycle } from "./lifecycle.ts";
import type { Operations, OperationsOptions } from "./operations.ts";
import { createOperations } from "./operations.ts";
import type { Processes } from "./processes.ts";
import type { JobExit, JobFacts, JobRecords, StoredJob } from "./records.ts";
import type { RowReader } from "./rows.ts";

function facts(overrides: Partial<JobFacts> = {}): JobFacts {
	return {
		id: "j1",
		command: "sleep 30",
		cwd: "/repo",
		label: "sleep",
		startedAt: 1000,
		pid: 4242,
		startToken: "tok",
		detached: false,
		wake: false,
		stdin: true,
		sessionId: "me",
		deadlineAt: null,
		...overrides,
	};
}

function stored(overrides: Partial<StoredJob> = {}): StoredJob {
	return { facts: facts(), exit: null, owner: "me", acked: false, ...overrides };
}

function record(job: StoredJob): JobRecord {
	return {
		id: job.facts.id,
		label: job.facts.label,
		command: job.facts.command,
		cwd: job.facts.cwd,
		pid: job.facts.pid,
		status: job.exit?.status ?? "running",
		exitCode: job.exit?.code ?? null,
		signal: job.exit?.signal ?? null,
		startedAt: job.facts.startedAt,
		finishedAt: job.exit?.finishedAt ?? null,
		logPath: `/repo/jobs/${job.facts.id}/log`,
		droppedBytes: 0,
		detached: job.facts.detached,
		wake: job.facts.wake,
		stdin: job.facts.stdin,
		sessionId: job.owner,
		seen: job.acked,
		held: false,
		lastLine: "",
		statusPath: null,
		startToken: job.facts.startToken,
	};
}

function store(jobs: StoredJob[]): JobRecords {
	return {
		dir: "/repo",
		list: async () => jobs,
		read: async (id) => jobs.find((job) => job.facts.id === id),
		reserve: async () => "j1",
		writeMeta: async () => undefined,
		settle: async (id, exit: JobExit) => {
			const job = jobs.find((candidate) => candidate.facts.id === id);
			if (job === undefined || job.exit !== null) return false;
			job.exit = exit;
			return true;
		},
		markReported: async () => true,
		claim: async () => true,
		prune: async () => [],
		remove: async () => undefined,
		pathOf: (id) => `/repo/${id}`,
	};
}

function conn(sessionId: string | null): Connection {
	return { socket: {} as Connection["socket"], reader: { push: () => [] }, sessionId, chain: Promise.resolve() };
}

function setup(job: StoredJob, options: { holds?: boolean; signalled?: boolean } = {}): {
	operations: Operations;
	sends: string[];
	kills: NodeJS.Signals[];
	job: StoredJob;
} {
	const sends: string[] = [];
	const kills: NodeJS.Signals[] = [];
	const records = store([job]);
	const processes = {
		start: () => {
			throw new Error("not used");
		},
		send: (id: string, input: string) => {
			sends.push(`${id}:${input}`);
			return { ok: true as const, sent: input.length, closed: false };
		},
		kill: (_id: string, signal: NodeJS.Signals) => {
			kills.push(signal);
			return options.signalled ?? true;
		},
		holds: () => options.holds ?? true,
		pidOf: () => job.facts.pid,
		forget: () => undefined,
		close: () => undefined,
	} satisfies Processes;
	const lifecycle = {
		runningCount: () => 0,
		logOf: () => undefined,
		begin: () => undefined,
		drop: () => undefined,
		handleExit: async () => undefined,
		flushExit: async () => undefined,
		scheduleIdle: () => undefined,
		cancelIdle: () => undefined,
		release: async () => undefined,
		close: () => undefined,
	} satisfies Lifecycle;
	const connections = {
		count: 0,
		leased: () => false,
		attach: () => undefined,
		reply: () => undefined,
		refuse: () => undefined,
		push: () => undefined,
		broadcastRow: () => undefined,
		announce: () => undefined,
		endAll: () => undefined,
	} satisfies Connections;
	const rowOf: RowReader = (job) => record(job);
	const optionsForOps: OperationsOptions = {
		dir: "/repo",
		limits: {
			maxRunning: 8,
			maxJobs: 20,
			maxLogLines: 100,
			maxLogBytes: 1024,
			killGraceMs: 5000,
			daemonIdleMs: 60_000,
			detachedByDefault: false,
			wakeOnFinish: false,
		},
		seams: {
			spawn: () => {
				throw new Error("not used");
			},
			killTree: () => undefined,
			now: () => 1000,
			arm: () => () => undefined,
			startToken: () => null,
			env: {},
			cwd: () => "/repo",
			alive: () => true,
		},
		records,
		processes,
		lifecycle,
		connections,
		rowOf,
		settleUnheld: async (job) => {
			if (job.exit !== null) return job;
			const exit: JobExit = { status: "unknown", code: null, signal: null, finishedAt: 2000 };
			await records.settle(job.facts.id, exit);
			return (await records.read(job.facts.id)) ?? job;
		},
	};
	return { operations: createOperations(optionsForOps), sends, kills, job };
}

const sendRequest: Extract<JobRequest, { op: "send" }> = {
	v: PROTOCOL_VERSION,
	seq: 1,
	op: "send",
	id: "j1",
	input: "hello",
};

describe("daemon job operations", () => {
	test("send refuses a job addressed to another session", async () => {
		const job = stored({ owner: "other" });
		const { operations, sends } = setup(job);
		const outcome = await operations.handle(conn("me"), sendRequest);
		expect(outcome).toEqual({
			ok: false,
			refusal: "job j1 belongs to another session; claim it first.",
		});
		expect(sends).toEqual([]);
	});

	test("send writes stdin for the session that owns the job", async () => {
		const { operations, sends } = setup(stored());
		const outcome = await operations.handle(conn("me"), sendRequest);
		expect(outcome).toMatchObject({ ok: true, result: { sent: 5, closed: false } });
		expect(sends).toEqual(["j1:hello"]);
	});

	test("kill reports a signal only when the daemon held the child", async () => {
		const { operations, kills } = setup(stored());
		const outcome = await operations.handle(conn("me"), {
			v: PROTOCOL_VERSION,
			seq: 2,
			op: "kill",
			id: "j1",
			signal: "SIGINT",
		});
		expect(outcome).toMatchObject({ ok: true, result: { signalled: true, signal: "SIGINT" } });
		expect(kills).toEqual(["SIGINT"]);
	});

	test("kill on an unheld row settles it and reports no signal", async () => {
		const { operations, kills } = setup(stored(), { holds: false });
		const outcome = await operations.handle(conn("me"), {
			v: PROTOCOL_VERSION,
			seq: 3,
			op: "kill",
			id: "j1",
		});
		expect(outcome).toMatchObject({ ok: true, result: { signalled: false } });
		if (!outcome.ok) return;
		const result = outcome.result as { job: JobRecord; signal?: string };
		expect(result.job.status).toBe("unknown");
		expect(result.signal).toBeUndefined();
		expect(kills).toEqual([]);
	});
});
