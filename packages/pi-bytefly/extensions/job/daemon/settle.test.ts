import { describe, expect, test } from "bun:test";
import type { ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import type { JobFacts, JobRecords, StoredJob } from "./records.ts";
import { createSettler } from "./adopt.ts";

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
		stdin: false,
		sessionId: "me",
		deadlineAt: 2000,
		...overrides,
	};
}

function manualTimer(): { arm: ArmTimer; fire(): void; armed(): number } {
	const arms: Array<{ ms: number; run: () => void }> = [];
	const arm: ArmTimer = (ms, run) => {
		arms.push({ ms, run });
		return () => undefined;
	};
	return {
		arm,
		armed: () => arms.length,
		fire() {
			const next = arms.shift();
			next?.run();
		},
	};
}

function store(jobs: StoredJob[]): JobRecords {
	return {
		dir: "/repo",
		list: async () => jobs,
		prune: async () => [],
		read: async (id: string) => jobs.find((job) => job.facts.id === id),
		reserve: async () => "j1",
		writeMeta: async () => undefined,
		settle: async (id: string, exit) => {
			const job = jobs.find((candidate) => candidate.facts.id === id);
			if (job === undefined || job.exit !== null) return false;
			job.exit = exit;
			return true;
		},
		markReported: async () => true,
		claim: async () => true,
		remove: async () => undefined,
		pathOf: (id: string) => `/repo/${id}`,
	} as JobRecords;
}

describe("settler deadlines after a daemon restart", () => {
	test("signals the adopted tree at the deadline, escalates once, and settles its exit", async () => {
		let now = 10_000;
		let alive = true;
		const timer = manualTimer();
		const killed: Array<{ pid: number; signal: NodeJS.Signals }> = [];
		const settled: string[] = [];
		const stored: StoredJob = { facts: facts(), exit: null, owner: "me", acked: false };
		const records = store([stored]);
		const settler = createSettler({
			options: () => ({ dir: "/repo", alive: () => alive, owns: () => true, readCode: () => 143, now }),
			records,
			holds: () => false,
			settled: (job) => settled.push(job.facts.id),
			arm: timer.arm,
			maxJobs: 20,
			now: () => now,
			kill: (pid, signal) => killed.push({ pid, signal }),
			graceMs: 5_000,
		});

		await settler.watch();
		expect(timer.armed()).toBe(1);
		timer.fire();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(killed).toEqual([{ pid: 4242, signal: "SIGTERM" }]);
		expect(stored.exit).toBeNull();
		expect(timer.armed()).toBe(1);

		now += 1_000;
		timer.fire();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(killed).toHaveLength(1);

		now += 4_000;
		timer.fire();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(killed).toEqual([
			{ pid: 4242, signal: "SIGTERM" },
			{ pid: 4242, signal: "SIGKILL" },
		]);

		alive = false;
		now += 1_000;
		timer.fire();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(stored.exit).toMatchObject({ status: "failed", code: 143 });
		expect(settled).toEqual(["j1"]);
		settler.stop();
	});

	test("leaves a live adopted row alone until its deadline has passed", async () => {
		const killed: string[] = [];
		const timer = manualTimer();
		const stored: StoredJob = { facts: facts({ deadlineAt: 50_000 }), exit: null, owner: "me", acked: false };
		const settler = createSettler({
			options: () => ({ dir: "/repo", alive: () => true, owns: () => true, readCode: () => undefined, now: 10_000 }),
			records: store([stored]),
			holds: () => false,
			settled: () => undefined,
			arm: timer.arm,
			maxJobs: 20,
			now: () => 10_000,
			kill: (_pid, signal) => killed.push(signal),
		});
		await settler.watch();
		timer.fire();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(killed).toEqual([]);
		expect(stored.exit).toBeNull();
		settler.stop();
	});
});
