/**
 * The run log: one file per run, bounded like the record, and never in the way. These cases pin
 * the module's contract, then the acceptance point — a run through the spawn seam whose record is
 * bounded while its log holds the whole stream.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { modeOfOwnerOnlyWrite, tempDir, useAgentDir } from "../../../../test/helpers/env.ts";
import { assistantMessage, detailsOf, makeFakeSpawn } from "../../../../test/helpers/fixtures/subagent.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { LOG_CAP, openRunLog, runLogDir } from "./log.ts";
import { type RunOptions, runSingleAgent } from "./run.ts";
import { RECORD_STDERR_CAP } from "./schema.ts";
import { toRecord } from "./stream.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** A run with no system prompt, so the case is about the log rather than a prompt file. */
const MUTE_AGENT = { name: "mute", description: "No prompt", systemPrompt: "", source: "user" as const };

/** Three mebibytes of child noise: far past the record's excerpt and well inside the log's cap. */
const HUGE_STDERR = "npm ERR! build failed\n".repeat(Math.ceil((3 * 1024 * 1024) / 23));

/** The cap, plus the truncation notice a bounded field appends after it. */
const NOTICE_SLACK = 200;

function options(overrides: Partial<RunOptions>): RunOptions {
	return {
		defaultCwd: temps.track(tempDir("subagent-log-cwd-")),
		defaults: {},
		agentName: "mute",
		task: "inspect",
		agents: [MUTE_AGENT],
		makeDetails: (results) => detailsOf("single", results),
		...overrides,
	};
}

/** The path a log reported, or a failure that says the case cannot continue. */
function pathOf(log: { path?: string }): string {
	if (!log.path) throw new Error("openRunLog reported no path");
	return log.path;
}

describe("a run's log file", () => {
	test("takes the text, reports the file, and a second close is a no-op", () => {
		const dir = temps.track(tempDir("subagent-log-"));
		const log = openRunLog(dir, "run");
		const path = pathOf(log);
		expect(dirname(path)).toBe(runLogDir(dir));
		log.write("hello\n");
		log.write("world\n");
		expect(readFileSync(path, "utf-8")).toBe("hello\nworld\n");
		log.close();
		log.close();
		// Closed, so the descriptor is gone and a write after it lands nowhere.
		expect(() => log.write("after\n")).not.toThrow();
		expect(readFileSync(path, "utf-8")).toBe("hello\nworld\n");
	});

	test.skipIf(process.platform === "win32")("creates the file owner-only", () => {
		const log = openRunLog(temps.track(tempDir("subagent-log-")), "mode");
		const mode = statSync(pathOf(log)).mode & 0o777;
		log.close();
		// The claim is what an owner-only write gives on this machine, so the control is the
		// machine's own answer rather than a literal.
		const ownerOnly = modeOfOwnerOnlyWrite();
		expect(
			mode,
			`umask 0${process.umask().toString(8)}, probe 0${ownerOnly.toString(8)}, file 0${mode.toString(8)}`,
		).toBe(ownerOnly);
	});

	test("two opens in one millisecond get distinct names", () => {
		const dir = temps.track(tempDir("subagent-log-"));
		const first = openRunLog(dir, "same");
		const second = openRunLog(dir, "same");
		for (const log of [first, second]) log.close();
		expect(pathOf(first)).not.toBe(pathOf(second));
	});

	test("stops at the cap, and every write past it is ignored", () => {
		const log = openRunLog(temps.track(tempDir("subagent-log-")), "cap");
		const path = pathOf(log);
		// Exactly the cap fits, so the file is never the unbounded thing.
		log.write("x".repeat(LOG_CAP));
		expect(log.truncated).toBe(false);
		expect(statSync(path).size).toBe(LOG_CAP);
		// A write that would cross it is dropped whole rather than trimmed.
		log.write("y");
		expect(log.truncated).toBe(true);
		expect(statSync(path).size).toBe(LOG_CAP);
		log.write("z".repeat(1_000));
		expect(statSync(path).size).toBe(LOG_CAP);
		log.close();
	});

	test("a log that cannot be opened answers no path and swallows what is written", () => {
		// A regular file where the run-log directory has to go: the mkdir fails, and the open
		// behind it shares that one catch.
		const blocked = join(temps.track(tempDir("subagent-log-")), "not-a-dir");
		writeFileSync(blocked, "");
		const log = openRunLog(blocked, "run");
		expect(log.path).toBeUndefined();
		expect(log.truncated).toBe(false);
		expect(() => {
			log.write("dropped");
			log.close();
			log.close();
		}).not.toThrow();
	});

	test("a real run's file holds the whole stream while its record keeps an excerpt", async () => {
		const { dir, restore } = useAgentDir("subagent-log-agent-");
		temps.track(dir);
		try {
			const longText = `the tail: ${"z".repeat(2_000)}`;
			const first = JSON.stringify({ type: "message_end", message: assistantMessage("first line") });
			const second = JSON.stringify({ type: "message_end", message: assistantMessage(longText) });
			// No real `pi` starts: the seam scripts the child's whole stream, then closes it.
			const { spawn } = makeFakeSpawn((child) => {
				child.line(first);
				child.line(second);
				child.emitStderr(HUGE_STDERR);
				child.close(0);
			});

			const result = await runSingleAgent(options({ spawn }));
			const path = result.logPath;
			if (!path) throw new Error("the run wrote no log");
			expect(path.startsWith(runLogDir(dir))).toBe(true);
			expect(result.logTruncated).toBe(false);
			const written = readFileSync(path, "utf-8");
			expect(written).toContain(`${first}\n`);
			expect(written).toContain(`${second}\n`);
			expect(written).toContain("[stderr] npm ERR! build failed");
			// The file is the stream; the record beside it is bounded, which is the whole point.
			expect(statSync(path).size).toBeGreaterThan(HUGE_STDERR.length);
			expect(Buffer.byteLength(toRecord(result).stderrExcerpt, "utf8")).toBeLessThan(RECORD_STDERR_CAP + NOTICE_SLACK);
		} finally {
			restore();
		}
	});
});
