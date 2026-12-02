import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { makeClock } from "../../../test/helpers/clock.ts";
import { tempDir } from "../../../test/helpers/env.ts";
import { jobFacts } from "../../../test/helpers/fixtures/job.ts";
import { makeTempTracker } from "../../../test/helpers/git.ts";
import { type JobChild, makeJobSpawn, settle, waitFor } from "../../../test/helpers/process.ts";
import { SOCKET_PATH_LIMIT, jobdPidPath, jobdSocketPath } from "../paths.ts";
import {
	PROTOCOL_VERSION,
	type DecodedFrame,
	type JobEvent,
	type JobFrame,
	type JobReply,
	createFrameReader,
	decodeFrame,
	encodeFrame,
} from "../protocol.ts";
import { createRecords, type JobFacts, type JobRecords } from "./records.ts";
import { DAEMON_LIMITS, createDaemon, type Daemon, type DaemonLimits, type LogsResult } from "./server.ts";

const temps = makeTempTracker();
const daemons: Daemon[] = [];
afterEach(async () => {
	for (const daemon of daemons.splice(0)) await daemon.close();
	temps.flush();
});

/** One connected client: what it sent, and the frames it has not read yet. */
interface Client {
	send(frame: JobFrame): void;
	/** A line written verbatim, for a frame this build's types refuse. */
	raw(line: string): void;
	next(): Promise<DecodedFrame>;
	/** Resolves once the daemon has closed the connection. */
	closed: Promise<void>;
	close(): void;
}

function connectTo(path: string): Promise<Client> {
	return new Promise((resolve, reject) => {
		const socket: Socket = connect(path);
		const reader = createFrameReader();
		const frames: DecodedFrame[] = [];
		let open = false;
		const shut = new Promise<void>((resolveShut) => {
			socket.on("close", () => resolveShut());
		});
		socket.setEncoding("utf8");
		socket.on("data", (chunk: string) => {
			for (const line of reader.push(chunk)) frames.push(decodeFrame(line));
		});
		socket.on("error", (error) => {
			if (!open) reject(error);
		});
		socket.on("connect", () => {
			open = true;
			resolve({
				send: (frame) => socket.write(encodeFrame(frame)),
				raw: (line) => socket.write(line),
				next: async () => {
					await waitFor(() => frames.length > 0);
					const frame = frames.shift();
					if (frame === undefined) throw new Error("the daemon sent no frame");
					return frame;
				},
				closed: shut,
				close: () => socket.destroy(),
			});
		});
	});
}

function replyOf(frame: DecodedFrame): JobReply {
	if (frame.kind !== "reply") throw new Error(`expected a reply, got ${frame.kind}`);
	return frame.reply;
}

function eventOf(frame: DecodedFrame): JobEvent {
	if (frame.kind !== "event") throw new Error(`expected an event, got ${frame.kind}`);
	return frame.event;
}

function okReply(frame: DecodedFrame): unknown {
	const reply = replyOf(frame);
	if (!reply.ok) throw new Error(`expected a result, got the refusal: ${reply.refusal}`);
	return reply.result;
}

function asRecord(result: unknown): Record<string, unknown> {
	if (typeof result !== "object" || result === null) throw new Error("expected a row");
	return result as Record<string, unknown>;
}

function refusalOf(frame: DecodedFrame): string {
	const reply = replyOf(frame);
	if (reply.ok) throw new Error("expected a refusal, got a result");
	return reply.refusal;
}

interface Harness {
	dir: string;
	store: JobRecords;
	daemon: Daemon;
	children: JobChild[];
	/** Every tree signal the daemon asked for, instead of one reaching a real process group. */
	signals: Array<{ pid: number; signal: NodeJS.Signals; force: boolean }>;
	client(): Promise<Client>;
}

