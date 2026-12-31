import { describe, expect, test } from "bun:test";
import { createAnnouncer } from "./announcements.ts";
import type { JobRecord } from "./types.ts";

function record(overrides: Partial<JobRecord> = {}): JobRecord {
	return {
		id: "j1",
		label: "build",
		command: "bun run build",
		cwd: "/repo",
		pid: 123,
		status: "exited",
		exitCode: 0,
		signal: null,
		startedAt: 1000,
		finishedAt: 1500,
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

describe("job announcements", () => {
	test("holds outcomes until a listener subscribes, then drains each id once", () => {
		const announcer = createAnnouncer();
		const seen: string[] = [];
		let wakes = 0;
		announcer.announce(record({ id: "j1" }));
		announcer.announce(record({ id: "j1" }));
		announcer.announce(record({ id: "j2", wake: true }));

		const unsubscribe = announcer.subscribe({
			onComplete: (job) => seen.push(job.id),
			onFinish: () => {
				wakes++;
			},
		});
		expect(seen).toEqual(["j1", "j2"]);
		expect(wakes).toBe(1);

		announcer.announce(record({ id: "j1" }));
		expect(seen).toEqual(["j1", "j2"]);
		unsubscribe();
	});

	test("unsubscribing stops delivery and a later subscription receives only new outcomes", () => {
		const announcer = createAnnouncer();
		const seen: string[] = [];
		const first = announcer.subscribe({ onComplete: (job) => seen.push(job.id) });
		first();
		announcer.announce(record({ id: "j1" }));
		expect(seen).toEqual([]);
		announcer.subscribe({ onComplete: (job) => seen.push(job.id) });
		expect(seen).toEqual(["j1"]);
	});

	test("a throwing listener does not suppress the other listener", () => {
		const announcer = createAnnouncer();
		let wakes = 0;
		announcer.subscribe({
			onComplete: () => {
				throw new Error("caller bug");
			},
			onFinish: () => {
				wakes++;
			},
		});
		announcer.announce(record({ wake: true }));
		expect(wakes).toBe(1);
	});

	test("reset forgets seen ids and held outcomes for a new session load", () => {
		const announcer = createAnnouncer();
		announcer.announce(record({ id: "j1" }));
		announcer.reset();
		const seen: string[] = [];
		announcer.subscribe({ onComplete: (job) => seen.push(job.id) });
		expect(seen).toEqual([]);
		announcer.announce(record({ id: "j1" }));
		expect(seen).toEqual(["j1"]);
	});
});
