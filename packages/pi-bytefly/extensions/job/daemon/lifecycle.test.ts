import { describe, expect, test } from "bun:test";
import type { DaemonLimits, DaemonSeams } from "./config.ts";
import { createLifecycle } from "./lifecycle.ts";
import type { Processes } from "./processes.ts";
import type { JobFacts, JobRecords, StoredJob } from "./records.ts";

function facts(id: string, overrides: Partial<JobFacts> = {}): JobFacts {
	return {
		id,
		command: "sleep 30",
		cwd: "/repo",
		label: "sleep",
		startedAt: 1000,
		pid: 4242,
		startToken: "tok",
		detached: false,
		wake: false,
		stdin: false,
		sessionId: "me",
		deadlineAt: null,
		...overrides,
	};
}

function stored(id: string, overrides: Partial<StoredJob> = {}): StoredJob {
	return { facts: facts(id), exit: null, owner: "me", acked: false, ...overrides };
}

function store(jobs: StoredJob[]): JobRecords {
	return {
		dir: "/repo",
		list: async () => jobs,
		read: async (id) => jobs.find((job) => job.facts.id === id),
		reserve: async () => "j1",
		writeMeta: async () => undefined,
		settle: async () => false,
		markReported: async () => false,
		claim: async () => false,
		prune: async () => [],
		remove: async () => undefined,
		pathOf: (id) => `/repo/${id}`,
	};
}

const limits: DaemonLimits = {
	maxRunning: 8,
	maxJobs: 20,
	maxLogLines: 100,
	maxLogBytes: 1024,
	killGraceMs: 5000,
	daemonIdleMs: 60_000,
	detachedByDefault: false,
	wakeOnFinish: false,
};

function setup(
	jobs: StoredJob[],
	leased: (sessionId: string) => boolean,
): {
	release(sessionId: string): Promise<void>;
	killed: string[];
} {
	const killed: string[] = [];
	const processes = {
		start: () => {
			throw new Error("not used");
		},
		send: () => ({ ok: false as const, refusal: "not used" }),
		kill: (id: string) => {
			killed.push(id);
			return true;
		},
		holds: () => true,
		pidOf: () => 4242,
		forget: () => undefined,
		close: () => undefined,
	} satisfies Processes;
	const seams = {
		spawn: () => {
			throw new Error("not used");
		},
		killTree: () => undefined,
		now: () => 1000,
		arm: () => () => undefined,
		startToken: () => undefined,
		env: {},
		cwd: () => "/repo",
		alive: () => true,
	} satisfies DaemonSeams;
	const lifecycle = createLifecycle({
		limits,
		seams,
		records: store(jobs),
		processes,
		connectionCount: () => 0,
		leased,
		rowOf: () => {
			throw new Error("not used");
		},
		announce: () => undefined,
	});
	return { release: (sessionId) => lifecycle.release(sessionId), killed };
}

describe("lifecycle session release", () => {
	test("leaves a session's jobs alone while another connection still holds its lease", async () => {
		const jobs = [stored("j1")];
		let isLeased = true;
		const { release, killed } = setup(jobs, () => isLeased);
		await release("me");
		expect(killed).toEqual([]);

		isLeased = false;
		await release("me");
		expect(killed).toEqual(["j1"]);
	});

	test("keeps detached and settled jobs when the lease is truly gone", async () => {
		const jobs = [
			stored("j1"),
			stored("j2", { facts: facts("j2", { detached: true }) }),
			stored("j3", { exit: { status: "exited", code: 0, signal: null, finishedAt: 1500 } }),
			stored("j4", { owner: "other" }),
		];
		const { release, killed } = setup(jobs, () => false);
		await release("me");
		expect(killed).toEqual(["j1"]);
	});
});
