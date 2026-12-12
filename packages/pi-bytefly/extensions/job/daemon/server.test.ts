import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { jobFacts } from "../../../../../test/helpers/fixtures/job.ts";
import {
	asRecord,
	connectTo,
	createDaemonFixture,
	eventOf,
	okReply,
	refusalSentence,
	seedSettled,
} from "../../../../../test/helpers/fixtures/job-daemon.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { settle, waitFor } from "../../../../../test/helpers/process.ts";
import { SOCKET_PATH_LIMIT, jobdPidPath, jobdSocketPath } from "../paths.ts";
import { PROTOCOL_VERSION } from "../protocol.ts";
import type { LogsResult } from "./logs.ts";
import { DAEMON_LIMITS, type Daemon, createDaemon } from "./server.ts";

const temps = makeTempTracker();
const fixture = createDaemonFixture(temps);
const harness = fixture.harness;
/** The one daemon a case builds itself, when the seams it needs are narrower than the harness. */
const own: Daemon[] = [];
afterEach(async () => {
	await fixture.closeAll();
	for (const daemon of own.splice(0)) await daemon.close();
	temps.flush();
});

describe("job daemon", () => {
	test("the address is the store's own while it fits, and the pid file names it", async () => {
		const h = await harness();
		expect(h.daemon.socketPath).toBe(jobdSocketPath(h.dir));
		expect(h.daemon.pidPath).toBe(jobdPidPath(h.dir));
		expect(existsSync(h.daemon.socketPath)).toBe(true);
		const pid = JSON.parse(readFileSync(h.daemon.pidPath, "utf-8")) as Record<string, unknown>;
		expect(pid).toMatchObject({
			pid: process.pid,
			proto: PROTOCOL_VERSION,
			version: "test",
			socket: h.daemon.socketPath,
		});
		await h.daemon.close();
		expect(existsSync(h.daemon.socketPath)).toBe(false);
		expect(existsSync(h.daemon.pidPath)).toBe(false);
	});

	test("a store too deep for a unix socket binds under the temp directory, and Windows pipes by hash", () => {
		const deep = `/${"x".repeat(120)}/jobs`;
		// The fallback is a unix socket's answer, so the platform is named: on a Windows host the function
		// answers with a pipe name and there is no length left to test.
		const fallback = jobdSocketPath(deep, "linux");
		expect(fallback.startsWith(tmpdir())).toBe(true);
		expect(Buffer.byteLength(fallback)).toBeLessThanOrEqual(SOCKET_PATH_LIMIT);
		expect(jobdSocketPath("C:/repo/jobs", "win32").startsWith(String.raw`\\.\pipe\pi-jobs-`)).toBe(true);
	});

	test("subscribing replays the settled jobs this session has not been told about", async () => {
		const h = await harness();
		const settled = await seedSettled(h.store);
		const told = await seedSettled(h.store, { startedAt: 20 });
		await h.store.markReported(told, "session-a");
		const running = await h.store.reserve();
		await h.store.writeMeta(jobFacts({ id: running, startedAt: 30 }));

		const client = await h.client();
		client.send({ v: PROTOCOL_VERSION, seq: 1, op: "subscribe", sessionId: "session-a" });
		expect(okReply(await client.next())).toEqual({ sessionId: "session-a" });
		const replay = eventOf(await client.next());
		expect(replay.event).toBe("replay");
		if (replay.event !== "replay") return;
		expect(replay.jobs.map((job) => job.id)).toEqual([settled]);
	});

	test("a start answers with the row, and the child's close pushes the row and the outcome", async () => {
		const h = await harness();
		const client = await h.client();
		client.send({ v: PROTOCOL_VERSION, seq: 1, op: "subscribe", sessionId: "session-a" });
		await client.next();
		await client.next();

		client.send({ v: PROTOCOL_VERSION, seq: 2, op: "start", command: "bun test", cwd: "/repo" });
		const started = asRecord(okReply(await client.next()));
		expect(started).toMatchObject({ id: "j1", status: "running", command: "bun test", sessionId: "session-a" });
		expect(started.pid).toBe(h.children[0]?.pid ?? NaN);

		h.children[0]?.close(0);
		const row = eventOf(await client.next());
		expect(row.event).toBe("row");
		if (row.event !== "row") return;
		expect(row.job).toMatchObject({ id: "j1", status: "exited", exitCode: 0 });
		// The delivery follows the row, and only this session is addressed.
		expect(eventOf(await client.next()).event).toBe("outcome");
		const stored = await h.store.read("j1");
		expect(stored?.exit).toMatchObject({ status: "exited", code: 0 });
	});

	test("a start past maxRunning is refused with a sentence and spawns nothing", async () => {
		const h = await harness({ maxRunning: 1 });
		const client = await h.client();
		client.send({ v: PROTOCOL_VERSION, seq: 1, op: "subscribe", sessionId: "session-a" });
		await client.next();
		await client.next();
		client.send({ v: PROTOCOL_VERSION, seq: 2, op: "start", command: "sleep 99" });
		okReply(await client.next());
		client.send({ v: PROTOCOL_VERSION, seq: 3, op: "start", command: "sleep 98" });
		const refusal = refusalSentence(await client.next());
		expect(refusal).toContain("already runs 1 jobs");
		expect(h.children).toHaveLength(1);
	});

	test("a second connection reads the table the first session wrote to", async () => {
		const h = await harness();
		const first = await h.client();
		first.send({ v: PROTOCOL_VERSION, seq: 1, op: "subscribe", sessionId: "session-a" });
		await first.next();
		await first.next();
		first.send({ v: PROTOCOL_VERSION, seq: 2, op: "start", command: "sleep 99" });
		okReply(await first.next());

		const second = await h.client();
		second.send({ v: PROTOCOL_VERSION, seq: 1, op: "subscribe", sessionId: "session-b" });
		await second.next();
		await second.next();
		second.send({ v: PROTOCOL_VERSION, seq: 2, op: "list" });
		const rows = okReply(await second.next());
		expect(rows).toHaveLength(1);
		expect(asRecord(Array.isArray(rows) ? rows[0] : undefined)).toMatchObject({
			id: "j1",
			sessionId: "session-a",
			status: "running",
		});
	});

	test("a disconnect signals the jobs it did not ask to keep, and settles them killed", async () => {
		const h = await harness();
		const client = await h.client();
		client.send({ v: PROTOCOL_VERSION, seq: 1, op: "subscribe", sessionId: "session-a" });
		await client.next();
		await client.next();
		client.send({ v: PROTOCOL_VERSION, seq: 2, op: "start", command: "sleep 99", detached: false });
		okReply(await client.next());
		client.send({ v: PROTOCOL_VERSION, seq: 3, op: "start", command: "sleep 98", detached: true });
		okReply(await client.next());

		client.close();
		const kept = h.children[1]?.pid ?? NaN;
		await waitFor(() => h.signals.some((sent) => sent.signal === "SIGTERM"));
		expect(h.signals.filter((sent) => sent.pid === kept)).toEqual([]);
		h.children[0]?.close(null, "SIGTERM");
		await waitFor(async () => (await h.store.read("j1"))?.exit?.status === "killed");
		expect((await h.store.read("j2"))?.exit).toBeNull();
	});

	test("a kill signals a running job, and a cleared job is gone from the table", async () => {
		const h = await harness({}, () => false);
		const client = await h.client();
		client.send({ v: PROTOCOL_VERSION, seq: 1, op: "subscribe", sessionId: "session-a" });
		await client.next();
		await client.next();
		client.send({ v: PROTOCOL_VERSION, seq: 2, op: "start", command: "sleep 99" });
		okReply(await client.next());
		const pid = h.children[0]?.pid ?? NaN;

		client.send({ v: PROTOCOL_VERSION, seq: 3, op: "kill", id: "j1", signal: "SIGTERM" });
		okReply(await client.next());
		expect(h.signals).toEqual([{ pid, signal: "SIGTERM", force: false }]);

		h.children[0]?.close(null, "SIGTERM");
		await client.next();
		await client.next();
		client.send({ v: PROTOCOL_VERSION, seq: 4, op: "kill", id: "j1" });
		expect(refusalSentence(await client.next())).toContain("nothing to kill");

		client.send({ v: PROTOCOL_VERSION, seq: 5, op: "clear", id: "j1" });
		expect(okReply(await client.next())).toEqual({ cleared: 1 });
		client.send({ v: PROTOCOL_VERSION, seq: 6, op: "status", id: "j1" });
		expect(refusalSentence(await client.next())).toContain("no job j1");

		await h.store.writeMeta(jobFacts({ id: "j2", pid: 4242, startToken: "old" }));
		client.send({ v: PROTOCOL_VERSION, seq: 7, op: "kill", id: "j2" });
		expect(eventOf(await client.next()).event).toBe("row");
		expect(eventOf(await client.next()).event).toBe("outcome");
		expect(asRecord(okReply(await client.next())).job).toMatchObject({ id: "j2", status: "unknown", exitCode: null });
		await h.store.writeMeta(jobFacts({ id: "j3", pid: 4243, startToken: "old" }));
		client.send({ v: PROTOCOL_VERSION, seq: 8, op: "clear", id: "j3" });
		expect(eventOf(await client.next()).event).toBe("row");
		expect(eventOf(await client.next()).event).toBe("outcome");
		expect(okReply(await client.next())).toEqual({ cleared: 1 });
		expect(h.signals).toHaveLength(1);
	});

	test("a frame from another protocol version is refused once and the connection closes", async () => {
		const h = await harness();
		const client = await h.client();
		client.raw(`${JSON.stringify({ v: 1, seq: 1, op: "list" })}\n`);
		const refusal = refusalSentence(await client.next());
		expect(refusal).toContain("protocol version 2");
		await client.closed;
	});

	test("a logs request answers the tail and the window a trim keeps", async () => {
		const h = await harness();
		const client = await h.client();
		client.send({ v: PROTOCOL_VERSION, seq: 1, op: "subscribe", sessionId: "session-a" });
		await client.next();
		await client.next();
		client.send({ v: PROTOCOL_VERSION, seq: 2, op: "start", command: "sleep 99" });
		okReply(await client.next());
		client.send({ v: PROTOCOL_VERSION, seq: 3, op: "logs", id: "j1", lines: 5 });
		const logged = asRecord(okReply(await client.next())) as unknown as LogsResult;
		expect(logged.lines).toEqual([]);
		expect(logged.window).toBe(Math.floor(DAEMON_LIMITS.maxLogBytes / 2));
	});

	test("a send writes to a stdin job and answers sent and closed, and eof ends the pipe", async () => {
		const h = await harness();
		const client = await h.client();
		client.send({ v: PROTOCOL_VERSION, seq: 1, op: "subscribe", sessionId: "session-a" });
		await client.next();
		await client.next();
		client.send({ v: PROTOCOL_VERSION, seq: 2, op: "start", command: "cat", stdin: true });
		okReply(await client.next());

		client.send({ v: PROTOCOL_VERSION, seq: 3, op: "send", id: "j1", input: "hello" });
		expect(asRecord(okReply(await client.next()))).toMatchObject({ sent: 5, closed: false });
		expect(h.children[0]?.stdinSink?.writes).toEqual(["hello\n"]);

		client.send({ v: PROTOCOL_VERSION, seq: 4, op: "send", id: "j1", input: "bye", eof: true });
		expect(asRecord(okReply(await client.next()))).toMatchObject({ sent: 3, closed: true });
		expect(h.children[0]?.stdinSink?.writes).toEqual(["hello\n", "bye\n"]);
		expect(h.children[0]?.stdinSink?.ended).toBe(true);

		client.send({ v: PROTOCOL_VERSION, seq: 5, op: "send", id: "j1", input: "again" });
		expect(refusalSentence(await client.next())).toContain("closed its stdin");
	});

	test("a job started without stdin refuses a send with a sentence", async () => {
		const h = await harness();
		const client = await h.client();
		client.send({ v: PROTOCOL_VERSION, seq: 1, op: "subscribe", sessionId: "session-a" });
		await client.next();
		await client.next();
		client.send({ v: PROTOCOL_VERSION, seq: 2, op: "start", command: "sleep 99" });
		okReply(await client.next());

		client.send({ v: PROTOCOL_VERSION, seq: 3, op: "send", id: "j1", input: "hello" });
		expect(refusalSentence(await client.next())).toContain("job j1 has no stdin pipe");
	});

	test("the idle timer is armed while nothing runs, and a connection clears it", async () => {
		const dir = temps.track(tempDir("pi-jobs-idle-"));
		const arms: Array<{ run: () => void; cancelled: boolean }> = [];
		let idle = 0;
		const daemon = createDaemon({
			dir,
			version: "test",
			onIdle: () => {
				idle++;
			},
			seams: {
				arm: (_ms, run) => {
					const record = { run, cancelled: false };
					arms.push(record);
					return () => {
						record.cancelled = true;
					};
				},
			},
		});
		own.push(daemon);
		await daemon.listen();
		expect(arms).toHaveLength(1);
		const client = await connectTo(daemon.socketPath);
		// The cancel happens on the server's accept, and a client's connect completing is not the same
		// turn on every platform: a named pipe hands the instance over before the server's callback runs.
		await waitFor(() => arms[0]?.cancelled === true);
		client.close();
		await waitFor(() => arms.length === 2);
		await settle();
		arms[1]?.run();
		expect(idle).toBe(1);
	});
});
