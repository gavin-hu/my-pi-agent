/**
 * Job runtime: the session-scoped job table and the durable record.
 *
 * Owns the in-memory `Job` map and its transitions, and composes the smaller
 * pieces: `child.ts` (a job's process and its output), `clock.ts` (the repaint
 * clock and the reattached-job sweep), `store.ts` (the durable registry),
 * `ui.ts` (status chips), and `waiters.ts`.
 *
 * Registry model: each session is the sole writer of its own
 * `registry-<hash>.json`. `load` merges every session's file and adopts the
 * records of dead peer sessions (so a detached server reattaches and a crashed
 * session's history survives) before reconciling pids. The process seams are
 * injectable so the whole runtime can be driven by a fake child in tests.
 *
 * Concurrency: the runtime assumes the tool is `executionMode: "sequential"`,
 * but job completion is asynchronous, so `finalize` is guarded against running
 * twice and listeners/waiters are removed on cleanup.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { KILL_GRACE_MS } from "../../lib/host/child.ts";
import { abortableSleep } from "../../lib/core/timer.ts";
import { resolveEffectiveCwd } from "../../lib/host/env.ts";
import { createJobChildren, type JobSeams } from "./child.ts";
import type { RepaintClock } from "./clock.ts";
import { DEFAULT_CONFIG, loadConfig, type JobsConfig } from "./config.ts";
import { compareJobs } from "./format.ts";
import { jobsDir, loadRecords, loadRegistries, removeLegacyRegistry, removeRegistry, settleGone } from "./registry.ts";
import { createOwnership, removeSessionMarker } from "./session.ts";
import type {
	Job,
	JobRecord,
	JobStatus,
	JobsRuntime,
	LogResult,
	RuntimeOptions,
	SendOptions,
	SendResult,
	StartOptions,
	WaitResult,
} from "./types.ts";
import { createUiController } from "./ui.ts";
import { createJobStore, type JobStore, toRecord } from "./store.ts";
import { createWaiters, waitFor } from "./waiters.ts";

export type { RuntimeOptions } from "./types.ts";

/**
 * The table runtime's own surface until step 9 deletes it: `JobsRuntime` with the three calls that
 * the client answers over a socket still answered synchronously from the in-memory table.
 */
export type LegacyJobsRuntime = Omit<JobsRuntime, "logs" | "send" | "clear"> & {
	logs(id: string, lines?: number): LogResult | undefined;
	send(id: string, options: SendOptions): SendResult;
	clear(id: string | undefined, all: boolean): { cleared: number; refused?: string };
};

