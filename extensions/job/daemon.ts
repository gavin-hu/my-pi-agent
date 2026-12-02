/**
 * A session's job client: one socket to its store's daemon, and the cache its tools read.
 *
 * The surface is `JobsRuntime`'s, so the entry swaps one for the other. What moved is where the truth
 * lives: the daemon holds the children and writes the store, so a job is a row pushed over the socket
 * rather than an object this process mutates. Three calls therefore cross the wire and answer later —
 * `logs`, `send` and `clear` — while `list`, `get` and `runningCount` read the cache synchronously.
 *
 * Connecting is the whole of ownership. A missing socket is a daemon that has not started, so it is
 * launched (detached, stdio ignored) after any stale address and pid file are cleared, and the client
 * retries with backoff rather than doing the work itself. A daemon on another version is the one
 * refusal a retry cannot fix: it is signalled through `jobd.pid`, its address removed, and replaced
 * once. A close is the lease ending, so it re-dials and re-registers the session; the daemon decides
 * what a closed lease keeps, which is why `shutdown` only closes the socket.
 */

import { readFileSync, unlinkSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { hasErrorCode, messageOf } from "../../lib/core/errors.ts";
import { abortableSleep } from "../../lib/core/timer.ts";
import { resolveEffectiveCwd } from "../../lib/host/env.ts";
import { DEFAULT_CONFIG, daemonLimitsOf, loadConfig, type JobsConfig } from "./config.ts";
import type { LogsResult } from "./daemon/server.ts";
import { daemonLaunch, spawnDaemon, type DaemonSpawn } from "./launch.ts";
import { compareJobs, formatLogs } from "./format.ts";
import { jobdPidPath, jobdSocketPath } from "./paths.ts";
import {
	LIMITS_ENV,
	PROTOCOL_VERSION,
	STORE_ENV,
	type DecodedFrame,
	type JobEvent,
	type JobRequest,
	createFrameReader,
	decodeFrame,
	encodeFrame,
	isVersionRefusal,
} from "./protocol.ts";
import { jobsDir } from "./store-dir.ts";
import type {
	Job,
	JobRecord,
	JobsRuntime,
	KillSignal,
	LogResult,
	SendOptions,
	SendResult,
	StartOptions,
	WaitResult,
} from "./types.ts";
import { createUiController } from "./ui.ts";
import { createWaiters, waitFor } from "./waiters.ts";

/** Characters of a job's log a model-facing tail may carry. */
const LOG_MODEL_CHARS = 16 * 1024;

/** The daemon's program, beside this module: the file a launcher runs. */
const DAEMON_SCRIPT = fileURLToPath(new URL("./daemon/main.ts", import.meta.url));

/** How long each retry after a spawn waits for the socket, adding up to about ten seconds. */
const RETRY_STEPS_MS: readonly number[] = [20, 40, 80, 160, 320, 640, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000];

/** A request as a caller writes one: the version and the seq are the client's to add. */
type ClientRequest = JobRequest extends infer R ? (R extends JobRequest ? Omit<R, "v" | "seq"> : never) : never;

/** One live connection: its frames, the calls the daemon has not answered, and its lease. */
interface Link {
	socket: Socket;
	reader: { push(chunk: string): string[] };
	/** The session this connection has subscribed as, once the daemon answered. */
	lease: string | undefined;
	calls: Map<number, { resolve(value: unknown): void; reject(error: Error): void }>;
}

export interface JobsClientOptions {
	/** The host, for the one call that needs git: which repository's store this session files under. */
	pi?: Pick<ExtensionAPI, "exec">;
	/** Fixed config, for tests; production loads it per cwd. */
	config?: JobsConfig;
	/** Fixed session id, for a suite that has no session manager to ask. */
	sessionId?: string;
	/** How the daemon is started, for a suite that proves the store a spawn runs in. */
	spawnDaemon?: DaemonSpawn;
}

export function createJobsClient(options: JobsClientOptions = {}): JobsRuntime {
	let config: JobsConfig = options.config ?? DEFAULT_CONFIG;
	let sessionId = options.sessionId ?? "session";
	let storeDir = "";
	let disposed = false;

	const rows = new Map<string, JobRecord>();
	/** Jobs the daemon says this session has not been told about. */
	const unreported = new Set<string>();
	const waiters = createWaiters();
	const ui = createUiController({ getJobs: () => rows.values(), getConfig: () => config });

	let current: Link | undefined;
	let dialing: Promise<Link> | undefined;
	let loading: Promise<void> = Promise.resolve();
	let sequence = 0;
	/** The last error a spawned daemon reported instead of running, so a refusal can say it. */
	let spawnError: string | undefined;

	let onCompleteHandler: ((job: JobRecord) => void) | undefined;
	let onFinishHandler: ((job: JobRecord) => void) | undefined;
	/** Settled before its listener was armed, and replayed by it. */
	let heldCompletions: JobRecord[] = [];
	let heldWakes: JobRecord[] = [];
	/** Jobs already announced once, so a reconnect's replay does not announce them again. */
	const announced = new Set<string>();

	/**
	 * Each working directory's store, resolved once per client.
	 *
	 * The identity is a git call, so the answer is kept; a failure is not, because a store that could
	 * not be opened once is asked again rather than filed as a truth.
	 */
	const stores = new Map<string, Promise<string>>();
	const storeDirFor = (cwd: string): Promise<string> => {
		const key = `${cwd}\u0000${config.registryDir ?? ""}`;
		const kept = stores.get(key);
		if (kept !== undefined) return kept;
		const resolved = jobsDir(cwd, config.registryDir, options.pi).catch((error: unknown) => {
			stores.delete(key);
			throw error;
		});
		stores.set(key, resolved);
		return resolved;
	};

	/** A row as the `Job` the surfaces read: the client holds no handle, so nothing is owned. */
	const asJob = (row: JobRecord): Job => ({ ...row, owned: false });

	/** Run one listener without letting it break the connection's bookkeeping. */
	const safely = (listener: (job: JobRecord) => void, job: JobRecord): void => {
		try {
			listener(job);
		} catch {
			// A completion or wake listener is the caller's; its failure is not a lost frame.
		}
	};

	/**
	 * Fire one job's completion, and the wake turn it asked for, once.
	 *
	 * A settle frame and a replay can both name the same job — a reconnect replays what this session has
	 * not reported — so the caller's listener hears each id once per process.
	 */
	const announce = (job: JobRecord): void => {
		if (disposed || announced.has(job.id)) return;
		announced.add(job.id);
		if (onCompleteHandler === undefined) heldCompletions.push(job);
		else safely(onCompleteHandler, job);
		if (!job.wake) return;
		if (onFinishHandler === undefined) heldWakes.push(job);
		else safely(onFinishHandler, job);
	};

	/** One push, applied to the cache: a replay of the unreported jobs, or one job's ending. */
	const apply = (event: JobEvent): void => {
		if (event.event === "replay") {
			for (const job of event.jobs) {
				rows.set(job.id, job);
				unreported.add(job.id);
				announce(job);
			}
			return;
		}
		rows.set(event.job.id, event.job);
		unreported.add(event.job.id);
		// Resolved before the listeners run, so a `wait` answers with the row the daemon pushed.
		waiters.resolve(event.job.id);
		announce(event.job);
		ui.setStatus();
	};

	/** One line from the daemon: the answer to a call, a push, or a frame this build cannot read. */
	const receive = (link: Link, decoded: DecodedFrame): void => {
		if (decoded.kind === "reply") {
			const call = link.calls.get(decoded.reply.seq);
			if (call === undefined) return;
			link.calls.delete(decoded.reply.seq);
			if (decoded.reply.ok) call.resolve(decoded.reply.result);
			else call.reject(new Error(decoded.reply.refusal));
			return;
		}
		if (decoded.kind === "event") apply(decoded.event);
		// Anything else is a refusal: a line this side did not write, so there is no call to settle.
	};

	const request = <T>(link: Link, frame: ClientRequest): Promise<T> =>
		new Promise<T>((resolve, reject) => {
			const seq = ++sequence;
			link.calls.set(seq, { resolve: (value) => resolve(value as T), reject });
			// The frame is this union plus the two fields the client owns, so the cast claims nothing more.
			link.socket.write(encodeFrame({ ...frame, v: PROTOCOL_VERSION, seq } as JobRequest));
		});

	/** A dropped connection: every call on it fails, and the lease is taken again in the background. */
	const lost = (link: Link): void => {
		if (current !== link) return;
		current = undefined;
		for (const call of link.calls.values()) call.reject(new Error("the job daemon closed the connection."));
		link.calls.clear();
		link.lease = undefined;
		if (disposed) return;
		void connection().catch(() => undefined);
	};

	const attach = (socket: Socket): Link => {
		const link: Link = { socket, reader: createFrameReader(), lease: undefined, calls: new Map() };
		socket.setEncoding("utf8");
		socket.on("data", (chunk: string) => {
			for (const line of link.reader.push(chunk)) receive(link, decodeFrame(line));
		});
		socket.on("error", () => {
			// A peer that vanished is the close event's business: that is where the lease ends.
		});
		socket.on("close", () => lost(link));
		return link;
	};

	const openSocket = (): Promise<Socket> =>
		new Promise<Socket>((resolve, reject) => {
			const socket = connect(jobdSocketPath(storeDir));
			const failed = (error: Error): void => reject(error);
			socket.once("error", failed);
			socket.once("connect", () => {
				socket.off("error", failed);
				resolve(socket);
			});
		});

	/** Remove an address and a pid file left by a daemon that is gone. */
	const clearStale = (): void => {
		for (const path of [jobdSocketPath(storeDir), jobdPidPath(storeDir)]) {
			try {
				unlinkSync(path);
			} catch (error) {
				if (!hasErrorCode(error, "ENOENT")) throw error;
			}
		}
	};

	/** Start one daemon for this store: detached, silent, and never this session's child. */
	const startDaemon = async (): Promise<void> => {
		const launch = daemonLaunch(DAEMON_SCRIPT);
		if ("refusal" in launch) throw new Error(launch.refusal);
		// The cwd is the store, which the daemon's own bind creates: a fresh store is made here
		// first, privately, because a spawn into a directory that is not there never starts.
		const { ensurePrivateDir } = await import("../../lib/core/files.ts");
		ensurePrivateDir(storeDir);
		spawnError = undefined;
		const child = (options.spawnDaemon ?? spawnDaemon)(launch.command, launch.args, {
			cwd: storeDir,
			env: { ...process.env, [STORE_ENV]: storeDir, [LIMITS_ENV]: JSON.stringify(daemonLimitsOf(config)) },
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
		throw new Error(`the job daemon did not answer at ${jobdSocketPath(storeDir)}: ${reason}`);
	};

	/** A socket to this store's daemon, spawning one when the address is missing or refused. */
	const connectSocket = async (): Promise<Socket> => {
		try {
			return await openSocket();
		} catch (error) {
			if (!hasErrorCode(error, "ENOENT") && !hasErrorCode(error, "ECONNREFUSED")) throw error;
			clearStale();
			await startDaemon();
			return waitForSocket();
		}
	};

	/** The pid a daemon wrote for itself, or undefined when the file is gone or unusable. */
	const daemonPid = (): number | undefined => {
		try {
			const parsed: unknown = JSON.parse(readFileSync(jobdPidPath(storeDir), "utf-8"));
			if (typeof parsed !== "object" || parsed === null || !("pid" in parsed)) return undefined;
			const pid = (parsed as { pid?: unknown }).pid;
			return typeof pid === "number" && Number.isInteger(pid) ? pid : undefined;
		} catch {
			return undefined;
		}
	};

	/** Replace a daemon that speaks another protocol version: signal it, clear its address, start one. */
	const replaceDaemon = async (): Promise<Socket> => {
		const pid = daemonPid();
		if (pid !== undefined) {
			try {
				process.kill(pid, "SIGTERM");
			} catch {
				// A pid that is already gone is the same state as one this could signal.
			}
		}
		clearStale();
		await startDaemon();
		return waitForSocket();
	};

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
			await lease(link, sessionId);
		} catch (error) {
			socket.destroy();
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

	const connection = (): Promise<Link> => {
		if (current !== undefined) return Promise.resolve(current);
		dialing ??= dial().finally(() => {
			dialing = undefined;
		});
		return dialing;
	};

	/** Replace the cache with the store's rows, keeping a row a replay pushed that the list has not named. */
	const refresh = async (link: Link): Promise<void> => {
		const listed = await request<JobRecord[]>(link, { op: "list" });
		const named = new Set<string>();
		for (const job of listed) {
			rows.set(job.id, job);
			named.add(job.id);
		}
		for (const id of [...rows.keys()]) {
			if (!named.has(id) && !unreported.has(id)) rows.delete(id);
		}
	};

	const effectiveCwd = (ctx: ExtensionContext): string => resolveEffectiveCwd(ctx.cwd);

	const load = async (ctx: ExtensionContext): Promise<void> => {
		disposed = false;
		announced.clear();
		heldCompletions = [];
		heldWakes = [];
		config = options.config ?? (await loadConfig(ctx.cwd));
		sessionId = options.sessionId ?? ctx.sessionManager.getSessionId();
		storeDir = await storeDirFor(ctx.cwd);
		const link = await connection();
		// A reload or `/new` re-registers the lease: the daemon answers a new subscribe with a new replay.
		await lease(link, sessionId);
		await refresh(link);
		ui.attach(ctx);
		ui.setStatus();
	};

	const pendingCompletions = (): JobRecord[] =>
		[...unreported].flatMap((id) => {
			const row = rows.get(id);
			return row === undefined ? [] : [row];
		});

	const start = async (startOptions: StartOptions, ctx: ExtensionContext): Promise<Job> => {
		if (!config.enabled) throw new Error("jobs are disabled.");
		await loading;
		// A start before any load takes the store its own working directory names, as the runtime did.
		if (storeDir === "") storeDir = await storeDirFor(ctx.cwd);
		ui.attach(ctx);
		const link = await connection();
		const row = await request<JobRecord>(link, {
			op: "start",
			command: startOptions.command,
			cwd: startOptions.cwd ?? effectiveCwd(ctx),
			label: startOptions.label,
			wake: startOptions.wake,
			detached: startOptions.detached,
			stdin: startOptions.stdin,
			timeoutMs: startOptions.timeoutMs,
		});
		rows.set(row.id, row);
		ui.setStatus();
		return asJob(row);
	};

	const logs = async (id: string, lines?: number): Promise<LogResult | undefined> => {
		const link = await connection();
		const reply = await request<LogsResult>(link, { op: "logs", id, lines });
		rows.set(reply.job.id, reply.job);
		const job = asJob(reply.job);
		const formatted = formatLogs(job, reply.lines, LOG_MODEL_CHARS);
		// The trim copies the retained tail and then truncates the live segment, so bytes written in that
		// window are gone; the header states the window once rather than a ledger of the same loss.
		const text =
			reply.window > 0
				? `${formatted.text}\n… the daemon keeps ${reply.window} bytes of a trimmed log: output written while it trimmed is lost.`
				: formatted.text;
		return { job, text, lines: reply.lines, truncated: formatted.truncated, more: reply.more };
	};

	const send = async (id: string, sendOptions: SendOptions): Promise<SendResult> => {
		const link = await connection();
		const reply = await request<{ job: JobRecord; sent: number; closed: boolean }>(link, {
			op: "send",
			id,
			input: sendOptions.input,
			newline: sendOptions.newline,
			eof: sendOptions.eof,
		});
		rows.set(reply.job.id, reply.job);
		return { job: asJob(reply.job), sent: reply.sent, closed: reply.closed };
	};

	const kill = async (id: string, signal: KillSignal = "SIGTERM"): Promise<Job | undefined> => {
		const link = await connection();
		const reply = await request<{ job: JobRecord; signal: KillSignal }>(link, { op: "kill", id, signal });
		rows.set(reply.job.id, reply.job);
		ui.setStatus();
		return asJob(reply.job);
	};

	/** Drop the rows a `clear` removed, by the same rule the daemon applied to the store. */
	const forgetCleared = (id: string | undefined, all: boolean): void => {
		if (id !== undefined) {
			rows.delete(id);
			waiters.resolve(id);
			return;
		}
		for (const [key, row] of [...rows]) {
			if (row.status === "running") continue;
			if (all || row.sessionId === sessionId) {
				rows.delete(key);
				waiters.resolve(key);
			}
		}
	};

	const clear = async (id: string | undefined, all: boolean): Promise<{ cleared: number; refused?: string }> => {
		const link = await connection();
		try {
			const reply = await request<{ cleared: number }>(link, { op: "clear", id, all });
			if (reply.cleared > 0) forgetCleared(id, all);
			ui.setStatus();
			return reply;
		} catch (error) {
			// The interface this replaces answers a refusal to clear with a sentence, not a throw.
			return { cleared: 0, refused: messageOf(error) };
		}
	};

	const wait = async (
		id: string,
		timeoutMs: number | undefined,
		signal: AbortSignal | undefined,
		onUpdate?: () => void,
	): Promise<WaitResult | undefined> => {
		const row = rows.get(id);
		if (row === undefined) return undefined;
		if (row.status !== "running") return { job: asJob(row), timedOut: false, cancelled: false };
		onUpdate?.();
		const outcome = await waitFor(waiters, id, { timeoutMs, signal });
		// The settle frame updated the row before it woke the waiter, so this is the job as it ended.
		return { job: asJob(rows.get(id) ?? row), ...outcome };
	};

	const markReported = (ids: Iterable<string>): void => {
		const marked = [...ids];
		if (marked.length === 0) return;
		for (const id of marked) {
			unreported.delete(id);
			const row = rows.get(id);
			if (row !== undefined) rows.set(id, { ...row, seen: true });
		}
		// The marker is the daemon's to write, and the cache stops naming these now. A write that fails is
		// not a lost report: the next replay names them again and the caller is told at the next turn.
		void connection()
			.then((link) => request<{ reported: number }>(link, { op: "markReported", ids: marked }))
			.catch(() => undefined);
	};

	const runningCount = (): number =>
		[...rows.values()].filter((row) => row.status === "running" && row.sessionId === sessionId).length;

	const setStatus = (ctx: ExtensionContext): void => {
		ui.attach(ctx);
		ui.setStatus();
	};

	const ready = async (): Promise<void> => {
		await loading;
		if (dialing !== undefined) await dialing;
	};

	const shutdown = async (): Promise<void> => {
		disposed = true;
		waiters.resolveAll();
		const link = current;
		current = undefined;
		if (link !== undefined) {
			for (const call of link.calls.values()) {
				call.reject(new Error("the job client shut down before the daemon answered."));
			}
			link.calls.clear();
			// Closing the socket is the whole shutdown: the daemon applies each job's `detached` policy,
			// keeping what the session asked it to keep and signalling the rest.
			link.socket.end();
		}
		ui.detach();
	};

	return {
		get config() {
			return config;
		},
		get sessionId() {
			return sessionId;
		},
		effectiveCwd,
		load: (ctx) => (loading = load(ctx)),
		ready,
		start,
		list: () => [...rows.values()].sort(compareJobs),
		get: (id) => {
			const row = rows.get(id);
			return row === undefined ? undefined : asJob(row);
		},
		logs,
		send,
		kill,
		wait,
		clear,
		pendingCompletions,
		markReported,
		runningCount,
		setStatus,
		shutdown,
		get onFinish() {
			return onFinishHandler;
		},
		set onFinish(handler: ((job: JobRecord) => void) | undefined) {
			onFinishHandler = handler;
			if (handler === undefined) return;
			const held = heldWakes;
			heldWakes = [];
			for (const job of held) safely(handler, job);
		},
		get onComplete() {
			return onCompleteHandler;
		},
		set onComplete(handler: ((job: JobRecord) => void) | undefined) {
			onCompleteHandler = handler;
			if (handler === undefined) return;
			const held = heldCompletions;
			heldCompletions = [];
			for (const job of held) safely(handler, job);
		},
	};
}
