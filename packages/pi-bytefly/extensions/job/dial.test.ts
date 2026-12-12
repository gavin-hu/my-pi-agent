/**
 * The link layer against a real socket: a handshake the daemon drops, one it accepts and never
 * answers, a spawn that reports an error, and the two deadlines that end each of them.
 *
 * These are the shapes that struck a session (#1203): a `subscribe` left pending by a daemon that
 * went away mid-handshake held `dialing` open, so every later `job start` in that pane awaited a
 * promise nothing could settle. A case here fails on the unbounded client — the close that settled
 * no call, the connect that waited with no end — and passes on this one.
 *
 * The bounds are passed in as milliseconds because the bound is the subject: waiting fifteen
 * seconds to watch one fire would not be a case anyone runs.
 */

import { createServer, type Server, type Socket } from "node:net";
import { afterEach, describe, expect, test } from "bun:test";
import { makeCtx, jobRecord } from "../../../../test/helpers/fixtures/job.ts";
import { tempDir } from "../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { DEFAULT_CONFIG, type JobsConfig } from "./config.ts";
import { createJobsClient } from "./daemon.ts";
import { type DialBounds, createDialer } from "./dial.ts";
import type { DaemonSpawn } from "./launch.ts";
import { jobdSocketPath } from "./paths.ts";
import { PROTOCOL_VERSION, createFrameReader, decodeFrame, encodeFrame, type JobFrame } from "./protocol.ts";

const temps = makeTempTracker();
const standIns: StandIn[] = [];
afterEach(async () => {
	for (const standIn of standIns.splice(0)) await standIn.stop();
	temps.flush();
});

/** Bounds small enough to watch: the subject of every case here is one of them firing. */
const BOUNDS: DialBounds = { handshakeMs: 200, replyMs: 40 };

/**
 * What a stand-in does with the frames it is sent.
 *
 * `drop-on-subscribe` is a daemon that went away in the middle of the handshake, which is the shape
 * that used to hang: the socket closes with the caller's `subscribe` still unanswered.
 */
type Behaviour = "answer" | "silent" | "silent-after-subscribe" | "drop-on-subscribe";

interface StandIn {
	stop(): Promise<void>;
}

/** A daemon stand-in on this store's address, answering or not from the shapes below. */
async function standIn(dir: string, behaviour: Behaviour): Promise<StandIn> {
	const live = new Set<Socket>();
	let requests = 0;
	const server: Server = createServer((socket: Socket) => {
		live.add(socket);
		const reader = createFrameReader();
		socket.setEncoding("utf8");
		socket.on("error", () => {});
		socket.on("close", () => live.delete(socket));
		socket.on("data", (chunk: string) => {
			for (const line of reader.push(chunk)) {
				const decoded = decodeFrame(line);
				if (decoded.kind !== "request") continue;
				requests += 1;
				if (behaviour === "silent") continue;
				if (behaviour === "silent-after-subscribe" && requests > 1) continue;
				if (behaviour === "drop-on-subscribe") {
					socket.destroy();
					continue;
				}
				const request = decoded.request;
				const say = (frame: JobFrame): void => {
					if (!socket.destroyed) socket.write(encodeFrame(frame));
				};
				say({ v: PROTOCOL_VERSION, seq: request.seq, ok: true, result: answerFor(request.op) });
				if (request.op === "subscribe") say({ v: PROTOCOL_VERSION, event: "replay", jobs: [] });
			}
		});
	});
	await new Promise<void>((resolve) => server.listen(jobdSocketPath(dir), () => resolve()));
	const stand: StandIn = {
		stop: async () => {
			for (const socket of live) socket.destroy();
			await new Promise<void>((resolve) => server.close(() => resolve()));
		},
	};
	standIns.push(stand);
	return stand;
}

/** What the answering stand-in says to one request: the shapes `daemon/server.ts` answers with. */
function answerFor(op: string): unknown {
	switch (op) {
		case "subscribe":
			return { sessionId: "s1" };
		case "list":
			return [];
		case "start":
			return jobRecord({ id: "j7", sessionId: "s1" });
		default:
			return {};
	}
}

