/**
 * A session's job client: its cache of the store's rows, the delivery of outcomes, and the surface
 * its tools read.
 *
 * The surface is `JobsRuntime`'s, so the entry swaps one for the other. What moved is where the
 * truth lives: the daemon holds the children and writes the store, so a job is a row pushed over
 * the socket rather than an object this process mutates. Calls that need the daemon cross the wire
 * and answer later — `logs`, `send`, `kill`, `claim`, `clear` — while `list` and `get` read the
 * cache synchronously. The row cache and the announce-once delivery live in `row-cache.ts` and
 * `announcements.ts`.
 *
 * The link itself is `dial.ts`'s, reached through `import()` when a call first needs it: connecting,
 * the retries behind a missing daemon, and the deadlines that end a handshake or a reply are one
 * module's subject, and a session that never runs a job does not load it. Here is what a frame
 * becomes — a row in the cache, an outcome to deliver — and what a load or a start makes of a link.
 */

import { resolve } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import type { ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { effectiveCwdOf } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { createAnnouncer } from "./announcements.ts";
import { DEFAULT_CONFIG, daemonLimitsOf, loadConfig, type JobsConfig } from "./config.ts";
import type { LogsResult } from "./daemon/logs.ts";
import type { ClientRequest, DialBounds, Dialer, Link } from "./dial.ts";
import { formatLogs } from "./format.ts";
import type { DaemonSpawn } from "./launch.ts";
import type { JobEvent } from "./protocol.ts";
import { createRowCache } from "./row-cache.ts";
import { createStoreResolver } from "./store-dir.ts";
import type {
	ClaimResult,
	ClearResult,
	JobRecord,
	JobsRuntime,
	KillResult,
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

/** Resolve a job's working directory against the session's effective workspace root. */
export function resolveJobCwd(baseCwd: string, requested?: string): string {
	if (requested === undefined || requested === "") return baseCwd;
	return resolve(baseCwd, requested);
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
	/** The link's deadlines, for a suite that proves a bound fires without waiting for one. */
	bounds?: () => DialBounds;
	/** The timer those deadlines arm, for a suite that fires one by hand. */
	timer?: ArmTimer;
}

export function createJobsClient(options: JobsClientOptions = {}): JobsRuntime {
	let config: JobsConfig = options.config ?? DEFAULT_CONFIG;
	let sessionId = options.sessionId ?? "session";
	let storeDir = "";
	let disposed = false;
	/** The last context a load was given, so a failed one can be tried again by `ready`. */
	let lastCtx: ExtensionContext | undefined;

	const cache = createRowCache();
	const announcer = createAnnouncer();
	const waiters = createWaiters();
	const ui = createUiController({
		getJobs: () => cache.values(),
		getConfig: () => config,
		getSessionId: () => sessionId,
	});

	/** The link layer, loaded on the first call that needs a socket, and kept for the session. */
	let links: Promise<Dialer> | undefined;
	let loading: Promise<void> = Promise.resolve();

	/** The working directory's store, resolved once per client by `store-dir.ts`. */
	const storeDirFor = createStoreResolver(() => config.registryDir, options.pi);

	/** One push, applied to the cache: what this session is owed, one row, or one outcome. */
	const apply = (event: JobEvent): void => {
		if (event.event === "replay") {
			for (const job of cache.replay(event.jobs, sessionId)) {
				if (!disposed) announcer.announce(job);
			}
			return;
		}
		if (event.event === "row") {
			// Every subscriber may cache a row, which is what ends a `wait` on a peer's job.
			cache.row(event.job);
			waiters.resolve(event.job.id);
			ui.setStatus();
			return;
		}
		// The outcome is the delivery, and its address is the whole of who may receive it.
		const job = cache.outcome(event.job, sessionId);
		if (job === undefined) return;
		if (!disposed) announcer.announce(job);
		ui.setStatus();
	};

	/** The link layer for this client: dialling, a bounded request, and a lease. */
	const dialer = async (): Promise<Dialer> =>
		(links ??= import("./dial.ts").then((module) =>
			module.createDialer({
				storeDir: () => storeDir,
				sessionId: () => sessionId,
				disposed: () => disposed,
				limits: () => daemonLimitsOf(config),
				arm: options.timer,
				receive: apply,
				spawnDaemon: options.spawnDaemon,
				bounds: options.bounds,
			}),
		));

	const connection = async (): Promise<Link> => {
		if (!config.enabled) throw new Error("jobs are disabled.");
		return (await dialer()).connect();
	};
	const request = async <T>(link: Link, frame: ClientRequest): Promise<T> => (await dialer()).request(link, frame);
	const lease = async (link: Link, id: string): Promise<void> => (await dialer()).lease(link, id);

	/** Replace the cache with the store's rows, keeping a row a replay pushed that the list has not named. */
	const refresh = async (link: Link): Promise<void> => {
		cache.replaceListed(await request<JobRecord[]>(link, { op: "list" }));
	};

	const effectiveCwd = (ctx: ExtensionContext): string => effectiveCwdOf(ctx);

	const load = async (ctx: ExtensionContext): Promise<void> => {
		lastCtx = ctx;
		disposed = false;
		announcer.reset();
		cache.reset();
		config = options.config ?? (await loadConfig(ctx.cwd));
		sessionId = options.sessionId ?? ctx.sessionManager.getSessionId();
		if (!config.enabled) {
			cache.clearAll();
			announcer.reset();
			ui.detach();
			return;
		}
		storeDir = await storeDirFor(ctx.cwd);
		const link = await connection();
		// A reload or `/new` re-registers the lease, so the owed set is dropped before its replay.
		await lease(link, sessionId);
		await refresh(link);
		ui.attach(ctx);
		ui.setStatus();
	};

	/**
	 * The session's load, or one more attempt at a load that failed.
	 *
	 * A load runs once per session, and a *failure* is not remembered: one store read that could not
	 * finish would otherwise refuse every call for the life of the process — the shape `config.ts`
	 * already holds for a deferred module, and the reason a daemon that came up late can still be
	 * reached by the next call (`#1203`).
	 */
	const ensureLoaded = async (): Promise<void> => {
		try {
			await loading;
		} catch (error) {
			if (lastCtx === undefined) throw error;
			await (loading = load(lastCtx));
		}
	};

	const start = async (startOptions: StartOptions, ctx: ExtensionContext): Promise<JobRecord> => {
		await ensureLoaded();
		if (!config.enabled) throw new Error("jobs are disabled.");
		// A start before any load takes the store its own working directory names, as the runtime did.
		if (storeDir === "") storeDir = await storeDirFor(ctx.cwd);
		ui.attach(ctx);
		const link = await connection();
		const row = await request<JobRecord>(link, {
			op: "start",
			command: startOptions.command,
			cwd: resolveJobCwd(effectiveCwd(ctx), startOptions.cwd),
			label: startOptions.label,
			wake: startOptions.wake,
			detached: startOptions.detached,
			stdin: startOptions.stdin,
			timeoutMs: startOptions.timeoutMs,
		});
		cache.set(row);
		ui.setStatus();
		return row;
	};

	const logs = async (id: string, lines?: number): Promise<LogResult | undefined> => {
		const link = await connection();
		const reply = await request<LogsResult>(link, { op: "logs", id, lines });
		cache.set(reply.job);
		const formatted = formatLogs(reply.job, reply.lines, LOG_MODEL_CHARS, reply.window);
		return {
			job: reply.job,
			text: formatted.text,
			lines: reply.lines,
			truncated: formatted.truncated,
			more: reply.more,
		};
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
		cache.set(reply.job);
		return { job: reply.job, sent: reply.sent, closed: reply.closed };
	};

	const kill = async (id: string, signal: KillSignal = "SIGTERM"): Promise<KillResult> => {
		const link = await connection();
		const reply = await request<{ job: JobRecord; signalled: boolean; signal?: KillSignal }>(link, {
			op: "kill",
			id,
			signal,
		});
		cache.set(reply.job);
		ui.setStatus();
		return {
			job: reply.job,
			signalled: reply.signalled,
			...(reply.signal === undefined ? {} : { signal: reply.signal }),
		};
	};

	/**
	 * Take a held or detached job. The daemon is the arbiter, so a live owner is its refusal to
	 * give, not this client's guess; the reply is the delivery, so the row is cached and never
	 * owed a second time at the next turn.
	 */
	const claim = async (id: string): Promise<ClaimResult> => {
		const link = await connection();
		try {
			const reply = await request<{ job: JobRecord }>(link, { op: "claim", id });
			cache.set(reply.job);
			cache.forgetUnreported(reply.job.id);
			ui.setStatus();
			return { job: reply.job };
		} catch (error) {
			return { refused: messageOf(error) };
		}
	};

	const clear = async (id: string | undefined, all: boolean): Promise<ClearResult> => {
		const link = await connection();
		try {
			const reply = await request<{ cleared: number }>(link, { op: "clear", id, all });
			if (reply.cleared > 0) {
				const removed = cache.clear(id, all, sessionId);
				if (id !== undefined) waiters.resolve(id);
				else for (const key of removed) waiters.resolve(key);
			}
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
		const row = cache.get(id);
		if (row === undefined) return undefined;
		if (row.status !== "running") return { job: row, timedOut: false, cancelled: false };
		onUpdate?.();
		const outcome = await waitFor(waiters, id, { timeoutMs, signal });
		// The settle frame updated the row before it woke the waiter, so this is the job as it ended.
		return { job: cache.get(id) ?? row, ...outcome };
	};

	const markReported = (ids: Iterable<string>): void => {
		const marked = [...ids];
		if (marked.length === 0) return;
		cache.markReported(marked);
		// The marker is the daemon's to write, and the cache stops naming these now. A write that fails is
		// not a lost report: the next replay names them again and the caller is told at the next turn.
		void connection()
			.then((link) => request<{ reported: number }>(link, { op: "markReported", ids: marked }))
			.catch(() => undefined);
	};

	const setStatus = (ctx: ExtensionContext): void => {
		ui.attach(ctx);
		ui.setStatus();
	};

	const ready = async (): Promise<void> => {
		await ensureLoaded();
		if (!config.enabled) return;
		await (await dialer()).pending();
	};

	const shutdown = async (): Promise<void> => {
		disposed = true;
		waiters.resolveAll();
		(await dialer()).close();
		ui.detach();
	};

	return {
		get config() {
			return config;
		},
		get sessionId() {
			return sessionId;
		},
		load: (ctx) => (loading = load(ctx)),
		ready,
		start,
		list: () => cache.list(sessionId),
		get: (id) => cache.get(id),
		logs,
		send,
		kill,
		claim,
		wait,
		clear,
		pendingCompletions: () => cache.pending(),
		markReported,
		subscribe: (listeners) => announcer.subscribe(listeners),
		setStatus,
		shutdown,
	};
}
