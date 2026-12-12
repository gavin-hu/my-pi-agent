import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { registryPathFor, sessionHash, sessionMarkerPath } from "../paths.ts";
import type { JobRecord } from "../types.ts";
import { importLegacy } from "./import.ts";
import { createRecords, type JobRecords } from "./records.ts";

const temps = makeTempTracker();
afterEach(() => temps.flush());

function store(): { dir: string; records: JobRecords } {
	const dir = temps.track(tempDir("pi-jobs-import-"));
	return { dir, records: createRecords(dir) };
}

/** One record in the shape the registry-era build wrote it. */
function legacyJob(dir: string, overrides: Partial<JobRecord> = {}): JobRecord {
	return {
		id: "j1",
		label: "sleep 9",
		command: "sleep 9",
		cwd: "/repo",
		pid: 4242,
		status: "exited",
		exitCode: 0,
		signal: null,
		startedAt: 100,
		finishedAt: 200,
		logPath: join(dir, "j1.log"),
		droppedBytes: 0,
		detached: false,
		wake: false,
		stdin: false,
		sessionId: "session-a",
		seen: false,
		held: false,
		lastLine: "",
		statusPath: null,
		startToken: null,
		...overrides,
	};
}

/** Write one session's registry file, as the old build did. */
function writeRegistry(dir: string, sessionId: string, jobs: readonly unknown[]): string {
	const path = registryPathFor(dir, sessionId);
	writeFileSync(path, JSON.stringify({ version: 1, sessionId, counter: jobs.length + 1, jobs }, null, 2));
	return path;
}

/** Every name under `root`, with a file's contents, so "nothing changed" is checked as bytes. */
function tree(root: string, prefix = ""): string[] {
	const entries = readdirSync(join(root, prefix), { withFileTypes: true });
	return entries
		.flatMap((entry) => {
			const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
			if (entry.isDirectory()) return [rel, ...tree(root, rel)];
			return [`${rel}:${readFileSync(join(root, rel), "utf-8")}`];
		})
		.sort();
}