async function harness(limits: Partial<DaemonLimits> = {}, alive?: () => boolean): Promise<Harness> {
	const dir = temps.track(tempDir("pi-jobs-server-"));
	const { spawn, children } = makeJobSpawn();
	const clock = makeClock(1000);
	const signals: Array<{ pid: number; signal: NodeJS.Signals; force: boolean }> = [];
	const daemon = createDaemon({
		dir,
		version: "test",
		limits: { ...DAEMON_LIMITS, ...limits },
		seams: {
			spawn,
			killTree: (pid, signal, force) => {
				signals.push({ pid, signal, force: force === true });
			},
			now: clock.now,
			startToken: () => "token",
			env: {},
			cwd: () => "/repo",
			...(alive === undefined ? {} : { alive }),
		},
	});
	daemons.push(daemon);
	await daemon.listen();
	return {
		dir,
		store: createRecords(dir),
		daemon,
		children,
		signals,
		client: () => connectTo(daemon.socketPath),
	};
}

/** A settled job written straight to the store, as a daemon that has since left would leave it. */
async function seedSettled(store: JobRecords, overrides: Partial<JobFacts> = {}): Promise<string> {
	const id = await store.reserve();
	await store.writeMeta(jobFacts({ ...overrides, id }));
	await store.settle(id, { status: "exited", code: 0, signal: null, finishedAt: 20 });
	return id;
}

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
		const fallback = jobdSocketPath(deep);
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

	test("a start answers with the row, and the child's close pushes settled", async () => {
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
		const settledFrame = eventOf(await client.next());
		expect(settledFrame.event).toBe("settled");
		if (settledFrame.event !== "settled") return;
		expect(settledFrame.job).toMatchObject({ id: "j1", status: "exited", exitCode: 0 });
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
		const refusal = refusalOf(await client.next());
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
		client.send({ v: PROTOCOL_VERSION, seq: 4, op: "kill", id: "j1" });
		expect(refusalOf(await client.next())).toContain("nothing to kill");

		client.send({ v: PROTOCOL_VERSION, seq: 5, op: "clear", id: "j1" });
		expect(okReply(await client.next())).toEqual({ cleared: 1 });
		client.send({ v: PROTOCOL_VERSION, seq: 6, op: "status", id: "j1" });
		expect(refusalOf(await client.next())).toContain("no job j1");

		await h.store.writeMeta(jobFacts({ id: "j2", pid: 4242, startToken: "old" }));
		client.send({ v: PROTOCOL_VERSION, seq: 7, op: "kill", id: "j2" });
		expect(eventOf(await client.next()).event).toBe("settled");
		expect(asRecord(okReply(await client.next())).job).toMatchObject({ id: "j2", status: "unknown", exitCode: null });
		await h.store.writeMeta(jobFacts({ id: "j3", pid: 4243, startToken: "old" }));
		client.send({ v: PROTOCOL_VERSION, seq: 8, op: "clear", id: "j3" });
		expect(eventOf(await client.next()).event).toBe("settled");
		expect(okReply(await client.next())).toEqual({ cleared: 1 });
		expect(h.signals).toHaveLength(1);
	});

	test("a frame from another protocol version is refused once and the connection closes", async () => {
		const h = await harness();
		const client = await h.client();
		client.raw(`${JSON.stringify({ v: 2, seq: 1, op: "list" })}\n`);
		const refusal = refusalOf(await client.next());
		expect(refusal).toContain("protocol version 1");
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
		expect(refusalOf(await client.next())).toContain("closed its stdin");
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
		expect(refusalOf(await client.next())).toContain("job j1 has no stdin pipe");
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
		daemons.push(daemon);
		await daemon.listen();
		expect(arms).toHaveLength(1);
		const client = await connectTo(daemon.socketPath);
		expect(arms[0]?.cancelled).toBe(true);
		client.close();
		await waitFor(() => arms.length === 2);
		await settle();
		arms[1]?.run();
		expect(idle).toBe(1);
	});
});
