/**
 * A daemon over a temp store, and one client on its socket: the harness both daemon suites read.
 *
 * The two suites split by capability — `server.test.ts` owns connections, leases and lifecycle,
 * `delivery.test.ts` owns what a session is told — and this is what they share: the spawned-child
 * double, the kill-tree record, the clock, and the frame readers that turn a wire line back into a
 * `JobReply` or a `JobEvent`. A suite closes what it opened through the fixture's `closeAll`, so a
 * failing case cannot leak a daemon into the next one.
 *
 * No real process is spawned and no real signal is sent: `makeJobSpawn` and the `killTree` seam are
 * the whole of the world the daemon touches.
 */

import { connect, type Socket } from "node:net";
import type { TempTracker } from "../git.ts";
import { tempDir } from "../env.ts";
import { type JobChild, makeJobSpawn, waitFor } from "../process.ts";
import { makeClock } from "../clock.ts";
import {
	type DecodedFrame,
	type JobEvent,
	type JobFrame,
	type JobReply,
	createFrameReader,
	decodeFrame,
	encodeFrame,
} from "@gavin-hu/pi-bytefly/extensions/job/protocol.ts";
import {
	DAEMON_LIMITS,
	createDaemon,
	type Daemon,
	type DaemonLimits,
} from "@gavin-hu/pi-bytefly/extensions/job/daemon/server.ts";
import { createRecords, type JobFacts, type JobRecords } from "@gavin-hu/pi-bytefly/extensions/job/daemon/records.ts";
import { jobFacts } from "./job.ts";

/** One connected client: what it sent, and the frames it has not read yet. */
interface JobDaemonClient {
	send(frame: JobFrame): void;
	/** A line written verbatim, for a frame this build's types refuse. */
	raw(line: string): void;
	next(): Promise<DecodedFrame>;
	/** Resolves once the daemon has closed the connection. */
	closed: Promise<void>;
	close(): void;
}

/** A daemon over a fresh temp store, with the seams a suite can read. */
interface JobDaemonHarness {
	dir: string;
	store: JobRecords;
	daemon: Daemon;
	children: JobChild[];
	/** Every tree signal the daemon asked for, instead of one reaching a real process group. */
	signals: Array<{ pid: number; signal: NodeJS.Signals; force: boolean }>;
	client(): Promise<JobDaemonClient>;
}

interface JobDaemonFixture {
	harness(limits?: Partial<DaemonLimits>, alive?: () => boolean): Promise<JobDaemonHarness>;
	/** Close every daemon this fixture opened; idempotent. */
	closeAll(): Promise<void>;
}

/** A socket on a daemon's address, decoding what it writes into frames. */
export function connectTo(path: string): Promise<JobDaemonClient> {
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

/** The reply a frame carried, or a failure naming what arrived instead. */
function replyOf(frame: DecodedFrame): JobReply {
	if (frame.kind !== "reply") throw new Error(`expected a reply, got ${frame.kind}`);
	return frame.reply;
}

/** The event a frame carried, or a failure naming what arrived instead. */
export function eventOf(frame: DecodedFrame): JobEvent {
	if (frame.kind !== "event") throw new Error(`expected an event, got ${frame.kind}`);
	return frame.event;
}

/** The result an ok reply carried, or a failure quoting the refusal. */
export function okReply(frame: DecodedFrame): unknown {
	const reply = replyOf(frame);
	if (!reply.ok) throw new Error(`expected a result, got the refusal: ${reply.refusal}`);
	return reply.result;
}

/** A result as the record a case matches fields on. */
export function asRecord(result: unknown): Record<string, unknown> {
	if (typeof result !== "object" || result === null) throw new Error("expected a row");
	return result as Record<string, unknown>;
}

/** The sentence a refused reply carried; a frame that is not a refusal is the case's own bug. */
export function refusalSentence(frame: DecodedFrame): string {
	if (frame.kind !== "reply") throw new Error(`expected a refusal, got ${frame.kind}`);
	if (frame.reply.ok) throw new Error("expected a refusal, got a result");
	return frame.reply.refusal;
}

/** A settled job written straight to the store, as a daemon that has since left would leave it. */
export async function seedSettled(store: JobRecords, overrides: Partial<JobFacts> = {}): Promise<string> {
	const id = await store.reserve();
	await store.writeMeta(jobFacts({ ...overrides, id }));
	await store.settle(id, { status: "exited", code: 0, signal: null, finishedAt: 20 });
	return id;
}

/** One suite's daemons, over that suite's temp tracker. */
export function createDaemonFixture(temps: TempTracker): JobDaemonFixture {
	const daemons: Daemon[] = [];
	return {
		async harness(limits: Partial<DaemonLimits> = {}, alive?: () => boolean): Promise<JobDaemonHarness> {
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
		},
		async closeAll() {
			for (const daemon of daemons.splice(0)) await daemon.close();
		},
	};
}