describe("legacy registry import", () => {
	test("a settled record lands with its exit, and a running one keeps its pid and token", async () => {
		const { dir, records } = store();
		writeFileSync(sessionMarkerPath(dir, "session-a"), "{}");
		writeRegistry(dir, "session-a", [
			legacyJob(dir),
			legacyJob(dir, {
				id: "j2",
				pid: 555,
				startToken: "tok-555",
				status: "running",
				exitCode: null,
				signal: null,
				finishedAt: null,
				detached: true,
			}),
		]);
		const asked: number[] = [];
		const result = await importLegacy({
			dir,
			records,
			alive: (pid) => {
				asked.push(pid);
				return pid === 555;
			},
			now: 999,
		});

		expect(result).toEqual({ imported: ["j1", "j2"], skipped: [], refused: [] });
		const settled = await records.read("j1");
		expect(settled?.facts).toEqual({
			id: "j1",
			command: "sleep 9",
			cwd: "/repo",
			label: "sleep 9",
			startedAt: 100,
			pid: 4242,
			startToken: null,
			detached: false,
			wake: false,
			stdin: false,
			sessionId: "session-a",
			deadlineAt: null,
		});
		expect(settled?.exit).toEqual({ status: "exited", code: 0, signal: null, finishedAt: 200 });

		// Nothing is signalled at import, so the only pid asked about is the running record's, and
		// the facts it carries are the ones the old build recorded.
		expect(asked).toEqual([555]);
		const running = await records.read("j2");
		expect(running?.facts.pid).toBe(555);
		expect(running?.facts.startToken).toBe("tok-555");
		expect(running?.facts.detached).toBe(true);
		expect(running?.exit).toBeNull();

		// The file and the lease marker it stood for are both gone; the records are in the store.
		expect(existsSync(registryPathFor(dir, "session-a"))).toBe(false);
		expect(existsSync(join(dir, `registry-${sessionHash("session-a")}.imported`))).toBe(true);
		expect(existsSync(sessionMarkerPath(dir, "session-a"))).toBe(false);
	});

	test("a second run changes nothing, and a directory already there is merged rather than rewritten", async () => {
		const { dir, records } = store();
		writeFileSync(join(dir, "j1.log"), "one\n");
		writeRegistry(dir, "session-a", [legacyJob(dir)]);
		const first = await importLegacy({ dir, records, alive: () => false, now: 999 });
		expect(first.imported).toEqual(["j1"]);
		const imported = join(dir, `registry-${sessionHash("session-a")}.imported`);
		expect(existsSync(imported)).toBe(true);
		const settled = tree(dir);

		const again = await importLegacy({ dir, records, alive: () => false, now: 999 });
		expect(again).toEqual({ imported: [], skipped: [], refused: [] });
		expect(tree(dir)).toEqual(settled);

		// The same file put back — a run that died before its rename, or a store restored from the
		// kept-aside copy — adds nothing and rewrites nothing: the facts stay as they were written.
		renameSync(imported, registryPathFor(dir, "session-a"));
		const merged = await importLegacy({ dir, records, alive: () => false, now: 999 });
		expect(merged).toEqual({ imported: [], skipped: ["j1"], refused: [] });
		expect(tree(dir)).toEqual(settled);
		expect(readdirSync(dir).filter((name) => name.endsWith(".imported"))).toHaveLength(1);
	});

	test("the shared `registry.json` is read under the sentinel session and kept as `registry.imported`", async () => {
		const { dir, records } = store();
		writeFileSync(
			join(dir, "registry.json"),
			JSON.stringify({ version: 1, counter: 3, jobs: [legacyJob(dir, { sessionId: undefined })] }),
		);

		const result = await importLegacy({ dir, records, alive: () => false, now: 999 });

		expect(result).toEqual({ imported: ["j1"], skipped: [], refused: [] });
		expect((await records.read("j1"))?.facts.sessionId).toBe("legacy");
		expect(existsSync(join(dir, "registry.json"))).toBe(false);
		expect(existsSync(join(dir, "registry.imported"))).toBe(true);
	});

	test("a file that does not parse stays where it was and is named, with no directory written", async () => {
		const { dir, records } = store();
		const broken = join(dir, "registry-b0rken.json");
		writeFileSync(broken, "{ half a document");
		const wrong = writeRegistry(dir, "session-b", []);
		writeFileSync(wrong, JSON.stringify({ sessionId: "session-b", jobs: "not an array" }));

		const result = await importLegacy({ dir, records, alive: () => false, now: 1 });

		expect(result.imported).toEqual([]);
		expect(result.skipped).toEqual([]);
		expect(result.refused.map((entry) => entry.file).sort()).toEqual(
			["registry-b0rken.json", `registry-${sessionHash("session-b")}.json`].sort(),
		);
		expect(readFileSync(broken, "utf-8")).toBe("{ half a document");
		// Nothing was taken from either file, so nothing else is in the store.
		expect(readdirSync(dir).sort()).toEqual(
			["registry-b0rken.json", `registry-${sessionHash("session-b")}.json`].sort(),
		);
	});

	test("an entry this build does not read is skipped, and the file's other records still land", async () => {
		const { dir, records } = store();
		writeRegistry(dir, "session-c", [legacyJob(dir, { id: "j4" }), { id: "elsewhere" }, 7]);

		const result = await importLegacy({ dir, records, alive: () => false, now: 999 });

		expect(result).toEqual({ imported: ["j4"], skipped: ["elsewhere"], refused: [] });
		expect((await records.list()).map((job) => job.facts.id)).toEqual(["j4"]);
		expect(existsSync(registryPathFor(dir, "session-c"))).toBe(false);
	});

	test("a log moves into the job's directory, and the old status file is dropped once its code is carried", async () => {
		const { dir, records } = store();
		const statusPath = join(dir, "j1.status");
		writeFileSync(join(dir, "j1.log"), "output line\n");
		writeFileSync(statusPath, "3");
		writeRegistry(dir, "session-a", [
			legacyJob(dir, { status: "running", exitCode: null, finishedAt: null, statusPath }),
		]);

		const result = await importLegacy({ dir, records, alive: () => false, now: 999 });

		expect(result.refused).toEqual([]);
		expect(readFileSync(join(records.pathOf("j1"), "log"), "utf-8")).toBe("output line\n");
		expect(existsSync(join(dir, "j1.log"))).toBe(false);
		// The pid is gone, so the job is settled from what the old build left: the EXIT trap's code
		// is recovered into the record, and the file it came from has no field to live in.
		expect((await records.read("j1"))?.exit).toEqual({ status: "failed", code: 3, signal: null, finishedAt: 999 });
		expect(existsSync(statusPath)).toBe(false);
	});

	test("a running record whose pid is gone and left no code settles unknown", async () => {
		const { dir, records } = store();
		writeRegistry(dir, "session-a", [
			legacyJob(dir, { status: "running", exitCode: null, signal: null, finishedAt: null }),
		]);

		await importLegacy({ dir, records, alive: () => false, now: 777 });

		expect((await records.read("j1"))?.exit).toEqual({ status: "unknown", code: null, signal: null, finishedAt: 777 });
	});

	test("a status path the record names outside the store is not this import's to delete", async () => {
		const { dir, records } = store();
		const elsewhere = temps.track(tempDir("pi-jobs-elsewhere-"));
		const foreign = join(elsewhere, "j1.status");
		writeFileSync(foreign, "0");
		writeRegistry(dir, "session-a", [legacyJob(dir, { statusPath: foreign })]);

		await importLegacy({ dir, records, alive: () => false, now: 1 });

		// A path in a field is data the document supplied: only the store's own file is read.
		expect(readFileSync(foreign, "utf-8")).toBe("0");
	});
});
