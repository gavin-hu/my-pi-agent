import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { jobFacts } from "../../../../../test/helpers/fixtures/job.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { sessionHash } from "../paths.ts";
import { jobDir, reserveJobId } from "./ids.ts";
import { createRecords, type JobRecords } from "./records.ts";

const temps = makeTempTracker();
afterEach(() => temps.flush());

function store(prefix = "pi-jobs-store-"): { dir: string; records: JobRecords } {
	const dir = temps.track(tempDir(prefix));
	return { dir, records: createRecords(dir) };
}

describe("job ids", () => {
	test("the first reservation is j1 and each one takes the next number", async () => {
		const { dir } = store();
		expect(await reserveJobId(dir)).toBe("j1");
		expect(await reserveJobId(dir)).toBe("j2");
		expect(await reserveJobId(dir)).toBe("j3");
		expect(readdirSync(dir).sort()).toEqual(["j1", "j2", "j3"]);
	});

	test("a directory already there claims its number, so a reservation skips past it", async () => {
		const { dir } = store();
		mkdirSync(join(dir, "j1"));
		mkdirSync(join(dir, "j3"));
		expect(await reserveJobId(dir)).toBe("j4");
	});

	test("reserving in a store that does not exist yet creates it", async () => {
		const root = temps.track(tempDir("pi-jobs-missing-"));
		const dir = join(root, "jobs");
		expect(await reserveJobId(dir)).toBe("j1");
		expect(existsSync(join(dir, "j1"))).toBe(true);
	});

	test("a name that is not a job id is not a number to skip", async () => {
		const { dir } = store();
		mkdirSync(join(dir, "logs"));
		mkdirSync(join(dir, "j2.tmp"));
		expect(await reserveJobId(dir)).toBe("j1");
	});
});