/** A daemon that never runs: the spawn reports its failure the way `child_process` does. */
function failingSpawn(message = "spawn ENOENT"): DaemonSpawn {
	return () => ({
		unref: () => {},
		on: (_event, listener) => {
			queueMicrotask(() => listener(new Error(message)));
			return undefined;
		},
	});
}

/** A dialer over one store, with the bounds small and no daemon that could really start. */
function dialerFor(dir: string) {
	return createDialer({
		storeDir: () => dir,
		sessionId: () => "s1",
		disposed: () => false,
		limits: () => ({}),
		bounds: () => BOUNDS,
		receive: () => {},
		spawnDaemon: failingSpawn(),
	});
}

describe("the link to the job daemon", () => {
	test("a daemon that closes during the handshake settles the call, and the next dial reaches one that answers", async () => {
		const dir = temps.track(tempDir("pi-job-dial-"));
		const dropped = await standIn(dir, "drop-on-subscribe");
		const dialer = dialerFor(dir);

		await expect(dialer.connect()).rejects.toThrow(/closed the connection|did not answer/);

		// The dial a dropped handshake made is not remembered: the next call probes again.
		await dropped.stop();
		await standIn(dir, "answer");
		const link = await dialer.connect();
		expect(link.lease).toBe("s1");
	});

	test("a daemon that accepts and never answers is refused at the bound, not awaited", async () => {
		const dir = temps.track(tempDir("pi-job-dial-"));
		await standIn(dir, "silent");
		const dialer = dialerFor(dir);
		// The sentence is the bound's own, which is the whole claim: an unbounded await has no line
		// to print, so a case that reads one has already been refused rather than left waiting.
		await expect(dialer.connect()).rejects.toThrow(/did not answer a `subscribe` within 40 ms/);
	});

	test("a request on a live link is refused at the bound, and that link is given up", async () => {
		const dir = temps.track(tempDir("pi-job-dial-"));
		const half = await standIn(dir, "silent-after-subscribe");
		const dialer = dialerFor(dir);
		const link = await dialer.connect();
		expect(link.lease).toBe("s1");

		await expect(dialer.request(link, { op: "list" })).rejects.toThrow(/did not answer a `list` within 40 ms/);
		expect(link.settled).toBe(true);

		// A settled link is never handed out again: the next call dials, and finds who is there now.
		// `pending` is the re-dial the settle began — awaited first, so this case drives one dial at a
		// time rather than racing the recovery it is asserting.
		await dialer.pending().catch(() => undefined);
		await half.stop();
		await standIn(dir, "answer");
		expect(await dialer.connect()).not.toBe(link);
	});

	test("a spawn that reports an error is a sentence, and a later dial tries again", async () => {
		const dir = temps.track(tempDir("pi-job-dial-"));
		const dialer = dialerFor(dir);
		await expect(dialer.connect()).rejects.toThrow(/the job daemon did not answer at .*spawn ENOENT/);

		await standIn(dir, "answer");
		const link = await dialer.connect();
		expect(link.lease).toBe("s1");
	});

	test("a load that failed is tried again by ready, so a daemon that came up late is reached", async () => {
		const dir = temps.track(tempDir("pi-job-dial-"));
		const silent = await standIn(dir, "silent");
		const client = createJobsClient({
			config: { ...DEFAULT_CONFIG, registryDir: dir } satisfies JobsConfig,
			sessionId: "s1",
			bounds: () => BOUNDS,
			spawnDaemon: failingSpawn(),
		});
		const ctx = makeCtx({ cwd: dir }).ctx;
		await expect(client.load(ctx)).rejects.toThrow(/did not answer a `subscribe`/);

		// The failure is not permanent: the retry is what reaches a daemon that answers now.
		await silent.stop();
		await standIn(dir, "answer");
		await client.ready();
		const job = await client.start({ command: "true" }, ctx);
		expect(job.id).toBe("j7");
	});
});
