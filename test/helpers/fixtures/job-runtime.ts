/**
 * A `JobsRuntime` double: the client's surface over an in-memory table.
 *
 * The daemon client is the surface the entry now builds, so a suite drives the tool and the
 * reporter against this table rather than a spawned child. It keeps the client's split — `logs`,
 * `send` and `clear` answer later, everything else reads the table — and exposes only the moves
 * the suites make: append output, settle a job, seed an unreported record before the session arms
 * its listeners, and hold a load so a command's `ready` can be observed waiting.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { DEFAULT_CONFIG, type JobsConfig } from "@gavin-hu/pi-bytefly/extensions/job/config.ts";
import { compareJobs, formatLogs, tailLines } from "@gavin-hu/pi-bytefly/extensions/job/format.ts";
import jobs from "@gavin-hu/pi-bytefly/extensions/job/index.ts";
import { TOOL_NAME } from "@gavin-hu/pi-bytefly/extensions/job/tools.ts";
import type {
	ClaimResult,
	Job,
	JobRecord,
	JobsRuntime,
	KillSignal,
	LogResult,
	SendOptions,
	SendResult,
	StartOptions,
	WaitResult,
} from "@gavin-hu/pi-bytefly/extensions/job/types.ts";
import { createUiController } from "@gavin-hu/pi-bytefly/extensions/job/ui.ts";
import { createWaiters, waitFor } from "@gavin-hu/pi-bytefly/extensions/job/waiters.ts";
import { resolveEffectiveCwd } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { sanitizeUntrustedLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { createFakePi } from "../fakes.ts";
import { makeCtx } from "./job.ts";

/** Characters of a job's log a model-facing tail may carry, as the client's own render does. */
const MODEL_LOG_CHARS = 16 * 1024;

type Listener = (job: JobRecord) => void;

interface FakeJobRuntimeOptions {
	config?: Partial<JobsConfig>;
	/** Fixed session id; the fixture context's `s1` otherwise. */
	sessionId?: string;
}

export interface FakeJobRuntime extends JobsRuntime {
	/** The options each `start` was handed, in call order. */
	readonly starts: StartOptions[];
	/** The signals each `kill` sent, in call order. */
	readonly kills: Array<{ id: string; signal: KillSignal }>;
	/** The payloads each `send` wrote, in call order. */
	readonly writes: Array<{ id: string; text: string }>;
	/** Append program output, split and sanitized the way a log reader does. */
	write(id: string, text: string): void;
	/** Settle a job as its child closing with `code` (or a signal) would. */
	finish(id: string, code?: number | null, signal?: string | null): void;
	/** Seed a record as a replay would, announcing it if it is already settled. */
	seed(record: JobRecord): void;
	/** Hold the next load; a command typed now waits on `ready`. */
	holdLoad(): void;
	releaseLoad(): void;
}

