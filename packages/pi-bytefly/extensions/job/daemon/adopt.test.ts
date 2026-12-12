import { afterEach, describe, expect, test } from "bun:test";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { jobFacts } from "../../../../../test/helpers/fixtures/job.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { adoptRunning, ownsPid } from "./adopt.ts";
import { createRecords, type JobFacts, type JobRecords } from "./records.ts";

const temps = makeTempTracker();
afterEach(() => temps.flush());

function store(): { dir: string; records: JobRecords } {
	const dir = temps.track(tempDir("pi-jobs-adopt-"));
	return { dir, records: createRecords(dir) };
}

/** A running row as a daemon that died before reaping it leaves it. */
async function seedRunning(records: JobRecords, overrides: Partial<JobFacts> = {}): Promise<string> {
	const id = await records.reserve();
	await records.writeMeta(jobFacts({ id, pid: 4242, startToken: "tok", ...overrides }));
	return id;
}

describe("adopting a crashed daemon's running rows", () => {
	test("a dead pid settles with the code the shell left, as exited or failed", async () => {
		const { dir, records } = store();
		const clean = await seedRunning(records, { startedAt: 1 });
		const failed = await seedRunning(records, { startedAt: 2 });
		const settled = await adoptRunning({
			dir,
			alive: () => false,
			owns: () => true,
			readCode: (id) => (id === clean ? 0 : 7),
			now: 500,
		});

		expect(settled).toEqual([clean, failed]);
		expect((await records.read(clean))?.exit).toEqual({
			status: "exited",
			code: 0,
			signal: null,
			finishedAt: 500,
		});
		expect((await records.read(failed))?.exit).toEqual({
			status: "failed",
			code: 7,
			signal: null,
			finishedAt: 500,
		});
	});

	test("a dead pid with no code settles unknown", async () => {
		const { dir, records } = store();
		const id = await seedRunning(records);
		await adoptRunning({ dir, alive: () => false, owns: () => true, readCode: () => undefined, now: 700 });

		expect((await records.read(id))?.exit).toEqual({
			status: "unknown",
			code: null,
			signal: null,
			finishedAt: 700,
		});
	});

	test("a reused pid is settled unknown and never signalled", async () => {
		const { dir, records } = store();
		const id = await seedRunning(records, { pid: 4242, startToken: "old" });
		let asked = 0;
		const settled = await adoptRunning({
			dir,
			alive: () => true,
			owns: (facts) =>
				ownsPid(facts, () => {
					asked++;
					return "reused";
				}),
			readCode: () => undefined,
			now: 800,
		});

		expect(settled).toEqual([id]);
		expect(asked).toBe(1);
		expect((await records.read(id))?.exit).toEqual({
			status: "unknown",
			code: null,
			signal: null,
			finishedAt: 800,
		});
	});

	test("a live pid that is still the job's is left running", async () => {
		const { dir, records } = store();
		const id = await seedRunning(records, { pid: 4242, startToken: "tok" });
		const settled = await adoptRunning({
			dir,
			alive: () => true,
			owns: (facts) => ownsPid(facts, () => "tok"),
			now: 900,
		});

		expect(settled).toEqual([]);
		expect((await records.read(id))?.exit).toBeNull();
	});
});
