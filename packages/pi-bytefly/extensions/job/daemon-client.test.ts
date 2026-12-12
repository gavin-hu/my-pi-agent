/**
 * The client against a stub daemon on a real socket: a replay into the cache, a row waking a wait and
 * an outcome telling the completion listener, a refusal as the sentence the caller sees, a dropped
 * connection re-registering the lease, and a shutdown that closes the socket without asking for
 * anything.
 *
 * The stub speaks `protocol.ts` the way `daemon/server.ts` does — an answer under the request's seq, a
 * replay after a subscribe, a row to every subscriber and an outcome to the addressed one — so the
 * cases read the wire rather than a hand-written sequence of strings.
 */

import { existsSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "bun:test";
import { makeCtx, jobRecord } from "../../../../test/helpers/fixtures/job.ts";
import { tempDir } from "../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { waitFor } from "../../../../test/helpers/process.ts";
import { DEFAULT_CONFIG, type JobsConfig } from "./config.ts";
import { createJobsClient } from "./daemon.ts";
import type { DaemonChild } from "./launch.ts";
import type { JobRecord } from "./types.ts";
import { jobdSocketPath } from "./paths.ts";
import {
	PROTOCOL_VERSION,
	type JobEvent,
	type JobFrame,
	type JobRequest,
	createFrameReader,
	decodeFrame,
	encodeFrame,
} from "./protocol.ts";

const temps = makeTempTracker();
const stubs: Stub[] = [];
afterEach(async () => {
	for (const stub of stubs.splice(0)) await stub.stop();
	temps.flush();
});

interface StubOptions {
	/** The jobs a `list` answers with. */
	jobs?: JobRecord[];
	/** The jobs a `subscribe` replays, which the daemon sends as this session's unreported ones. */
	replay?: JobRecord[];
	/** The row a `claim` answers with; defaults to the first listed job under this session. */
	claim?: JobRecord;
	/** When set, every request is refused with this sentence. */
	refuse?: string;
	/** What a `logs` request answers with; the last line, `more`, and the trim window. */
	logs?: { lines: string[]; more?: boolean; window?: number };
}

interface Stub {
	dir: string;
	requests: JobRequest[];
	subscribes(): number;
	connections(): number;
	push(event: JobEvent): void;
	/** Close every live connection, as a daemon that left would. */
	drop(): void;
	stop(): Promise<void>;
}

/** A daemon stand-in on this store's own address, answering from the shapes above. */
async function startStub(options: StubOptions = {}): Promise<Stub> {
	const dir = temps.track(tempDir("pi-job-client-"));
	const jobs = options.jobs ?? [];
	const requests: JobRequest[] = [];
	const live = new Set<Socket>();
	const server: Server = createServer((socket) => {
		live.add(socket);
		const reader = createFrameReader();
		socket.setEncoding("utf8");
		socket.on("error", () => {});
		socket.on("close", () => live.delete(socket));
		socket.on("data", (chunk: string) => {
			for (const line of reader.push(chunk)) answer(socket, decodeFrame(line));
		});
	});

	const say = (socket: Socket, frame: JobFrame): void => {
		if (!socket.destroyed) socket.write(encodeFrame(frame));
	};

	const answer = (socket: Socket, decoded: ReturnType<typeof decodeFrame>): void => {
		if (decoded.kind !== "request") return;
		const request = decoded.request;
		requests.push(request);
		const reply = (result: unknown): void => say(socket, { v: PROTOCOL_VERSION, seq: request.seq, ok: true, result });
		if (options.refuse !== undefined) {
			say(socket, { v: PROTOCOL_VERSION, seq: request.seq, ok: false, refusal: options.refuse });
			return;
		}
		switch (request.op) {
			case "subscribe":
				reply({ sessionId: request.sessionId });
				// A v2 replay is addressed: only the rows this session is owed, never a peer's.
				say(socket, {
					v: PROTOCOL_VERSION,
					event: "replay",
					jobs: (options.replay ?? []).filter((job) => job.sessionId === request.sessionId),
				});
				return;
			case "list":
				reply(jobs);
				return;
			case "claim":
				reply({ job: options.claim ?? { ...(jobs[0] ?? jobRecord()), id: request.id, sessionId: "s1" } });
				return;
			case "logs": {
				const log = options.logs ?? { lines: [] };
				reply({ job: jobs[0], lines: log.lines, more: log.more ?? false, window: log.window ?? 0 });
				return;
			}
			default:
				reply({});
		}
	};

	await new Promise<void>((resolve) => server.listen(jobdSocketPath(dir), () => resolve()));
	const stub: Stub = {
		dir,
		requests,
		subscribes: () => requests.filter((request) => request.op === "subscribe").length,
		connections: () => live.size,
		push: (event) => {
			for (const socket of live) say(socket, event);
		},
		drop: () => {
			for (const socket of live) socket.destroy();
		},
		stop: async () => {
			for (const socket of live) socket.destroy();
			await new Promise<void>((resolve) => server.close(() => resolve()));
		},
	};
	stubs.push(stub);
	return stub;
}

/** A client over one stub's store, acting for `s1` as the fixture context does. */
function clientFor(dir: string) {
	return createJobsClient({ config: { ...DEFAULT_CONFIG, registryDir: dir } satisfies JobsConfig, sessionId: "s1" });
}

interface FakeDaemon extends DaemonChild {
	/** Report a start failure as a spawn does: on the listener, once the client has attached it. */
	report(error: Error): void;
}

/** A daemon that never runs, so a suite can prove what the client did before it asked for one. */
function fakeDaemon(): FakeDaemon {
	let listener: ((error: Error) => void) | undefined;
	return {
		unref: () => {},
		on: (_event, next) => {
			listener = next;
			return undefined;
		},
		report: (error) => {
			queueMicrotask(() => {
				if (listener === undefined) throw new Error("the client never listened for a spawn error");
				listener(error);
			});
		},
	};
}

describe("the job client", () => {
	test("a subscribe replay fills the cache, and list returns it", async () => {
		const stub = await startStub({ replay: [jobRecord({ sessionId: "s1" })] });
		const client = clientFor(stub.dir);
		await client.load(makeCtx({ cwd: stub.dir }).ctx);

		expect(client.list().map((job) => job.id)).toEqual(["j1"]);
		expect(client.pendingCompletions().map((job) => job.id)).toEqual(["j1"]);
		expect(client.get("j1")?.sessionId).toBe("s1");
		expect(client.runningCount()).toBe(1);
		await client.shutdown();
	});

	test("a row resolves a wait, and an outcome tells the completion listener", async () => {
		const stub = await startStub({ jobs: [jobRecord({ sessionId: "s1" })] });
		const client = clientFor(stub.dir);
		const completions: string[] = [];
		client.onComplete = (job) => completions.push(job.id);
		await client.load(makeCtx({ cwd: stub.dir }).ctx);

		const waiting = client.wait("j1", 5_000, undefined);
		const ended = jobRecord({ sessionId: "s1", status: "exited", exitCode: 0, finishedAt: 20 });
		stub.push({ v: PROTOCOL_VERSION, event: "row", job: ended });
		stub.push({ v: PROTOCOL_VERSION, event: "outcome", job: ended });
		const result = await waiting;

		expect(result?.job.status).toBe("exited");
		expect(result?.job.exitCode).toBe(0);
		expect(result?.timedOut).toBe(false);
		expect(completions).toEqual(["j1"]);
		await client.shutdown();
	});

	test("another session's row is a cache update, and its outcome is not this session's", async () => {
		const stub = await startStub({ jobs: [jobRecord({ sessionId: "s9" })] });
		const client = clientFor(stub.dir);
		const completions: string[] = [];
		client.onComplete = (job) => completions.push(job.id);
		await client.load(makeCtx({ cwd: stub.dir }).ctx);

		const waiting = client.wait("j1", 5_000, undefined);
		const foreign = jobRecord({ sessionId: "s9", status: "exited", exitCode: 0, finishedAt: 20, held: true });
		stub.push({ v: PROTOCOL_VERSION, event: "row", job: foreign });
		stub.push({ v: PROTOCOL_VERSION, event: "outcome", job: foreign });
		const result = await waiting;

		// A read still ends on the row; the delivery, the wake, and the pending line do not happen.
		expect(result?.job.status).toBe("exited");
		expect(completions).toEqual([]);
		expect(client.pendingCompletions()).toEqual([]);
		expect(client.get("j1")?.held).toBe(true);
		await client.shutdown();
	});

	test("a replay naming another session is not this session's to deliver", async () => {
		const foreign = jobRecord({ sessionId: "s9", status: "exited", finishedAt: 20 });
		const stub = await startStub({ jobs: [foreign], replay: [foreign] });
		const client = clientFor(stub.dir);
		await client.load(makeCtx({ cwd: stub.dir }).ctx);

		expect(client.pendingCompletions()).toEqual([]);
		expect(client.get("j1")?.sessionId).toBe("s9");
		await client.shutdown();
	});

	test("a new session in the same process is owed nothing the old one was", async () => {
		const stub = await startStub({
			jobs: [jobRecord({ sessionId: "s1" })],
			replay: [jobRecord({ sessionId: "s1" })],
		});
		const client = createJobsClient({ config: { ...DEFAULT_CONFIG, registryDir: stub.dir } satisfies JobsConfig });
		await client.load(makeCtx({ cwd: stub.dir, sessionId: "s1" }).ctx);
		expect(client.pendingCompletions().map((job) => job.id)).toEqual(["j1"]);

		// `/new` keeps this process and the socket; only the address changes, and the old
		// session's owed outcome must not be reported in the new one's first turn.
		await client.load(makeCtx({ cwd: stub.dir, sessionId: "s2" }).ctx);
		expect(client.pendingCompletions()).toEqual([]);
		await client.shutdown();
	});

	test("a claim crosses the wire, and the row it answers is not owed again", async () => {
		const stub = await startStub({ replay: [jobRecord({ sessionId: "s1" })] });
		const client = clientFor(stub.dir);
		await client.load(makeCtx({ cwd: stub.dir }).ctx);
		expect(client.pendingCompletions().map((job) => job.id)).toEqual(["j1"]);

		const result = await client.claim("j1");

		expect(result.job?.id).toBe("j1");
		expect(stub.requests.some((request) => request.op === "claim")).toBe(true);
		expect(client.pendingCompletions()).toEqual([]);
		await client.shutdown();
	});

	test("a refusal reply reaches the caller as the daemon's sentence", async () => {
		const stub = await startStub({ refuse: "the store cannot be read." });
		const client = clientFor(stub.dir);
		await expect(client.load(makeCtx({ cwd: stub.dir }).ctx)).rejects.toThrow("the store cannot be read.");
	});

	test("a dropped connection re-registers the lease and keeps the cache", async () => {
		const stub = await startStub({ jobs: [jobRecord({ sessionId: "s1" })] });
		const client = clientFor(stub.dir);
		await client.load(makeCtx({ cwd: stub.dir }).ctx);
		expect(stub.subscribes()).toBe(1);

		stub.drop();
		await waitFor(() => stub.subscribes() === 2);

		const leases = stub.requests.filter((request) => request.op === "subscribe");
		expect(leases.at(-1)).toMatchObject({ sessionId: "s1" });
		expect(client.list().map((job) => job.id)).toEqual(["j1"]);
		await client.shutdown();
	});

	test("logs renders the tail and states the trim window", async () => {
		const stub = await startStub({
			jobs: [jobRecord({ sessionId: "s1" })],
			logs: { lines: ["compiling", "done"], window: 4096 },
		});
		const client = clientFor(stub.dir);
		await client.load(makeCtx({ cwd: stub.dir }).ctx);

		const result = await client.logs("j1");
		expect(result?.lines).toEqual(["compiling", "done"]);
		expect(result?.text).toContain("done");
		expect(result?.text).toContain("4096 bytes");
		expect(result?.more).toBe(false);
		await client.shutdown();
	});

	test("shutdown closes the lease and asks the daemon for nothing", async () => {
		const stub = await startStub({ jobs: [jobRecord({ sessionId: "s1" })] });
		const client = clientFor(stub.dir);
		await client.load(makeCtx({ cwd: stub.dir }).ctx);
		const asked = stub.requests.length;

		await client.shutdown();
		await waitFor(() => stub.connections() === 0);

		expect(stub.requests.length).toBe(asked);
	});

	test("a store that is not there yet is made before the daemon is spawned into it", async () => {
		const parent = temps.track(tempDir("pi-job-client-fresh-"));
		const store = join(parent, "jobs");
		const atSpawn: Array<{ cwd: string; existed: boolean }> = [];
		const client = createJobsClient({
			config: { ...DEFAULT_CONFIG, registryDir: store },
			sessionId: "s1",
			spawnDaemon: (_command, _args, options) => {
				atSpawn.push({ cwd: options.cwd, existed: existsSync(options.cwd) });
				const child = fakeDaemon();
				child.report(new Error("no daemon in this suite"));
				return child;
			},
		});

		await expect(client.load(makeCtx({ cwd: parent }).ctx)).rejects.toThrow("did not answer");

		expect(atSpawn).toEqual([{ cwd: store, existed: true }]);
		expect(existsSync(store)).toBe(true);
	});

	test("a spawn error is a sentence the caller reads, never an unhandled throw", async () => {
		const parent = temps.track(tempDir("pi-job-client-spawn-"));
		const store = join(parent, "jobs");
		const client = createJobsClient({
			config: { ...DEFAULT_CONFIG, registryDir: store },
			sessionId: "s1",
			spawnDaemon: () => {
				const child = fakeDaemon();
				child.report(new Error("spawn posix_spawn ENOENT"));
				return child;
			},
		});

		await expect(client.load(makeCtx({ cwd: parent }).ctx)).rejects.toThrow(
			/did not answer at .*; spawn posix_spawn ENOENT/,
		);
	});
});
