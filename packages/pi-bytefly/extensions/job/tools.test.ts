import { afterEach, describe, expect, jest, test } from "bun:test";
import {
	formatCallText,
	formatCompletion,
	formatJobList,
	formatJobOutcomeLine,
	formatJobStatus,
	formatLogs,
	jobOutcome,
	jobRow,
	pendingFailures,
	tailLines,
} from "./format.ts";
import { fakeTheme as theme } from "../../../../test/helpers/fakes.ts";
import { makeFakeJobToolSuite } from "../../../../test/helpers/fixtures/job-runtime.ts";
import { recordOf } from "../../../../test/helpers/fixtures/job.ts";
import { MAX_WAIT_MS } from "./waiters.ts";

const tools = makeFakeJobToolSuite();
afterEach(() => tools.cleanup());

// The tool fixture and the record shape are shared with the transcript suite, so the bodies live in
// one place and these names keep the cases short.
const setup = tools.setup;
const record = recordOf;

describe("job tool", () => {
	test("starts a job and returns its id", async () => {
		const { call } = await setup();
		const result = await call({ action: "start", command: "sleep 1" });
		expect(result.content[0].text).toContain("Started j1");
		expect(result.details.action).toBe("start");
		expect(result.details.job.id).toBe("j1");
	});

	test("lists jobs", async () => {
		const { call } = await setup();
		await call({ action: "start", command: "sleep 1" });
		const result = await call({ action: "list" });
		expect(result.content[0].text).toContain("j1");
		expect(result.details.jobs).toHaveLength(1);
		// The transcript tags rows another session owns, so the call records which
		// session made it.
		expect(typeof result.details.sessionId).toBe("string");
	});

	test("status returns the job", async () => {
		const { call } = await setup();
		await call({ action: "start", command: "sleep 1" });
		const result = await call({ action: "status", id: "j1" });
		expect(result.content[0].text).toContain("running");
		expect(result.details.job.id).toBe("j1");
	});

	test("logs returns the sanitized tail", async () => {
		const { runtime, call } = await setup();
		await call({ action: "start", command: "sleep 1" });
		runtime.write("j1", "\u001b[31mred\u001b[0m\nsecond\n");
		expect(runtime.get("j1")?.lastLine).toBe("second");
		const result = await call({ action: "logs", id: "j1", lines: 5 });
		expect(result.content[0].text).toContain("second");
		expect(result.content[0].text).not.toContain("\u001b");
		// The transcript reads `details.logs`, so it must carry the sanitized tail,
		// not the model-facing header block.
		expect(result.details.logs).toContain("second");
		expect(result.details.logs).not.toContain("output:");
	});

	test("kill signals the process", async () => {
		const { runtime, call } = await setup();
		await call({ action: "start", command: "sleep 1" });
		const result = await call({ action: "kill", id: "j1", signal: "SIGTERM" });
		expect(result.details.signalled).toBe(true);
		expect(result.details.signal).toBe("SIGTERM");
		expect(runtime.kills[0].signal).toBe("SIGTERM");
	});

	test("wait reports a timeout without killing the job", async () => {
		const { runtime, call } = await setup();
		await call({ action: "start", command: "sleep 1" });
		const result = await call({ action: "wait", id: "j1", timeoutMs: 0 });
		expect(result.details.timedOut).toBe(true);
		expect(runtime.get("j1")?.status).toBe("running");
	});

	test("a wait clamped to the cap says so in details, and an uncapped one omits the key", async () => {
		// `waitFor` computes `capped` and its own suite holds that; this is the copy into the tool's
		// result, where `...(capped ? { capped } : {})` either makes the key or drops it.
		const { call } = await setup();
		await call({ action: "start", command: "sleep 1" });
		jest.useFakeTimers();
		try {
			const clamped = call({ action: "wait", id: "j1", timeoutMs: MAX_WAIT_MS + 1 });
			// `execute` awaits the client's ready first; its own `await` and the execute's are two
			// microtasks, so advancing before both would race a timer that does not exist yet.
			await Promise.resolve();
			await Promise.resolve();
			jest.advanceTimersByTime(MAX_WAIT_MS);
			expect((await clamped).details.capped).toEqual({ askedMs: MAX_WAIT_MS + 1, usedMs: MAX_WAIT_MS });

			// Absent, not false: a model reading `capped: false` would think it was told something.
			const plain = call({ action: "wait", id: "j1", timeoutMs: 10 });
			await Promise.resolve();
			await Promise.resolve();
			jest.advanceTimersByTime(10);
			expect("capped" in (await plain).details).toBe(false);
		} finally {
			jest.useRealTimers();
		}
	});

	test("wait reports progress while it blocks", async () => {
		const { tool, ctx } = await setup();
		await tool.execute("t", { action: "start", command: "sleep 1" }, undefined, undefined, ctx);
		const updates: Array<{ content?: Array<{ text?: string }> }> = [];
		await tool.execute(
			"t",
			{ action: "wait", id: "j1", timeoutMs: 0 },
			undefined,
			(update: unknown) => updates.push(update as { content?: Array<{ text?: string }> }),
			ctx,
		);
		expect(updates[0]?.content?.[0]?.text).toContain("Waiting on j1");
	});

	test("clear removes finished jobs", async () => {
		const { runtime, call } = await setup();
		await call({ action: "start", command: "sleep 1" });
		runtime.finish("j1", 0);
		const result = await call({ action: "clear" });
		expect(result.details.cleared).toBe(1);
	});

	test("id actions report an unknown job as an error result", async () => {
		const { call } = await setup();
		for (const params of [
			{ action: "status", id: "j9" },
			{ action: "logs", id: "j9" },
			{ action: "kill", id: "j9" },
			{ action: "wait", id: "j9" },
			{ action: "clear", id: "j9" },
		]) {
			const result = await call(params);
			expect(result.isError, params.action).toBe(true);
			expect(result.content[0].text).toContain('no job "j9"');
		}
	});

	test("clear refuses a running job as an error result", async () => {
		const { call } = await setup();
		await call({ action: "start", command: "sleep 1" });
		const result = await call({ action: "clear", id: "j1" });
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("still running");
	});

	test("rejects an unknown action with an error result", async () => {
		const { call } = await setup();
		const result = await call({ action: "explode" });
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("action must be one of");
	});

	test("forwards wake, detached, and timeoutMs on start", async () => {
		const { runtime, call } = await setup();
		const result = await call({ action: "start", command: "sleep 1", wake: true, detached: true, timeoutMs: 5000 });
		expect(result.details.job.wake).toBe(true);
		expect(result.details.job.detached).toBe(true);
		expect(result.details.job.id).toBe("j1");
		expect(runtime.starts[0].timeoutMs).toBe(5000);
	});

	test("sends input to a job started with stdin", async () => {
		const { runtime, call } = await setup();
		await call({ action: "start", command: "cat", stdin: true });
		const result = await call({ action: "send", id: "j1", input: "hello" });
		expect(result.content[0].text).toContain("Sent 5 characters to j1");
		expect(result.details.action).toBe("send");
		expect(result.details.sent).toBe(5);
		expect(result.details.stdinClosed).toBe(false);
		expect(runtime.writes[0].text).toBe("hello\n");
	});

	test("send reports EOF and refuses a write after it", async () => {
		const { call } = await setup();
		await call({ action: "start", command: "cat", stdin: true });
		const closed = await call({ action: "send", id: "j1", eof: true });
		expect(closed.content[0].text).toBe("Closed j1's stdin.");
		expect(closed.details.stdinClosed).toBe(true);
		const refused = await call({ action: "send", id: "j1", input: "more" });
		expect(refused.isError).toBe(true);
		expect(refused.content[0].text).toContain("closed its stdin");
	});

	test("send without stdin is an error result", async () => {
		const { call } = await setup();
		await call({ action: "start", command: "sleep 1" });
		const result = await call({ action: "send", id: "j1", input: "x" });
		expect(result.isError).toBe(true);
		expect(result.details.error).toContain("was not started with stdin");
	});
});

