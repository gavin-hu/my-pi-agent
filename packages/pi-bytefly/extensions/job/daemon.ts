/**
 * A session's job client: its cache of the store's rows, and the surface its tools read.
 *
 * The surface is `JobsRuntime`'s, so the entry swaps one for the other. What moved is where the truth
 * lives: the daemon holds the children and writes the store, so a job is a row pushed over the socket
 * rather than an object this process mutates. Three calls therefore cross the wire and answer later —
 * `logs`, `send` and `clear` — while `list`, `get` and `runningCount` read the cache synchronously.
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
import { DEFAULT_CONFIG, daemonLimitsOf, loadConfig, type JobsConfig } from "./config.ts";
import type { ClientRequest, DialBounds, Dialer, Link } from "./dial.ts";
import type { LogsResult } from "./daemon/logs.ts";
import type { DaemonSpawn } from "./launch.ts";
import { compareJobs, formatLogs } from "./format.ts";
import type { JobEvent } from "./protocol.ts";
import { createStoreResolver } from "./store-dir.ts";
import type {
	ClaimResult,
	Job,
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

	const rows = new Map<string, JobRecord>();
	/** Jobs the daemon says this session has not been told about. */
	const unreported = new Set<string>();
	const waiters = createWaiters();
	const ui = createUiController({
		getJobs: () => rows.values(),
		getConfig: () => config,
		getSessionId: () => sessionId,
	});

	/** The link layer, loaded on the first call that needs a socket, and kept for the session. */
	let links: Promise<Dialer> | undefined;
	let loading: Promise<void> = Promise.resolve();

	let onCompleteHandler: ((job: JobRecord) => void) | undefined;
	let onFinishHandler: ((job: JobRecord) => void) | undefined;
	/** Settled before its listener was armed, and replayed by it. */
	let heldCompletions: JobRecord[] = [];
	let heldWakes: JobRecord[] = [];
	/** Jobs already announced once, so a reconnect's replay does not announce them again. */
	const announced = new Set<string>();

	/** The working directory's store, resolved once per client by `store-dir.ts`. */
	const storeDirFor = createStoreResolver(() => config.registryDir, options.pi);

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

	/** One push, applied to the cache: what this session is owed, one row, or one outcome. */
	const apply = (event: JobEvent): void => {
		if (event.event === "replay") {
			for (const job of event.jobs) {
				// A replay is addressed. A row for another session here is a daemon this build does
				// not trust, and it is not this session's outcome to deliver.
				if (job.sessionId !== sessionId) continue;
				rows.set(job.id, job);
				unreported.add(job.id);
				announce(job);
			}
			return;
		}
		if (event.event === "row") {
			// Every subscriber may cache a row, which is what ends a `wait` on a peer's job.
			rows.set(event.job.id, event.job);
			waiters.resolve(event.job.id);
			ui.setStatus();
			return;
		}
		// The outcome is the delivery, and its address is the whole of who may receive it.
		if (event.job.sessionId !== sessionId) return;
		rows.set(event.job.id, event.job);
		unreported.add(event.job.id);
		announce(event.job);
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

	const effectiveCwd = (ctx: ExtensionContext): string => effectiveCwdOf(ctx);

	const load = async (ctx: ExtensionContext): Promise<void> => {
		lastCtx = ctx;
		disposed = false;
		announced.clear();
		unreported.clear();
		heldCompletions = [];
		heldWakes = [];
		config = options.config ?? (await loadConfig(ctx.cwd));
		sessionId = options.sessionId ?? ctx.sessionManager.getSessionId();
		if (!config.enabled) {
			rows.clear();
			unreported.clear();
			heldCompletions = [];
			heldWakes = [];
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

	const pendingCompletions = (): JobRecord[] =>
		[...unreported].flatMap((id) => {
			const row = rows.get(id);
			return row === undefined ? [] : [row];
		});

	const start = async (startOptions: StartOptions, ctx: ExtensionContext): Promise<Job> => {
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
		rows.set(row.id, row);
		ui.setStatus();
		return asJob(row);
	};

	const logs = async (id: string, lines?: number): Promise<LogResult | undefined> => {
		const link = await connection();
		const reply = await request<LogsResult>(link, { op: "logs", id, lines });
		rows.set(reply.job.id, reply.job);
		const job = asJob(reply.job);
		const formatted = formatLogs(job, reply.lines, LOG_MODEL_CHARS, reply.window);
		return { job, text: formatted.text, lines: reply.lines, truncated: formatted.truncated, more: reply.more };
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

	const kill = async (id: string, signal: KillSignal = "SIGTERM"): Promise<KillResult> => {
		const link = await connection();
		const reply = await request<{ job: JobRecord; signalled: boolean; signal?: KillSignal }>(link, {
			op: "kill",
			id,
			signal,
		});
		rows.set(reply.job.id, reply.job);
		ui.setStatus();
		return {
			job: asJob(reply.job),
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
			rows.set(reply.job.id, reply.job);
			unreported.delete(reply.job.id);
			ui.setStatus();
			return { job: asJob(reply.job) };
		} catch (error) {
			return { refused: messageOf(error) };
		}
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
		effectiveCwd,
		load: (ctx) => (loading = load(ctx)),
		ready,
		start,
		list: () => [...rows.values()].sort((a, b) => compareJobs(a, b, sessionId)),
		get: (id) => {
			const row = rows.get(id);
			return row === undefined ? undefined : asJob(row);
		},
		logs,
		send,
		kill,
		claim,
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