export function createJobsRuntime(options: RuntimeOptions = {}): LegacyJobsRuntime {
	/**
	 * The process seam, loaded when a session first loads the registry.
	 *
	 * Building the runtime is registration: it happens on every Pi start, and
	 * `lib/spawn.ts` pulls `node:child_process` with it. The load itself has to answer
	 * whether recorded pids are alive, so the seam arrives with the first `load`
	 * rather than with the factory — and a runtime whose pids are all its own never
	 * needs the platform's default at all.
	 */
	let seams: Promise<JobSeams> | undefined;
	const jobSeams = (): Promise<JobSeams> => {
		seams ??= Promise.all([import("../../lib/host/spawn.ts"), import("../../lib/core/lines.ts")]).then(
			([spawn, lines]) => ({
				spawn: options.spawn ?? spawn.defaultSpawn,
				liveness: options.liveness ?? spawn.isPidAlive,
				killTree: options.killTree ?? spawn.defaultKillTree,
				startToken: options.startToken ?? spawn.startTokenOf,
				newSplitter: () => new lines.LineSplitter(),
			}),
		);
		return seams;
	};
	/** The seam once it has loaded; every path that asks about a pid has awaited it. */
	let syncSeams: JobSeams | undefined;

	/** Load the seam when it is not here yet, so a pid question can be asked. */
	const openSeam = async (): Promise<void> => {
		syncSeams ??= await jobSeams();
	};

	const now = options.now ?? (() => Date.now());
	const sleep = options.sleep ?? abortableSleep;
	const isWindows = options.isWindows ?? (() => process.platform === "win32");

	// The config is read by `load`, once the session has a cwd; until then the shipped
	// defaults answer, and a test's fixed config overrides both.
	let config: JobsConfig = options.config ?? DEFAULT_CONFIG;
	let jobStore: JobStore | undefined;
	const store = (): JobStore => {
		jobStore ??= createJobStore();
		return jobStore;
	};

	const jobs = new Map<string, Job>();
	const waiters = createWaiters();
	let sessionId = "session";
	let disposed = false;

	/** Jobs this session owns (a dead session's adopted records included). */
	const ownJobs = (): Job[] => [...jobs.values()].filter((job) => job.sessionId === sessionId);

	/** Footer status chips; owns the attached context. */
	const ui = createUiController({ getJobs: ownJobs, getConfig: () => config });

	const effectiveCwd = (ctx: ExtensionContext): string => resolveEffectiveCwd(ctx.cwd);

	const persist = (): void => store().persist(jobs.values());

	/** A fresh line splitter for one job's log, loaded with the seam that starts it. */
	const newSplitter = (): ReturnType<JobSeams["newSplitter"]> => {
		if (syncSeams === undefined) throw new Error("the job process seam is not loaded yet.");
		return syncSeams.newSplitter();
	};

	/** The process seam once it has loaded; a pid question before then answers as it always did. */
	const jobSeam = (): JobSeams | undefined => syncSeams;

	/** The listeners the index arms on session start; `undefined` after shutdown. */
	let onCompleteHandler: ((job: JobRecord) => void) | undefined;
	let onFinishHandler: ((job: JobRecord) => void) | undefined;

	/** Settled before its listener was armed — a load finishes first — and replayed by it. */
	let heldCompletions: JobRecord[] = [];
	let heldWakes: JobRecord[] = [];

	/** Publish a terminal transition unless the runtime is shutting down or was reloaded. */
	const announceComplete = (job: JobRecord): void => {
		if (disposed) return;
		if (onCompleteHandler === undefined) {
			heldCompletions.push(toRecord(job));
			return;
		}
		try {
			onCompleteHandler(toRecord(job));
		} catch {
			// A completion listener must not break the process bookkeeping.
		}
	};

	/** Fire the one wake turn a finished `wake` job asked for, or hold it until one is armed. */
	const wakeIfNeeded = (job: JobRecord): void => {
		if (!job.wake || disposed) return;
		if (onFinishHandler === undefined) {
			heldWakes.push(toRecord(job));
			return;
		}
		try {
			onFinishHandler(job);
		} catch {
			// Wake is best-effort.
		}
	};

	/**
	 * Announce one terminal transition: the completion, then the wake turn it asked for. Every
	 * way a record settles ends here — a close event, a pid observed gone, a peer's leftover
	 * reaped, an orphan killed at load — so no path announces half the pair.
	 */
	const publishSettled = (job: JobRecord): void => {
		announceComplete(job);
		wakeIfNeeded(job);
	};

	/** Move a record to a settled status, resolving any waiters and announcing it. */
	const settle = (
		job: JobRecord,
		patch: { status: JobStatus; exitCode?: number | null; signal?: string | null },
	): void => {
		// A record this session settles is this session's now: the only peer record the
		// table settles is one whose owner is gone, and until it is adopted its completion
		// is reportable by nobody.
		job.sessionId = sessionId;
		job.status = patch.status;
		job.exitCode = patch.exitCode ?? null;
		job.signal = patch.signal ?? null;
		job.finishedAt = now();
		waiters.resolve(job.id);
		publishSettled(job);
	};

	/**
	 * Settle a job whose process is observed gone, recovering its exit code.
	 *
	 * Returns `true` only when the record actually left `running`: `settleGone`
	 * keeps a record with no pid to judge unchanged, and re-announcing that on
	 * every clock tick would be a notification storm.
	 */
	const settleGoneJob = (job: Job): boolean => {
		Object.assign(
			job,
			settleGone(job, {
				isAlive: children.alive,
				tokenMatches: children.owns,
				readExitCode: children.exitCode,
				now: now(),
			}),
		);
		if (job.status === "running") return false;
		publishSettled(job);
		return true;
	};

	const pruneFinished = (): void => {
		// Only this session's records are ours to drop; a live peer manages its own.
		// Prefer dropping already-reported jobs; an unseen completion is only pruned
		// when there is nothing else left.
		const rank = (job: JobRecord): number => (job.seen ? 0 : 1);
		const finished = [...jobs.values()]
			.filter((job) => job.status !== "running" && job.sessionId === sessionId)
			.sort((a, b) => rank(a) - rank(b) || a.startedAt - b.startedAt);
		while (finished.length > config.maxJobs) {
			const job = finished.shift();
			if (!job) break;
			jobs.delete(job.id);
			children.removeArtifacts(job);
		}
	};

	const finalize = (id: string, code: number | null, signal: string | null): void => {
		const job = jobs.get(id);
		if (!children.get(id) || !job || job.status !== "running") return;
		// Commit the child's buffered output, then let its handle go.
		children.flush(job);
		children.dispose(id, { endStream: true });

		const status: JobStatus = signal ? "killed" : code === 0 ? "exited" : "failed";
		settle(job, { status, exitCode: signal ? null : code, signal });
		// The close event already carried the code, so the status file is redundant.
		children.removeStatus(job);

		pruneFinished();
		persist();
		clock?.paint();
		if (!disposed && status === "failed") ui.notifyFailure(job);
	};

	/**
	 * A job's process and its output, over `lib/child.ts`'s supervisor.
	 *
	 * The record's questions — is this pid still ours, what did it exit with, what
	 * does this log say — stay in this module; the handle, the log stream, stdin and
	 * the escalation are the child's.
	 */
	const children = createJobChildren({
		seams: jobSeam,
		store,
		config: () => config,
		now,
		newSplitter,
		table: {
			record: (id) => jobs.get(id),
			ids: () => jobs.keys(),
			insert: (job) => jobs.set(job.id, job),
			settle,
			sessionId: () => sessionId,
			changed: () => {
				persist();
				clock?.paint();
			},
		},
		onSettled: (id, outcome) => {
			if (outcome.kind === "closed") finalize(id, outcome.code, outcome.signal);
			else finalize(id, 1, null);
		},
		onPaint: () => clock?.paint(),
	});

	/**
	 * Who owns a job: `live`, `quiet`, or `gone`, and this session's own marker. `quiet` is
	 * not dead — the heartbeat only ticks while a job runs, so a peer that has finished its
	 * work stops writing one, and reading that as death adopted a live session's records.
	 */
	const ownership = createOwnership({
		directory: () => store().directory(),
		sessionId: () => sessionId,
		now,
		ttlMs: () => config.sessionTtlMs,
		alive: (pid) => children.alive(pid),
		startToken: (pid) => children.startToken(pid),
	});

	/** The clock and the sweep, armed when a session loads: neither is needed to register. */
	let pollExternal: (() => void) | undefined;
	let clock: RepaintClock | undefined;

	/** The session's registry load, so a reader waits rather than reading half a merge. */
	let loading: Promise<void> = Promise.resolve();
	const runtime: LegacyJobsRuntime = {
		get config() {
			return config;
		},
		get sessionId() {
			return sessionId;
		},
		effectiveCwd,
		load: (ctx) => (loading = loadRegistry(ctx)),
		ready: () => loading,
		start,
		list: () => [...jobs.values()].sort(compareJobs).map(toRecord),
		get: (id) => jobs.get(id),
		logs: (id, lines) => children.logs(id, lines),
		send: (id, options) => children.send(id, options),
		kill: (id, signal) => children.kill(id, signal),
		wait,
		clear,
		pendingCompletions,
		markReported,
		runningCount: () => ownJobs().filter((job) => job.status === "running").length,
		setStatus: (ctx) => ui.setStatus(ctx),
		shutdown,
		get onFinish() {
			return onFinishHandler;
		},
		// A load settles its orphans before `session_start` arms this listener, so what it
		// owed is replayed here rather than announced into nothing.
		set onFinish(handler: ((job: JobRecord) => void) | undefined) {
			onFinishHandler = handler;
			if (handler === undefined) return;
			const held = heldWakes;
			heldWakes = [];
			for (const job of held) wakeIfNeeded(job);
		},
		get onComplete() {
			return onCompleteHandler;
		},
		set onComplete(handler: ((job: JobRecord) => void) | undefined) {
			onCompleteHandler = handler;
			if (handler === undefined) return;
			const held = heldCompletions;
			heldCompletions = [];
			for (const job of held) announceComplete(job);
		},
	};

	/**
	 * Each working directory's store, resolved once per runtime.
	 *
	 * The identity is a git call and a load happens on every start and reload, so the answer is kept
	 * — and a failure is not, because a store that could not be opened once is asked again rather
	 * than filed as a truth.
	 */
	const stores = new Map<string, Promise<string>>();
	function storeDirFor(cwd: string): Promise<string> {
		const key = `${cwd}\u0000${config.registryDir ?? ""}`;
		const kept = stores.get(key);
		if (kept !== undefined) return kept;
		const pending = jobsDir(cwd, config.registryDir, options.pi).catch((error: unknown) => {
			stores.delete(key);
			throw error;
		});
		stores.set(key, pending);
		return pending;
	}

	/** Give the store its directory, once per working directory. */
	async function placeStore(ctx: ExtensionContext): Promise<void> {
		if (store().directory() !== "") return;
		store().setDirectory(await storeDirFor(ctx.cwd));
	}

	async function loadRegistry(ctx: ExtensionContext): Promise<void> {
		// The first path that asks whether a recorded pid is alive, and the only one needing `child_process`.
		await openSeam();
		// A reload reuses this runtime after `shutdown`, so reset before re-reading.
		disposed = false;
		// Anything the last session settled unannounced belongs to its table, not this one.
		heldCompletions = [];
		heldWakes = [];
		if (clock === undefined) {
			const { createExternalSweep, createRepaintClock } = await import("./clock.ts");
			/** Poll the jobs this session reattached, which have no `close` event to observe. */
			pollExternal = createExternalSweep({
				records: () => jobs.values(),
				sessionId: () => sessionId,
				ownerPresent: (owner) => ownership.state(owner) !== "gone",
				alive: (pid) => children.alive(pid),
				owns: (job) => children.owns(job),
				settleGone: settleGoneJob,
				settle,
				signal: (pid) => children.signal({ pid }, "SIGTERM"),
				touchMarker: () => ownership.touch(),
				changed: () => {
					pruneFinished();
					persist();
					if (!disposed) ui.paint();
				},
			});

			/**
			 * The repaint clock: the only periodic hook the runtime arms.
			 *
			 * Its tick touches this session's liveness marker, polls the jobs it
			 * reattached, and re-asserts the chip — which is otherwise only set on a job
			 * transition, so anything that clears extension statuses (a session reload,
			 * another UI path) would hide a still-running job's chip.
			 */
			clock = createRepaintClock({
				repaintMs: () => config.repaintMs,
				running: () => [...jobs.values()].some((job) => job.status === "running"),
				disposed: () => disposed,
				touchMarker: () => ownership.touch(),
				tick: () => {
					ownership.touch();
					pollExternal?.();
					ui.setStatus();
				},
				repaint: () => ui.paint(),
			});
		}
		clock?.stop();
		children.disposeAll();
		waiters.resolveAll();

		// The durable registry is keyed by the session's own cwd, not the active
		// worktree root: entering or leaving a worktree mid-session must not move it
		// out from under the records already collected here. Jobs still run in the
		// effective root (`start` uses `effectiveCwd`).
		config = options.config ?? (await loadConfig(ctx.cwd));
		store().setDirectory(await storeDirFor(ctx.cwd));
		sessionId = ctx.sessionManager.getSessionId();
		store().setSession(sessionId);
		ui.attach(ctx);

		// Announce this session, and drop markers for sessions that are gone.
		ownership.touch();
		ownership.prune();

		const { files, counter } = loadRegistries(store().directory());
		store().setCounter(counter);
		const loaded = loadRecords(files, {
			sessionId,
			ownerState: ownership.state,
			process: children,
			now: now(),
		});

		for (const record of loaded.orphans) {
			if (record.pid !== null) children.signal({ pid: record.pid }, "SIGTERM");
			// An orphan killed here is a terminal state like any other, so it is settled the
			// same way — announced, and woken, once `session_start` arms the listeners.
			settle(record, { status: "killed", signal: "SIGTERM" });
		}

		jobs.clear();
		for (const record of loaded.records) {
			const adopted = loaded.deadSessions.has(record.sessionId) ? { ...record, sessionId } : record;
			jobs.set(adopted.id, { ...adopted, owned: false });
		}

		for (const dead of loaded.deadSessions) removeRegistry(store().directory(), dead);
		removeLegacyRegistry(store().directory());
		// Ids now committed to a registry no longer need their reservation.
		store().pruneReservations(jobs.keys());

		pruneFinished();
		persist();
		clock?.paint();
	}

	async function start(startOptions: StartOptions, ctx: ExtensionContext): Promise<Job> {
		if (!config.enabled) throw new Error("jobs are disabled.");
		ui.attach(ctx);
		// A start that races the load waits for it: the load owns the table and the completion
		// listeners, and a job started beside it would be cleared by the load that lands after. Then
		// the store needs a directory — its default is empty, so a session that starts before any load
		// takes the one its own working directory names rather than the process's.
		await loading;
		await placeStore(ctx);
		const cwd = startOptions.cwd ? startOptions.cwd : effectiveCwd(ctx);
		// A start before the registry load still needs the seam; open it rather than refusing.
		await openSeam();
		const job = children.start(startOptions, { cwd, windows: isWindows() });
		persist();
		clock?.paint();
		return job;
	}

	function wait(
		id: string,
		timeoutMs: number | undefined,
		signal: AbortSignal | undefined,
		onUpdate?: () => void,
	): Promise<WaitResult | undefined> {
		const job = jobs.get(id);
		if (!job) return Promise.resolve(undefined);
		if (job.status !== "running") {
			return Promise.resolve({ job, timedOut: false, cancelled: false });
		}
		onUpdate?.();
		// The record is read again at settle time, so the answer carries the job as it
		// finished rather than as it was when the wait began.
		return waitFor(waiters, id, { timeoutMs, signal }).then((outcome) => ({
			job: jobs.get(id) ?? job,
			...outcome,
		}));
	}

	function clear(id: string | undefined, all: boolean): { cleared: number; refused?: string } {
		if (id) {
			const job = jobs.get(id);
			if (!job) return { cleared: 0, refused: `no job "${id}".` };
			if (job.status === "running") return { cleared: 0, refused: `job ${id} is still running; kill it first.` };
			if (job.sessionId !== sessionId) {
				return { cleared: 0, refused: `job ${id} belongs to another live session.` };
			}
			jobs.delete(id);
			waiters.resolve(id);
			children.removeArtifacts(job);
			persist();
			clock?.paint();
			return { cleared: 1 };
		}

		let cleared = 0;
		for (const job of [...jobs.values()]) {
			// A live peer owns its file; its records are not ours to remove.
			if (job.sessionId !== sessionId) continue;
			if (job.status === "running") {
				// Without `all`, running jobs are left alone; with `all`, force-remove them.
				if (!all) continue;
				if (job.pid !== null) children.signal({ pid: job.pid }, "SIGKILL");
				// Drop the handle too: the child will not deliver a `close` we want.
				children.dispose(job.id, { endStream: true });
			}
			jobs.delete(job.id);
			waiters.resolve(job.id);
			children.removeArtifacts(job);
			cleared++;
		}
		persist();
		clock?.paint();
		return { cleared };
	}

	function pendingCompletions(): JobRecord[] {
		// Only our own (or adopted) records are persisted as seen, so only those are
		// reported; a live peer reports its own completions.
		return [...jobs.values()]
			.filter((job) => !job.seen && job.finishedAt !== null && job.sessionId === sessionId)
			.map(toRecord);
	}

	function markReported(ids: Iterable<string>): void {
		let changed = false;
		for (const id of ids) {
			const job = jobs.get(id);
			if (job && !job.seen) {
				job.seen = true;
				changed = true;
			}
		}
		if (changed) persist();
	}

	async function shutdown(): Promise<void> {
		disposed = true;
		clock?.stop();
		const running = [...jobs.values()].filter(
			(job) => job.status === "running" && !job.detached && job.sessionId === sessionId,
		);
		for (const job of running) await children.kill(job.id, "SIGTERM");
		if (running.length > 0) {
			// The grace is the same for every running job, handled or not: a reattached job has
			// no child to watch, so a close-driven wait would SIGKILL it on the heels of its
			// SIGTERM. The cap is the shared default, not a second literal.
			await sleep(Math.min(config.killGraceMs, KILL_GRACE_MS));
		}
		for (const job of running) {
			if (jobs.get(job.id)?.status === "running") await children.kill(job.id, "SIGKILL");
		}
		children.disposeAll();
		waiters.resolveAll();
		persist();
		removeSessionMarker(store().directory(), sessionId);
		ui.detach();
	}

	return runtime;
}