describe("job format", () => {
	test("formatJobList lists jobs with ids and status", async () => {
		const text = formatJobList([record(), record({ id: "j2", status: "exited", exitCode: 0 })], 5000);
		expect(text).toContain("j1");
		expect(text).toContain("j2");
		expect(text).toMatch(/Jobs \(2\)/);
	});

	test("formatJobList reports no jobs", async () => {
		expect(formatJobList([])).toBe("No jobs.");
	});

	test("formatJobList marks a job another session owns", async () => {
		const entries = [record({ id: "j1", sessionId: "me" }), record({ id: "j9", sessionId: "peer" })];
		const text = formatJobList(entries, 5000, "me");
		const rows = text.split("\n").slice(1);
		expect(rows[0]).not.toContain("another session");
		expect(rows[1]).toContain("(another session)");
	});

	test("formatJobStatus names the session when another owns the job", async () => {
		expect(formatJobStatus(record({ sessionId: "peer" }), 5000, "me")).toContain("session: another session");
		expect(formatJobStatus(record({ sessionId: "me" }), 5000, "me")).not.toContain("another session");
	});

	test("formatCompletion names the status and label", async () => {
		const text = formatCompletion(record({ status: "failed", exitCode: 2, lastLine: "boom" }), 5000);
		expect(text).toContain("failed (exit 2)");
		expect(text).toContain("tests");
		expect(text).toContain("boom");
	});

	test("tailLines keeps only the last N lines", async () => {
		expect(tailLines(["a", "b", "c"], 2)).toEqual(["b", "c"]);
		expect(tailLines(["a"], 0)).toEqual([]);
	});

	test("formatLogs returns a no-output note with the log path", async () => {
		expect(formatLogs(record(), [], 1000).text).toContain("no output yet");
	});

	test("formatLogs truncates long output and points at the full log", async () => {
		const result = formatLogs(record(), ["y".repeat(50), "z".repeat(50)], 20);
		expect(result.truncated).toBe(true);
		expect(result.text).toContain("/tmp/j1.log");
	});

	test("pendingFailures lists only unseen failures", async () => {
		const entries = [
			record({ id: "a", status: "failed", seen: false }),
			record({ id: "b", status: "failed", seen: true }),
			record({ id: "c", status: "exited", seen: false }),
		];
		expect(pendingFailures(entries).map((entry) => entry.id)).toEqual(["a"]);
	});

	test("formatJobList marks a held job, and says whose outcome nobody was told", async () => {
		const entries = [record({ id: "j1", sessionId: "peer", status: "exited", exitCode: 0, held: true })];
		const text = formatJobList(entries, 5000, "me");
		expect(text).toContain("(another session)");
		expect(text).toContain("(held)");
		// A live owner's row is not held: only the daemon's fact makes it so.
		expect(formatJobList([record({ id: "j2", sessionId: "peer" })], 5000, "me")).not.toContain("(held)");
	});

	test("formatJobStatus names the claim that takes a held job", async () => {
		const text = formatJobStatus(record({ sessionId: "peer", held: true }), 5000, "me");
		expect(text).toContain("held:");
		expect(text).toContain("/jobs claim <id>");
		expect(formatJobStatus(record({ sessionId: "peer", held: false }), 5000, "me")).not.toContain("held:");
	});

	test("jobRow tags a held row where a peer's says peer, and the tag survives a narrow width", () => {
		const settled = { status: "exited" as const, finishedAt: 2000 };
		expect(jobRow(record({ ...settled, held: true }), theme, 80, { me: "me" })).toContain("held");
		expect(jobRow(record(settled), theme, 80, { me: "me" })).toContain("peer");
		expect(jobRow(record({ ...settled, held: true }), theme, 40, { me: "me" })).toContain("held");
	});

	test("pendingFailures counts only this session's failures when an id is given", async () => {
		const entries = [
			record({ id: "mine", status: "failed", seen: false, sessionId: "me" }),
			record({ id: "peer", status: "failed", seen: false, sessionId: "peer" }),
		];
		expect(pendingFailures(entries, "me").map((entry) => entry.id)).toEqual(["mine"]);
	});

	test("formatLogs states the trim window the daemon kept", async () => {
		const text = formatLogs(record(), ["done"], 1000, 4096).text;
		expect(text).toContain("4096 bytes");
		expect(formatLogs(record(), ["done"], 1000).text).not.toContain("bytes of a trimmed log");
	});

	test("jobOutcome names pid, exit code, and signal", async () => {
		expect(jobOutcome(record({ status: "running", pid: 42 }))).toBe("pid 42");
		expect(jobOutcome(record({ status: "exited", exitCode: 0 }))).toBe("exit 0");
		expect(jobOutcome(record({ status: "failed", exitCode: 2 }))).toBe("exit 2");
		expect(jobOutcome(record({ status: "killed", signal: "SIGKILL" }))).toBe("SIGKILL");
		expect(jobOutcome(record({ status: "unknown" }))).toBe("—");
	});

	test("formatJobOutcomeLine summarizes each status", async () => {
		expect(formatJobOutcomeLine(record({ status: "running", pid: 1234 }), theme, 4200)).toBe(
			"▸ j1 tests · pid 1234 · 3.2s",
		);
		// `seen: true` is a job this session was already told about, so its line is its outcome alone.
		expect(
			formatJobOutcomeLine(
				record({ status: "exited", exitCode: 0, pid: null, seen: true, finishedAt: 3000 }),
				theme,
				3000,
			),
		).toBe("✓ j1 tests · exit 0 · 2.0s");
		expect(
			formatJobOutcomeLine(
				record({ status: "failed", exitCode: 1, pid: null, seen: true, finishedAt: 3000 }),
				theme,
				3000,
			),
		).toBe("✗ j1 tests · exit 1 · 2.0s");
		expect(
			formatJobOutcomeLine(
				record({ status: "killed", signal: "SIGTERM", pid: null, seen: true, finishedAt: 3000 }),
				theme,
				3000,
			),
		).toBe("⊝ j1 tests · SIGTERM · 2.0s");
		// An outcome no turn was told about says so, exactly as the row's tag does.
		expect(
			formatJobOutcomeLine(record({ status: "exited", exitCode: 0, pid: null, finishedAt: 3000 }), theme, 3000, "s1"),
		).toBe("✓ j1 tests · exit 0 · 2.0s · unreported");
	});

	test("formatCallText previews a start command", async () => {
		expect(formatCallText("start", { command: "bun test" })).toBe("start → bun test");
	});

	test("formatCallText hands a long command over whole, for the renderer to fit", async () => {
		// A preview clipped at a fixed width spent a budget the reader never chose and lost the tail,
		// where a pipe or a flag is; the call line fits the terminal it is drawn at instead.
		const command = `cd /repo && bun run check 2>&1 | tail -40`;
		expect(formatCallText("start", { command })).toBe(`start → ${command}`);
		expect(formatCallText("start", { command })).not.toContain("…");
		expect(formatCallText("send", { id: "j3", input: "x".repeat(80) })).toBe(`send j3 → ${"x".repeat(80)}`);
	});

	test("formatCallText names the target for status/logs/kill/wait", async () => {
		expect(formatCallText("kill", { id: "j3" })).toBe("kill j3");
		expect(formatCallText("wait", { id: "j3" })).toBe("wait j3");
	});

	test("formatCallText previews the input a send writes, and its EOF", async () => {
		expect(formatCallText("send", { id: "j3", input: "hello" })).toBe("send j3 → hello");
		expect(formatCallText("send", { id: "j3", input: "hello", eof: true })).toBe("send j3 → hello + EOF");
		expect(formatCallText("send", { id: "j3", eof: true })).toBe("send j3 → EOF");
	});

	test("formatCallText collapses a multi-line send input to one sanitized line", async () => {
		expect(formatCallText("send", { id: "j3", input: "one\ntwo\u001b[31m" })).toBe("send j3 → one two");
	});

	test("formatCallText keeps a wide-character command whole, and the call line fits it by column", async () => {
		// The clip moved to the renderer, so the subject is the command: a wide command is no longer
		// half-drawn here, and the call line is what spends the terminal's columns.
		const command = "界".repeat(40);
		expect(formatCallText("start", { command })).toBe(`start → ${command}`);
	});
});

describe("job tool: a stray field", () => {
	test("refuses a field the action never reads, naming the action that takes it", async () => {
		const { call } = await setup();
		const refused = await call({ action: "list", command: "sleep 1" });
		expect(refused.isError).toBe(true);
		expect(refused.content[0]?.text).toContain("list does not act on command: `start` takes it");
	});

	test("does not refuse a field the caller left out", async () => {
		const { call } = await setup();
		const started = await call({ action: "start", command: "sleep 1", id: undefined });
		expect(started.isError).toBeUndefined();
	});
});