/** Build one client-surface fake over an empty table. */
export function createFakeJobRuntime(options: FakeJobRuntimeOptions = {}): FakeJobRuntime {
	const config: JobsConfig = { ...DEFAULT_CONFIG, ...options.config };
	const rows = new Map<string, Job>();
	const logs = new Map<string, string[]>();
	const buffers = new Map<string, string>();
	const unreported = new Set<string>();
	const closed = new Set<string>();
	const waiters = createWaiters();
	const ui = createUiController({
		getJobs: () => rows.values(),
		getConfig: () => config,
		getSessionId: () => sessionId,
	});
	const starts: StartOptions[] = [];
	const kills: Array<{ id: string; signal: KillSignal }> = [];
	const writes: Array<{ id: string; text: string }> = [];
	let sessionId = options.sessionId ?? "s1";
	let counter = 0;
	let disposed = false;
	let loading: Promise<void> = Promise.resolve();
	let gate: { promise: Promise<void>; release: () => void } | undefined;
	let onCompleteHandler: Listener | undefined;
	let onFinishHandler: Listener | undefined;
	let heldCompletions: JobRecord[] = [];
	let heldWakes: JobRecord[] = [];

	const snapshot = (job: Job): Job => ({ ...job });

	/** One settled job, told to the listeners the index arms after the session loads. */
	const announce = (job: Job): void => {
		if (disposed) return;
		const record = snapshot(job);
		if (onCompleteHandler === undefined) heldCompletions.push(record);
		else onCompleteHandler(record);
		if (!job.wake) return;
		if (onFinishHandler === undefined) heldWakes.push(record);
		else onFinishHandler(record);
	};

	const settle = (id: string, code: number | null, signal: string | null): void => {
		const job = rows.get(id);
		if (job === undefined || job.status !== "running") return;
		job.status = signal === null ? (code === 0 ? "exited" : "failed") : "killed";
		job.exitCode = signal === null ? code : null;
		job.signal = signal;
		job.finishedAt = job.startedAt + 10;
		job.pid = null;
		unreported.add(id);
		waiters.resolve(id);
		announce(job);
		ui.setStatus();
	};

	const nextId = (): string => {
		do counter++;
		while (rows.has(`j${counter}`));
		return `j${counter}`;
	};

	const effectiveCwd = (ctx: ExtensionContext): string => resolveEffectiveCwd(ctx.cwd);

	const start = async (startOptions: StartOptions, ctx: ExtensionContext): Promise<Job> => {
		if (!config.enabled) throw new Error("jobs are disabled.");
		await loading;
		ui.attach(ctx);
		const id = nextId();
		const job: Job = {
			id,
			label: sanitizeUntrustedLine(startOptions.label ?? startOptions.command),
			command: startOptions.command,
			cwd: startOptions.cwd ?? effectiveCwd(ctx),
			pid: 4000 + counter,
			status: "running",
			exitCode: null,
			signal: null,
			startedAt: 1000 + counter,
			finishedAt: null,
			logPath: `/tmp/${id}.log`,
			droppedBytes: 0,
			detached: startOptions.detached ?? config.detachedByDefault,
			wake: startOptions.wake ?? false,
			stdin: startOptions.stdin ?? false,
			sessionId,
			seen: false,
			held: false,
			lastLine: "",
			statusPath: null,
			startToken: null,
			owned: true,
		};
		rows.set(id, job);
		logs.set(id, []);
		starts.push(startOptions);
		ui.setStatus();
		return snapshot(job);
	};

	const write = (id: string, text: string): void => {
		const buffered = `${buffers.get(id) ?? ""}${text}`;
		const parts = buffered.split("\n");
		buffers.set(id, parts.pop() ?? "");
		const lines = logs.get(id) ?? [];
		for (const part of parts) lines.push(sanitizeUntrustedLine(part));
		logs.set(id, lines);
		const job = rows.get(id);
		if (job !== undefined && lines.length > 0) job.lastLine = lines.at(-1) ?? "";
	};

	const readLogs = async (id: string, count?: number): Promise<LogResult | undefined> => {
		const job = rows.get(id);
		if (job === undefined) throw new Error(`no job "${id}".`);
		const all = logs.get(id) ?? [];
		const tail = count === undefined ? all : tailLines(all, count);
		const formatted = formatLogs(job, tail, MODEL_LOG_CHARS);
		return {
			job: snapshot(job),
			text: formatted.text,
			lines: tail,
			truncated: formatted.truncated,
			more: tail.length < all.length,
		};
	};

	const send = async (id: string, sendOptions: SendOptions): Promise<SendResult> => {
		const job = rows.get(id);
		if (job === undefined) throw new Error(`no job "${id}".`);
		if (job.status !== "running") throw new Error(`job ${id} is ${job.status}; stdin is closed.`);
		if (!job.stdin) throw new Error(`job ${id} was not started with stdin; restart it with \`stdin: true\`.`);
		if (closed.has(id)) throw new Error(`job ${id} closed its stdin.`);
		const input = sendOptions.input ?? "";
		const payload = input && sendOptions.newline !== false ? `${input}\n` : input;
		if (payload !== "") writes.push({ id, text: payload });
		if (sendOptions.eof === true) closed.add(id);
		return { job: snapshot(job), sent: input.length, closed: sendOptions.eof === true };
	};

	const kill = async (id: string, signal: KillSignal = "SIGTERM"): Promise<Job | undefined> => {
		const job = rows.get(id);
		if (job === undefined) return undefined;
		if (job.status !== "running") return snapshot(job);
		kills.push({ id, signal });
		settle(id, null, signal);
		const killed = rows.get(id);
		return killed === undefined ? undefined : snapshot(killed);
	};

	const wait = async (
		id: string,
		timeoutMs: number | undefined,
		signal: AbortSignal | undefined,
		onUpdate?: () => void,
	): Promise<WaitResult | undefined> => {
		const job = rows.get(id);
		if (job === undefined) return undefined;
		if (job.status !== "running") return { job: snapshot(job), timedOut: false, cancelled: false };
		onUpdate?.();
		const outcome = await waitFor(waiters, id, { timeoutMs, signal });
		const settled = rows.get(id) ?? job;
		return { job: snapshot(settled), ...outcome };
	};

	const removeRow = (id: string): void => {
		rows.delete(id);
		logs.delete(id);
		buffers.delete(id);
		closed.delete(id);
		unreported.delete(id);
		waiters.resolve(id);
	};

	/**
	 * The client's claim over the table: the double has no leases, so the two refusals it can state are
	 * an unknown id and one that is already this session's — a live owner needs a socket to ask.
	 */
	const claim = async (id: string): Promise<ClaimResult> => {
		const job = rows.get(id);
		if (job === undefined) return { refused: `no job "${id}".` };
		if (job.sessionId === sessionId) return { refused: `${id} is already this session's.` };
		const claimed: Job = { ...job, sessionId, held: false, seen: job.finishedAt !== null };
		rows.set(id, claimed);
		unreported.delete(id);
		ui.setStatus();
		return { job: snapshot(claimed) };
	};

	const clear = async (id: string | undefined, all: boolean): Promise<{ cleared: number; refused?: string }> => {
		if (id !== undefined) {
			const job = rows.get(id);
			if (job === undefined) return { cleared: 0, refused: `no job "${id}".` };
			if (job.status === "running") return { cleared: 0, refused: `job ${id} is still running; kill it first.` };
			removeRow(id);
			ui.setStatus();
			return { cleared: 1 };
		}
		let cleared = 0;
		for (const [key, job] of [...rows]) {
			if (job.sessionId !== sessionId) continue;
			if (job.status === "running" && !all) continue;
			removeRow(key);
			cleared++;
		}
		if (cleared > 0) ui.setStatus();
		return { cleared };
	};

	const pendingCompletions = (): JobRecord[] =>
		[...unreported].flatMap((id) => {
			const row = rows.get(id);
			return row === undefined ? [] : [snapshot(row)];
		});

	const markReported = (ids: Iterable<string>): void => {
		for (const id of ids) {
			unreported.delete(id);
			const row = rows.get(id);
			if (row !== undefined) row.seen = true;
		}
	};

	const runningCount = (): number =>
		[...rows.values()].filter((row) => row.status === "running" && row.sessionId === sessionId).length;

	const load = async (ctx: ExtensionContext): Promise<void> => {
		disposed = false;
		sessionId = options.sessionId ?? ctx.sessionManager.getSessionId();
		if (gate !== undefined) await gate.promise;
		ui.attach(ctx);
		ui.setStatus();
	};

	const shutdown = async (): Promise<void> => {
		disposed = true;
		waiters.resolveAll();
		ui.detach();
	};

	const seed = (record: JobRecord): void => {
		const job: Job = { ...record, owned: false };
		rows.set(job.id, job);
		logs.set(job.id, []);
		if (job.finishedAt === null) return;
		unreported.add(job.id);
		announce(job);
	};

	const holdLoad = (): void => {
		let release = (): void => {};
		const promise = new Promise<void>((resolve) => {
			release = () => resolve();
		});
		gate = { promise, release };
	};

	const releaseLoad = (): void => {
		gate?.release();
		gate = undefined;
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
		ready: async () => {
			await loading;
		},
		start,
		list: () => [...rows.values()].sort(compareJobs),
		get: (id) => {
			const row = rows.get(id);
			return row === undefined ? undefined : snapshot(row);
		},
		logs: readLogs,
		send,
		kill,
		claim,
		wait,
		clear,
		pendingCompletions,
		markReported,
		runningCount,
		setStatus: (ctx) => {
			ui.attach(ctx);
			ui.setStatus();
		},
		shutdown,
		get onFinish() {
			return onFinishHandler;
		},
		set onFinish(handler: Listener | undefined) {
			onFinishHandler = handler;
			if (handler === undefined) return;
			const held = heldWakes;
			heldWakes = [];
			for (const job of held) handler(job);
		},
		get onComplete() {
			return onCompleteHandler;
		},
		set onComplete(handler: Listener | undefined) {
			onCompleteHandler = handler;
			if (handler === undefined) return;
			const held = heldCompletions;
			heldCompletions = [];
			for (const job of held) handler(job);
		},
		starts,
		kills,
		writes,
		write,
		finish: (id, code = 0, signal = null) => settle(id, code, signal),
		seed,
		holdLoad,
		releaseLoad,
	};
}

/**
 * The job tool on a fake runtime, the way tools.test.ts and transcript.test.ts drive it: one
 * `cleanup()` per file, one `setup()` per case. Owned here because both suites call the tool
 * rather than the runtime, and a body copied into both is what the shared-helper guard fails.
 */
export function makeFakeJobToolSuite() {
	const live: FakeJobRuntime[] = [];
	return {
		cleanup: () => {
			for (const runtime of live.splice(0)) void runtime.shutdown();
		},
		setup: async () => {
			const runtime = createFakeJobRuntime();
			live.push(runtime);
			const { pi, tools } = createFakePi();
			jobs(pi, { runtime });
			const { ctx } = makeCtx();
			await runtime.load(ctx);
			const tool = tools.get(TOOL_NAME);
			if (tool === undefined) throw new Error("the job tool was not registered");
			const call = (params: Record<string, unknown>) => tool.execute("t", params, undefined, undefined, ctx);
			return { runtime, tool, call, ctx };
		},
	};
}
