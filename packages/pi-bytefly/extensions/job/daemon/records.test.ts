import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRecords, type JobExit, type JobFacts } from "./records.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "bytefly-job-records-"));
	roots.push(dir);
	return dir;
}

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

const settled: JobExit = { status: "exited", code: 0, signal: null, finishedAt: 1500 };

describe("job records store", () => {
	test("writes, reads and lists jobs oldest first", async () => {
		const records = createRecords(tempDir());
		await records.writeMeta(facts("j1", { startedAt: 2000 }));
		await records.writeMeta(facts("j2", { startedAt: 1000 }));
		expect((await records.list()).map((job) => job.facts.id)).toEqual(["j2", "j1"]);
		expect((await records.read("j1"))?.facts.command).toBe("sleep 30");
		expect(await records.read("../j2")).toBeUndefined();
	});

	test("settles once and keeps owner and report markers coherent", async () => {
		const records = createRecords(tempDir());
		await records.writeMeta(facts("j1"));
		expect(await records.settle("j1", settled)).toBe(true);
		expect(await records.settle("j9", settled)).toBe(false);
		expect(await records.settle("j1", { ...settled, code: 1, status: "failed" })).toBe(false);

		expect(await records.claim("j1", "other")).toBe(true);
		expect(await records.claim("j1", "third")).toBe(false);
		expect(await records.markReported("j1", "me")).toBe(false);
		expect(await records.markReported("j1", "other")).toBe(true);
		const stored = await records.read("j1");
		expect(stored?.exit).toEqual(settled);
		expect(stored?.owner).toBe("other");
		expect(stored?.acked).toBe(true);
	});

	test("prune removes the oldest settled jobs past the cap and leaves running rows", async () => {
		const records = createRecords(tempDir());
		await records.writeMeta(facts("j1", { startedAt: 1000 }));
		await records.writeMeta(facts("j2", { startedAt: 2000 }));
		await records.writeMeta(facts("j3", { startedAt: 3000 }));
		await records.settle("j1", settled);
		await records.settle("j2", settled);
		expect(await records.prune(1)).toEqual(["j1"]);
		expect((await records.list()).map((job) => job.facts.id)).toEqual(["j2", "j3"]);
	});
});