describe("job store", () => {
	test("meta.json round-trips the facts, and list answers oldest first", async () => {
		const { dir, records } = store();
		const second = await records.reserve();
		await records.writeMeta(jobFacts({ id: second, startedAt: 20 }));
		const first = await records.reserve();
		await records.writeMeta(jobFacts({ id: first, startedAt: 5, command: "bun test" }));

		const listed = await records.list();
		expect(listed.map((job) => job.facts.id)).toEqual([first, second]);
		expect(listed[0]?.facts.command).toBe("bun test");
		expect(listed[1]?.exit).toBeNull();
		expect(readdirSync(dir).sort()).toEqual([first, second].sort());
	});

	test("a directory without a meta.json is not a job, and neither is a stray file", async () => {
		const { dir, records } = store();
		mkdirSync(join(dir, "j1"));
		mkdirSync(join(dir, "j2"));
		await records.writeMeta(jobFacts({ id: "j2" }));
		writeFileSync(join(dir, "j3"), "not a directory");
		writeFileSync(join(dir, "jobd.pid"), "{}");
		expect((await records.list()).map((job) => job.facts.id)).toEqual(["j2"]);
	});

	test("a meta.json that does not parse is skipped rather than invented", async () => {
		const { dir, records } = store();
		mkdirSync(join(dir, "j1"));
		writeFileSync(join(dir, "j1", "meta.json"), "{ half a document");
		mkdirSync(join(dir, "j2"));
		writeFileSync(join(dir, "j2", "meta.json"), JSON.stringify({ id: "j2", command: "x" }));
		await records.writeMeta(jobFacts({ id: "j3" }));
		expect((await records.list()).map((job) => job.facts.id)).toEqual(["j3"]);
	});

	test("meta.json names the id it is filed under, or it is not that job's record", async () => {
		const { dir, records } = store();
		mkdirSync(join(dir, "j1"));
		await records.writeMeta(jobFacts({ id: "j1" }));
		await records.writeMeta(jobFacts({ id: "j2" }));
		// A meta.json naming another job is not this directory's record: the directory name is
		// the id, so the file is what a reader trusts for the facts and the name for the entry.
		writeFileSync(join(dir, "j2", "meta.json"), JSON.stringify(jobFacts({ id: "j9" })));
		expect((await records.list()).map((job) => job.facts.id)).toEqual(["j1"]);
		expect(await records.read("j2")).toBeUndefined();
	});

	test("exit is written once, and a second reap is refused", async () => {
		const { dir, records } = store();
		await records.writeMeta(jobFacts({ id: "j1" }));
		const exit = { status: "exited" as const, code: 0, signal: null, finishedAt: 99 };
		expect(await records.settle("j1", exit)).toBe(true);
		expect((await records.read("j1"))?.exit).toEqual(exit);
		expect(await records.settle("j1", { ...exit, status: "killed", code: null })).toBe(false);
		expect(JSON.parse(readFileSync(join(jobDir(dir, "j1"), "exit"), "utf-8"))).toEqual(exit);
	});

	test("unknown is a settled row with no code, and running is not a store's status", async () => {
		const { dir, records } = store();
		await records.writeMeta(jobFacts({ id: "j1" }));
		const exit = { status: "unknown" as const, code: null, signal: null, finishedAt: 9 };
		expect(await records.settle("j1", exit)).toBe(true);
		expect((await records.read("j1"))?.exit).toEqual(exit);

		await records.writeMeta(jobFacts({ id: "j2" }));
		writeFileSync(
			join(jobDir(dir, "j2"), "exit"),
			JSON.stringify({ status: "running", code: null, signal: null, finishedAt: 9 }),
		);
		expect((await records.read("j2"))?.exit).toBeNull();
	});

	test("settling a job whose directory is gone answers false instead of throwing", async () => {
		const { records } = store();
		expect(await records.settle("j7", { status: "failed", code: 1, signal: null, finishedAt: 1 })).toBe(false);
		// No directory was invented for it.
		expect(await records.list()).toEqual([]);
	});

	test("the ack names the address, and a session that is not it writes nothing", async () => {
		const { dir, records } = store();
		await records.writeMeta(jobFacts({ id: "j1", sessionId: "session-a" }));
		expect(await records.markReported("j1", "session-b")).toBe(false);
		expect((await records.read("j1"))?.acked).toBe(false);
		expect(existsSync(join(jobDir(dir, "j1"), "report"))).toBe(false);

		expect(await records.markReported("j1", "session-a")).toBe(true);
		expect(await records.markReported("j1", "session-a")).toBe(true);
		expect(readdirSync(join(jobDir(dir, "j1"), "report"))).toEqual([sessionHash("session-a")]);
		expect((await records.read("j1"))?.acked).toBe(true);
	});

	test("a claim moves the address once, and the ack follows the address it names", async () => {
		const { dir, records } = store();
		await records.writeMeta(jobFacts({ id: "j1", sessionId: "session-a" }));
		expect((await records.read("j1"))?.owner).toBe("session-a");

		expect(await records.claim("j1", "session-a")).toBe(false);
		expect(await records.claim("j1", "session-b")).toBe(true);
		expect(await records.claim("j1", "session-c")).toBe(false);
		expect((await records.read("j1"))?.owner).toBe("session-b");
		expect(JSON.parse(readFileSync(join(jobDir(dir, "j1"), "owner"), "utf-8"))).toMatchObject({
			sessionId: "session-b",
		});

		// The old address cannot mark, and the new one is the only ack the store reads.
		expect(await records.markReported("j1", "session-a")).toBe(false);
		expect(await records.markReported("j1", "session-b")).toBe(true);
		expect((await records.read("j1"))?.acked).toBe(true);
	});

	test("prune drops the oldest settled jobs past maxJobs and never a running one", async () => {
		const { dir, records } = store();
		await records.writeMeta(jobFacts({ id: "j1", startedAt: 1 }));
		await records.writeMeta(jobFacts({ id: "j2", startedAt: 2 }));
		await records.settle("j2", { status: "exited", code: 0, signal: null, finishedAt: 5 });
		await records.writeMeta(jobFacts({ id: "j3", startedAt: 3 }));
		await records.settle("j3", { status: "failed", code: 2, signal: null, finishedAt: 6 });

		expect(await records.prune(1)).toEqual(["j2"]);
		expect(existsSync(join(dir, "j2"))).toBe(false);
		expect((await records.list()).map((job) => job.facts.id)).toEqual(["j1", "j3"]);
		expect(await records.prune(1)).toEqual([]);
	});

	test("remove takes the whole directory, and a removed job is not read back", async () => {
		const { dir, records } = store();
		await records.writeMeta(jobFacts({ id: "j1" }));
		writeFileSync(join(records.pathOf("j1"), "log"), "output\n");
		expect(records.pathOf("j1")).toBe(jobDir(dir, "j1"));
		await records.remove("j1");
		expect(existsSync(join(dir, "j1"))).toBe(false);
		expect(await records.read("j1")).toBeUndefined();
	});

	test("an id that is not a job id is not a record, whatever is on disk", async () => {
		const { dir, records } = store();
		mkdirSync(join(dir, "elsewhere"));
		await records.writeMeta(jobFacts({ id: "elsewhere" }));
		expect(await records.read("elsewhere")).toBeUndefined();
		expect(await records.list()).toEqual([]);
	});
});
