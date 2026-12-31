/**
 * One session's link to its store's daemon: the socket, the calls on it, and how it ends.
 *
 * Every wait here is bounded. A connect, a `subscribe` and a reply each carry a deadline, because
 * the failure this file exists to survive is a daemon that is there and does not answer: an
 * unbounded await wedges the tool that made the call, and Pi holds no timeout to break it (#1203).
 *
 * A link that ends settles **every** call on it, whether or not it had become the live one. A close
 * during the handshake used to answer only the live link, so the `subscribe` stayed pending, `dial`
 * never settled, `dialing` was never cleared, and every later call on that session awaited a
 * promise nothing could answer.
 *
 * A failed dial is not remembered — the next caller dials again, and a daemon that took the address
 * in between is found by the probe. The one thing never repeated here is a *request*: a `start`
 * that was written must not spawn twice, so only the handshake is retried.
 *
 * Reached through `import()` from `client.ts`: a session that never runs a job does not load it,
 * and the entry's registration graph does not pay for it.
 */

import { unlinkSync } from "node:fs";
import { connect as connectToAddress, type Socket } from "node:net";
import { fileURLToPath } from "node:url";
import { hasErrorCode, messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { abortableSleep, defaultTimer, type ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { daemonLaunch, readPidFile, spawnDaemon, type DaemonSpawn } from "./launch.ts";
import { jobdPidPath, jobdSocketPath } from "./paths.ts";
import {
	LIMITS_ENV,
	PROTOCOL_VERSION,
	STORE_ENV,
	createFrameReader,
	decodeFrame,
	encodeFrame,
	isVersionRefusal,
	type JobEvent,
	type JobReply,
	type JobRequest,
} from "./protocol.ts";

/** The daemon's program, beside this module: the file a launcher runs. */
const DAEMON_SCRIPT = fileURLToPath(new URL("./daemon/main.ts", import.meta.url));

/** How long one connect may take, and the `subscribe` that follows it. */
const HANDSHAKE_MS = 2_000;

/**
 * How long a reply may take before that call alone is rejected.
 *
 * Generous like `bus-request.ts`'s bound: a `start` writes a directory and spawns a process, and
 * a bound that fires while the daemon is working would turn a slow answer into a refusal. It is
 * the guard against the failure with no end, not a schedule the daemon is expected to meet.
 */
const REPLY_MS = 15_000;

/**
 * The two deadlines a link runs under.
 *
 * A suite sets them to milliseconds: the bound is the subject of a case, and waiting fifteen
 * seconds to watch one fire is not.
 */
export interface DialBounds {
	/** A connect plus the `subscribe` that follows it. */
	handshakeMs: number;
	/** One request's reply. */
	replyMs: number;
}

/** The bounds production runs under: generous, because a start writes and spawns. */
export const DEFAULT_BOUNDS: DialBounds = { handshakeMs: HANDSHAKE_MS, replyMs: REPLY_MS };

/** How long each retry after a spawn waits for the socket, adding up to about ten seconds. */
const RETRY_STEPS_MS: readonly number[] = [20, 40, 80, 160, 320, 640, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000];

/** A request as a caller writes one: the version and the seq are the link's to add. */
export type ClientRequest = JobRequest extends infer R ? (R extends JobRequest ? Omit<R, "v" | "seq"> : never) : never;

/** One live connection: its frames, the calls the daemon has not answered, and its lease. */
export interface Link {
	socket: Socket;
	reader: { push(chunk: string): string[] };
	/** The session this connection has subscribed as, once the daemon answered. */
	lease: string | undefined;
	calls: Map<number, { resolve(value: unknown): void; reject(error: Error): void }>;
	/** Set once this link has ended, so a close after a deadline settles its calls once. */
	settled: boolean;
}

/**
 * The error a link that ended refuses with.
 *
 * Distinct from a refusal so a dial can repeat it: the daemon went away mid-handshake, which the
 * next attempt answers, while a refusal is the caller's to read.
 */
class LinkSettled extends Error {}

/** What a dialer needs of the client that owns it. */
export interface DialOptions {
	/** The store whose daemon this link reaches; read at each dial, so a reload can move it. */
	storeDir(): string;
	/** The session a connection subscribes as. */
	sessionId(): string;
	/** Whether the session is over, so a dropped link must not re-dial by itself. */
	disposed(): boolean;
	/** The bounds the daemon is started under, as its launcher hands them over. */
	limits(): Record<string, unknown>;
	/** The deadlines this link runs under; production takes {@link DEFAULT_BOUNDS}. */
	bounds?(): DialBounds;
	/** How a deadline is armed; a suite hands a manual timer. */
	arm?: ArmTimer;
	/** One push from the daemon: a row for the cache, or an outcome to deliver. */
	receive(event: JobEvent): void;
	/** How the daemon is started; a suite stands in for it. */
	spawnDaemon?: DaemonSpawn;
}

export interface Dialer {
	/** A live link, dialling or spawning a daemon when there is none. */
	connect(): Promise<Link>;
	/** Register this session as the link's lease, and take the replay that answers it. */
	lease(link: Link, sessionId: string): Promise<void>;
	/** One request, refused when the daemon does not answer within the reply bound. */
	request<T>(link: Link, frame: ClientRequest): Promise<T>;
	/** Wait for a dial in flight, if there is one. */
	pending(): Promise<void>;
	/** Stop dialling: the session is over. */
	close(): void;
}

export function createDialer(options: DialOptions): Dialer {
	const spawnJobDaemon = options.spawnDaemon ?? spawnDaemon;
	const arm = options.arm ?? defaultTimer;
	const bounds = (): DialBounds => options.bounds?.() ?? DEFAULT_BOUNDS;
	const storeDir = (): string => options.storeDir();
	let current: Link | undefined;
	let dialing: Promise<Link> | undefined;
	let sequence = 0;
	/** The last error a spawned daemon reported instead of running, so a refusal can say it. */
	let spawnError: string | undefined;

	/** A store's address, and the pid file a daemon that is gone left beside it. */
	const socketPath = (): string => jobdSocketPath(storeDir());

	/** End every call on a link, and forget it when it is the live one. */
	const settle = (link: Link, reason: string): void => {
		if (link.settled) return;
		link.settled = true;
		for (const call of link.calls.values()) call.reject(new LinkSettled(reason));
		link.calls.clear();
		link.lease = undefined;
		link.socket.destroy();
		// A link that never became the live one settles its calls and nothing else: the dial that
		// made it answers its caller, and the next call dials again. This is the line a close
		// during the handshake used to skip.
		if (current !== link) return;
		current = undefined;
		if (options.disposed()) return;
		// A dropped connection re-registers the lease in the background: the daemon may be back.
		void connect().catch(() => undefined);
	};

	/** One answer to a call: the value, or the daemon's refusal as the sentence its caller reads. */
	const answered = (link: Link, reply: JobReply): void => {
		const call = link.calls.get(reply.seq);
		if (call === undefined) return;
		link.calls.delete(reply.seq);
		if (reply.ok) call.resolve(reply.result);
		else call.reject(new Error(reply.refusal));
	};

	const attach = (socket: Socket): Link => {
		const link: Link = { socket, reader: createFrameReader(), lease: undefined, calls: new Map(), settled: false };
		socket.setEncoding("utf8");
		socket.on("data", (chunk: string) => {
			for (const line of link.reader.push(chunk)) {
				const decoded = decodeFrame(line);
				// The answer half of the wire is this file's: a call is on this link's own map. The
				// pushes are the client's, which is what it does with a row or an outcome.
				if (decoded.kind === "reply") answered(link, decoded.reply);
				else if (decoded.kind === "event") options.receive(decoded.event);
				// Anything else is a refusal: a line this side did not write, so there is no call to settle.
			}
		});
		socket.on("close", () => settle(link, "the job daemon closed the connection."));
		return link;
	};

	/** Connect to the store's address, or refuse once the deadline passes with nothing there. */
	const openSocket = (): Promise<Socket> =>
		new Promise<Socket>((resolve, reject) => {
			const path = socketPath();
			const socket = connectToAddress(path);
			let answered = false;
			const cancel = arm(bounds().handshakeMs, () => {
				if (answered) return;
				answered = true;
				socket.destroy();
				reject(new Error(`nothing accepted a connection at ${path} within ${bounds().handshakeMs} ms.`));
			});
			// The one listener this socket has for its whole life: an `error` with none is an uncaught
			// exception, and this socket outlives the connect that made it. A peer that vanished after
			// the handshake is the close event's business, which is where the calls settle.
			socket.on("error", (error: Error) => {
				if (answered) return;
				answered = true;
				cancel();
				socket.destroy();
				reject(error);
			});
			socket.once("connect", () => {
				if (answered) return;
				answered = true;
				cancel();
				resolve(socket);
			});
		});

	/** Remove the pid file a daemon that is gone left behind; the address is the binder's to clear. */
	const clearAddress = (): void => {
		try {
			unlinkSync(jobdPidPath(storeDir()));
		} catch (error) {
			if (!hasErrorCode(error, "ENOENT")) throw error;
		}
	};

	/** Start one daemon for this store: detached, silent, and never this session's child. */
	const startDaemon = async (): Promise<void> => {
		const launch = daemonLaunch(DAEMON_SCRIPT);
		if ("refusal" in launch) throw new Error(launch.refusal);
		// The cwd is the store, which the daemon's own bind creates: a fresh store is made here
		// first, privately, because a spawn into a directory that is not there never starts.
		const { ensurePrivateDir } = await import("@gavin-hu/pi-bytefly/lib/host/files.ts");
		ensurePrivateDir(storeDir());
		spawnError = undefined;
		const child = spawnJobDaemon(launch.command, launch.args, {
			cwd: storeDir(),
			env: { ...process.env, [STORE_ENV]: storeDir(), [LIMITS_ENV]: JSON.stringify(options.limits()) },
		});
		// A spawn that fails emits `error` rather than throwing, so the message is kept here for the
		// refusal the retries end with instead of escaping as an unhandled event.
		child.on("error", (error) => {
			spawnError = messageOf(error);
		});
		child.unref?.();
	};

	/** Wait for a daemon this client just started: a bound socket, or the last reason it did not come up. */
	const waitForSocket = async (): Promise<Socket> => {
		let last: unknown;
		for (const wait of RETRY_STEPS_MS) {
			await abortableSleep(wait);
			try {
				return await openSocket();
			} catch (error) {
				last = error;
				// A spawn that reported an error started no daemon, so no retry can answer it.
				if (spawnError !== undefined) break;
			}
		}
		const reason = spawnError === undefined ? messageOf(last) : `${messageOf(last)}; ${spawnError}`;
		throw new Error(`the job daemon did not answer at ${socketPath()}: ${reason}`);
	};

	/** A socket to this store's daemon, spawning one when the address is missing or refused. */
	const connectSocket = async (): Promise<Socket> => {
		try {
			return await openSocket();
		} catch (error) {
			if (!hasErrorCode(error, "ENOENT") && !hasErrorCode(error, "ECONNREFUSED")) throw error;
			clearAddress();
			await startDaemon();
			return waitForSocket();
		}
	};

	/** Replace a daemon that speaks another protocol version: signal it, then let its binder clear. */
	const replaceDaemon = async (): Promise<Socket> => {
		const pid = readPidFile(jobdPidPath(storeDir()));
		if (pid !== undefined) {
			try {
				process.kill(pid, "SIGTERM");
			} catch {
				// A pid that is already gone is the same state as one this could signal.
			}
		}
		clearAddress();
		await startDaemon();
		return waitForSocket();
	};

	/** One call on a link: answered, refused, or rejected when its own deadline passes. */
	const request = <T>(link: Link, frame: ClientRequest): Promise<T> =>
		new Promise<T>((resolve, reject) => {
			if (link.settled) {
				reject(new LinkSettled("the job daemon closed the connection."));
				return;
			}
			const seq = ++sequence;
			const cancel = arm(bounds().replyMs, () => {
				const call = link.calls.get(seq);
				if (call === undefined) return;
				link.calls.delete(seq);
				call.reject(new Error(`the job daemon did not answer a \`${frame.op}\` within ${bounds().replyMs} ms.`));
			});
			link.calls.set(seq, {
				resolve: (value) => {
					cancel();
					resolve(value as T);
				},
				reject: (error) => {
					cancel();
					reject(error);
				},
			});
			// The frame is this union plus the two fields the link owns, so the cast claims nothing more.
			link.socket.write(encodeFrame({ ...frame, v: PROTOCOL_VERSION, seq } as JobRequest));
		});

	/** Register this session as the connection's lease, and take the replay that answers it. */
	const lease = async (link: Link, id: string): Promise<void> => {
		if (link.lease === id) return;
		const reply = await request<{ sessionId: string }>(link, { op: "subscribe", sessionId: id });
		link.lease = reply.sessionId;
	};

	/** Dial and subscribe, giving the socket up when the lease is refused. */
	const leased = async (socket: Socket): Promise<Link> => {
		const link = attach(socket);
		try {
			await lease(link, options.sessionId());
		} catch (error) {
			settle(link, messageOf(error));
			throw error;
		}
		return link;
	};

	/** Dial, and — when the daemon speaks another version — replace it once and dial again. */
	const dial = async (): Promise<Link> => {
		const first = await connectSocket();
		let link: Link;
		try {
			link = await leased(first);
		} catch (error) {
			// A version this build does not speak is the one refusal a retry cannot satisfy: the daemon
			// holding the address is replaced once, and a second mismatch is the caller's to see.
			if (!isVersionRefusal(messageOf(error))) throw error;
			link = await leased(await replaceDaemon());
		}
		current = link;
		return link;
	};

	const connect = (): Promise<Link> => {
		if (current !== undefined && !current.settled) return Promise.resolve(current);
		current = undefined;
		dialing ??= dial()
			.catch((error: unknown) => {
				// A handshake the daemon dropped is the one failure a second attempt answers, because
				// the address is probed again. A refusal, or any request, is never repeated here.
				if (options.disposed() || !(error instanceof LinkSettled)) throw error;
				return dial();
			})
			.finally(() => {
				dialing = undefined;
			});
		return dialing;
	};

	const pending = async (): Promise<void> => {
		if (dialing !== undefined) await dialing;
	};

	const close = (): void => {
		const link = current;
		current = undefined;
		if (link === undefined) return;
		link.settled = true;
		for (const call of link.calls.values()) {
			call.reject(new LinkSettled("the job client shut down before the daemon answered."));
		}
		link.calls.clear();
		// Ending rather than destroying is the whole shutdown: the daemon applies each job's
		// `detached` policy on the close, keeping what the session asked it to keep.
		link.socket.end();
	};

	return { connect, lease, request, pending, close };
}
