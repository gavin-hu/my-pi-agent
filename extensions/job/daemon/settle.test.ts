/**
 * The settle tick: the rows a replacement daemon never held a handle for.
 *
 * A daemon that is killed leaves its child alive, so the next daemon to bind adopts the store
 * before that child is gone and `adoptRunning` leaves the live pid alone — with no close event
 * anywhere in this process to finish it. The tick re-asks liveness, settles the row from the
 * shell's status file when it turns, pushes `settled`, and stops once nothing reads `running`.
 *
 * The timer is the daemon's own seam, so a case spends a tick by hand rather than waiting a
 * second for one; the real arming is `defaultTimer`'s, `unref`'d.
 */

import { writeFileSync } from "node:fs";
import { afterEach, describe, expect, test } from "bun:test";
import { makeClock } from "../../../test/helpers/clock.ts";
import { tempDir } from "../../../test/helpers/env.ts";
import { jobFacts } from "../../../test/helpers/fixtures/job.ts";
import { makeTempTracker } from "../../../test/helpers/git.ts";
import { settle, waitFor } from "../../../test/helpers/process.ts";

/** The window a driven tick is given to prove it settled nothing more: an absence, so a number. */
const QUIET_AFTER_TICK_MS = 30;
import { statusPathFor } from "../paths.ts";
import { SETTLE_TICK_MS, createSettler, ownsPid, type Settler } from "./adopt.ts";
import { createRecords, type JobRecords, type StoredJob } from "./records.ts";

const temps = makeTempTracker();
const settlers: Settler[] = [];
afterEach(() => {
	for (const settler of settlers.splice(0)) settler.stop();
	temps.flush();
});

/** One timer a case spends by hand: the tick re-arms a one-shot, as the idle exit does. */
interface Tick {
	ms: number;
	cancelled: boolean;
	run(): void;
}

interface Bench {
	records: JobRecords;
	/** Every timer the settler armed, in order. */
	ticks: Tick[];
	/** Every row the tick handed to the daemon's readers. */
	settled: StoredJob[];
	settler: Settler;
	/** Spend the timer armed last, and wait for the tick's own work to reach `done`. */
	tick(done: () => boolean | Promise<boolean>): Promise<void>;
}

interface BenchOptions {
	/** Whether a pid still runs; a case flips this between ticks. */
	alive(): boolean;
	/** Whether this daemon holds a child for a row, whose close settles it without a tick. */
	holds?(id: string): boolean;
}

function makeBench(options: BenchOptions): Bench {
	const dir = temps.track(tempDir("pi-jobs-settle-"));
	const records = createRecords(dir);
	const clock = makeClock(1000);
	const ticks: Tick[] = [];
	const settled: StoredJob[] = [];
	const settler = createSettler({
		options: () => ({ dir, alive: options.alive, owns: (facts) => ownsPid(facts, () => "tok"), now: clock.now() }),
		records,
		holds: options.holds ?? (() => false),
		settled: (job) => settled.push(job),
		arm: (ms, run) => {
			const tick: Tick = { ms, cancelled: false, run };
			ticks.push(tick);
			return () => {
				tick.cancelled = true;
			};
		},
		maxJobs: 20,
	});
	settlers.push(settler);
	return {
		records,
		ticks,
		settled,
		settler,
		tick: async (done) => {
			const armed = ticks.at(-1);
			if (armed === undefined) throw new Error("the settler armed no tick to spend");
			armed.run();
			await waitFor(done);
		},
	};
}

/** A running row, with the code its shell wrote to the status file beside it. */
async function seedWithStatus(records: JobRecords, code: number): Promise<string> {
	const id = await records.reserve();
	await records.writeMeta(jobFacts({ id, pid: 4242, startToken: "tok" }));
	writeFileSync(statusPathFor(records.dir, id), String(code));
	return id;
}

describe("the settle tick", () => {
	test("a row whose pid dies settles from its status file on the next tick", async () => {
		let alive = true;
		const bench = makeBench({ alive: () => alive });
		const id = await seedWithStatus(bench.records, 5);

		await bench.settler.watch();
		expect(bench.ticks).toHaveLength(1);
		expect(bench.ticks[0]?.ms).toBe(SETTLE_TICK_MS);

		// The child is still alive, so the first pass leaves it and asks again.
		await bench.tick(() => bench.ticks.length === 2);
		expect(bench.settled).toEqual([]);
		expect((await bench.records.read(id))?.exit).toBeNull();

		alive = false;
		await bench.tick(() => bench.settled.length === 1);
		expect((await bench.records.read(id))?.exit).toEqual({
			status: "failed",
			code: 5,
			signal: null,
			finishedAt: 1000,
		});
		expect(bench.settled.map((job) => job.facts.id)).toEqual([id]);

		// Nothing reads running now, so the pass after the settle armed nothing: one push, one exit.
		await settle(QUIET_AFTER_TICK_MS);
		expect(bench.ticks).toHaveLength(2);
		expect(bench.settled).toHaveLength(1);
	});

	test("a live pid that is still the job's is left alone", async () => {
		const bench = makeBench({ alive: () => true });
		const id = await seedWithStatus(bench.records, 5);

		await bench.settler.watch();
		await bench.tick(() => bench.ticks.length === 2);
		await settle(QUIET_AFTER_TICK_MS);

		expect(bench.settled).toEqual([]);
		expect((await bench.records.read(id))?.exit).toBeNull();
	});

	test("a row this daemon holds a child for is its own close event's to settle", async () => {
		const bench = makeBench({ alive: () => false, holds: () => true });
		const held = await seedWithStatus(bench.records, 0);

		await bench.settler.watch();
		await bench.tick(() => bench.ticks.length === 2);
		await settle(QUIET_AFTER_TICK_MS);

		expect(bench.settled).toEqual([]);
		expect((await bench.records.read(held))?.exit).toBeNull();
	});

	test("nothing running arms no tick, and a stopped settler arms none either", async () => {
		const bench = makeBench({ alive: () => false });
		await bench.settler.watch();
		expect(bench.ticks).toEqual([]);

		const id = await seedWithStatus(bench.records, 0);
		await bench.settler.watch();
		expect(bench.ticks).toHaveLength(1);

		bench.settler.stop();
		expect(bench.ticks[0]?.cancelled).toBe(true);
		await bench.tick(() => true);
		await settle(QUIET_AFTER_TICK_MS);
		expect(bench.settled).toEqual([]);
		expect((await bench.records.read(id))?.exit).toBeNull();
	});
});
