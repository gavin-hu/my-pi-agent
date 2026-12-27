/**
 * The daemon: one process binds the store, and a connection is a lease on it.
 *
 * Binding the socket is the mutex, so there is one writer per store and no merge to reconcile; a
 * connection that has `subscribe`d names the session it acts for, and its close is that session
 * ending. Every op is a frame answered under its own `seq`, and the pushes are events: a `replay`
 * on subscribe, a `row` to every subscriber when a job ends, and an `outcome` only to the session
 * the job is addressed to.
 *
 * What the daemon owns is the handles — log descriptors and children — and what it writes is the
 * store's three files. That split makes a session quitting a policy question rather than a
 * lifetime: `detached` says whether the job outlives its lease, and a job with neither is
 * signalled here instead of watched for a heartbeat elsewhere.
 *
 * Nothing here reaches for the host: a child, a timer, and each seam come from `lib/`, so a suite
 * drives the whole surface over a real socket with no real child.
 */

import type { Socket } from "node:net";
import { defaultTimer, type ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import {
	type KillTreeFn,
	type LivenessFn,
	type SpawnFn,
	type StartTokenFn,
	defaultKillTree,
	defaultSpawn,
	isPidAlive,
	startTokenOf,
} from "@gavin-hu/pi-bytefly/lib/host/spawn.ts";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { sanitizeUntrustedLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { jobdPidPath, jobdSocketPath, statusPathFor } from "../paths.ts";
import type { JobRecord } from "../types.ts";
import {
	LIMITS_ENV,
	PROTOCOL_VERSION,
	type JobEvent,
	type JobFrame,
	type JobReply,
	type JobRequest,
	createFrameReader,
	decodeFrame,
	encodeFrame,
} from "../protocol.ts";
import { claimAddress, type AddressOptions, type DaemonAddress } from "./address.ts";
import { adoptHandler, adoptOptions, adoptRunning, createSettler } from "./adopt.ts";
import { claimJob } from "./claim.ts";
import { importLegacy } from "./import.ts";
import { logsOf, openJobLog, type JobLog } from "./logs.ts";
import { createProcesses, type Processes, type StartedProcess } from "./processes.ts";
import { createRecords, type JobExit, type JobFacts, type JobRecords } from "./records.ts";
import { createRowReader, type RowReader } from "./rows.ts";

/** The numbers a daemon runs with when its launcher says nothing. */
export const DAEMON_LIMITS: DaemonLimits = {
	maxRunning: 8,
	maxJobs: 20,
	maxLogLines: 100,
	maxLogBytes: 8 * 1024 * 1024,
	killGraceMs: 5000,
	daemonIdleMs: 60_000,
	detachedByDefault: false,
	wakeOnFinish: false,
};

/** The policy one daemon applies to its store. */
export interface DaemonLimits {
	/** Live jobs at which a `start` is refused. */
	maxRunning: number;
	/** Settled jobs the store keeps before the oldest go. */
	maxJobs: number;
	/** Lines a `logs` reply carries when the request names no count. */
	maxLogLines: number;
	/** Bytes one log segment may reach before a trim; 0 keeps it unbounded. */
	maxLogBytes: number;
	/** Grace before a SIGTERM escalates to SIGKILL. */
	killGraceMs: number;
	/** Quiet time with no job and no connection, after which the daemon leaves. */
	daemonIdleMs: number;
	/** Whether a `start` that does not say outlives the session that asked for it. */
	detachedByDefault: boolean;
	/** Wake the agent with one triggered turn when a job finishes, unless the call says otherwise. */
	wakeOnFinish: boolean;
}

/** The fields a launcher may hand over through `LIMITS_ENV`, in the order the section states them. */
const LIMIT_KEYS = ["maxRunning", "maxJobs", "maxLogLines", "maxLogBytes", "killGraceMs", "daemonIdleMs"] as const;

/** The fields a launcher may hand over as booleans. */
const LIMIT_FLAGS = ["detachedByDefault", "wakeOnFinish"] as const;

/** The limits from a launcher's JSON: a field that is missing or unusable keeps `DAEMON_LIMITS`. */
export function limitsFromEnv(env: NodeJS.ProcessEnv): DaemonLimits {
	const limits: DaemonLimits = { ...DAEMON_LIMITS };
	const raw = env[LIMITS_ENV];
	if (raw === undefined || raw === "") return limits;
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return limits;
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return limits;
	const record = parsed as Record<string, unknown>;
	for (const key of LIMIT_KEYS) {
		const value = record[key];
		if (typeof value === "number" && Number.isInteger(value) && value >= 0) limits[key] = value;
	}
	for (const key of LIMIT_FLAGS) {
		const value = record[key];
		if (typeof value === "boolean") limits[key] = value;
	}
	return limits;
}

/** The seams a suite doubles: the spawn, the tree kill, the clock, the timer, and the daemon's own pid. */
export interface DaemonSeams {
	spawn: SpawnFn;
	killTree: KillTreeFn;
	now(): number;
	arm: ArmTimer;
	startToken: StartTokenFn;
	/** The environment a child is handed. */
	env: NodeJS.ProcessEnv;
	/** The daemon's working directory, used when a `start` names none. */
	cwd(): string;
	/** Whether a pid still runs, for a legacy record the import finds without one. */
	alive: LivenessFn;
}

/** The real seams, so a launcher needs no adapter. */
export function defaultDaemonSeams(): DaemonSeams {
	return {
		spawn: defaultSpawn,
		killTree: defaultKillTree,
		now: () => Date.now(),
		arm: defaultTimer,
		startToken: startTokenOf,
		env: process.env,
		cwd: () => process.cwd(),
		alive: isPidAlive,
	};
}

export interface DaemonOptions {
	/** The store directory the daemon owns. */
	dir: string;
	/** The build that answers, written to the pid file. */
	version: string;
	limits?: Partial<DaemonLimits>;
	seams?: Partial<DaemonSeams>;
	/** Override the address; defaults to this store's own. */
	socketPath?: string;
	/** Called once when the last connection and job have been gone for `daemonIdleMs`. */
	onIdle?: () => void;
}

export interface Daemon {
	readonly socketPath: string;
	readonly pidPath: string;
	/** Bind the socket and publish the pid file; throws when a daemon already answers there. */
	listen(): Promise<void>;
	/** Leave: stop accepting, end every connection, close every descriptor; idempotent. */
	close(): Promise<void>;
}

/** One socket, the frames it has yet to answer, and the session it acts for once it subscribes. */
interface Connection {
	socket: Socket;
	reader: ReturnType<typeof createFrameReader>;
	/** Set by `subscribe`; the lease, and the session a `markReported` or a disconnect speaks for. */
	sessionId: string | null;
	/** One answer at a time, so a connection's replies leave in the order its lines arrived. */
	chain: Promise<void>;
}

/** Every op answered from the store: `subscribe` is answered by the connection itself. */
type StoreRequest = Exclude<JobRequest, { op: "subscribe" }>;

/** What one op answered: the result its reply carries, or the sentence saying why not. */
type Outcome = { ok: true; result?: unknown } | { ok: false; refusal: string };

export function createDaemon(options: DaemonOptions): Daemon {
	const { dir } = options;
	const limits: DaemonLimits = { ...DAEMON_LIMITS, ...options.limits };
	const seams: DaemonSeams = { ...defaultDaemonSeams(), ...options.seams };
	const socketPath = options.socketPath ?? jobdSocketPath(dir);
	const pidPath = jobdPidPath(dir);
	const records: JobRecords = createRecords(dir);
	/** The log descriptor the daemon keeps per running job, so a trim needs no rename. */
	const logs = new Map<string, JobLog>();
	/** Jobs this daemon holds a live child for; the store's unsettled rows may outlive a crash. */
	const running = new Set<string>();
	const connections = new Set<Connection>();
	/** An exit a job wrote before its `meta.json` landed, flushed by the start that publishes it. */
	const early = new Map<string, JobExit>();
	let idleCancel: (() => void) | undefined;
	let closed = false;

	/** Whether a connection here holds this session's lease, so its outcomes are not held. */
	const leased = (sessionId: string): boolean => {
		for (const conn of connections) if (conn.sessionId === sessionId) return true;
		return false;
	};

	const processes: Processes = createProcesses(
		{
			spawn: seams.spawn,
			killTree: seams.killTree,
			now: seams.now,
			graceMs: () => limits.killGraceMs,
			arm: seams.arm,
			isWindows: () => process.platform === "win32",
		},
		{
			settled: (id, exit) => {
				early.set(id, exit);
				return flushExit(id);
			},
		},
	);

	const rowOf: RowReader = createRowReader({
		records,
		openLog: (id) => logs.get(id),
		maxLogBytes: () => limits.maxLogBytes,
		leased,
	});

	const write = (conn: Connection, frame: JobFrame): void => {
		if (conn.socket.destroyed || !conn.socket.writable) return;
		conn.socket.write(encodeFrame(frame));
	};

	const reply = (conn: Connection, seq: number, result: unknown): void => {
		const frame: JobReply = { v: PROTOCOL_VERSION, seq, ok: true, result };
		write(conn, frame);
	};

	const refuse = (conn: Connection, seq: number, refusal: string): void => {
		const frame: JobReply = { v: PROTOCOL_VERSION, seq, ok: false, refusal };
		write(conn, frame);
	};

	const push = (conn: Connection, event: JobEvent): void => {
		write(conn, event);
	};

	/**
	 * A job's ending: the row to every subscriber, which is a cache update, and the outcome to the
	 * one session it is addressed to, which is the delivery. Both frames are this daemon's; only
	 * the second may raise a turn, so the two cannot be one push.
	 */
	const broadcastRow = (job: JobRecord): void => {
		for (const conn of connections) {
			if (conn.sessionId === null) continue;
			push(conn, { v: PROTOCOL_VERSION, event: "row", job });
		}
	};

	const announce = (job: JobRecord): void => {
		broadcastRow(job);
		for (const conn of connections) {
			if (conn.sessionId === job.sessionId) push(conn, { v: PROTOCOL_VERSION, event: "outcome", job });
		}
	};

	const cancelIdle = (): void => {
		idleCancel?.();
		idleCancel = undefined;
	};

	const adopt = () => adoptOptions(dir, seams.alive, seams.startToken, seams.now());
	/** Settle one row no handle here can reap, and tell the store's readers when it settled. */
	const settleUnheld = adoptHandler(adopt, records, (adopted) => announce(rowOf(adopted)));
	/** Settle the rows no handle here closes, each second, while any row still reads `running`. */
	const settler = createSettler({
		options: adopt,
		records,
		holds: processes.holds,
		settled: (adopted) => announce(rowOf(adopted)),
		arm: seams.arm,
		maxJobs: limits.maxJobs,
		now: seams.now,
		kill: (pid, signal) => seams.killTree(pid, signal, signal === "SIGKILL"),
		graceMs: limits.killGraceMs,
	});
	/** Arm the idle exit, or clear it: a job and a connection are each a reason to stay. */
	const scheduleIdle = (): void => {
		cancelIdle();
		if (closed || connections.size > 0 || running.size > 0) return;
		idleCancel = seams.arm(limits.daemonIdleMs, () => {
			idleCancel = undefined;
			options.onIdle?.();
		});
	};

	/**
	 * Write a job's exit once its facts are on disk, then tell the store's readers: a child can close
	 * before the `meta.json` of the start that spawned it has landed, and the exit waits for it.
	 */
	const flushExit = async (id: string): Promise<void> => {
		const exit = early.get(id);
		if (exit === undefined) return;
		if ((await records.read(id)) === undefined) return;
		early.delete(id);
		if (!(await records.settle(id, exit))) return;
		running.delete(id);
		const log = logs.get(id);
		if (log !== undefined) {
			log.close();
			logs.delete(id);
		}
		processes.forget(id);
		const stored = await records.read(id);
		if (stored !== undefined) announce(rowOf(stored));
		// A prune that cannot write is a row kept one settle longer, not this reap's failure to report.
		await records.prune(limits.maxJobs).catch(() => []);
		scheduleIdle();
	};

	/** A session that has gone: keep what it asked to keep, and signal the rest. */
	const release = async (conn: Connection): Promise<void> => {
		const sessionId = conn.sessionId;
		if (sessionId === null) {
			scheduleIdle();
			return;
		}
		for (const stored of await records.list()) {
			if (stored.owner !== sessionId) continue;
			if (stored.facts.detached || stored.exit !== null) continue;
			// The close event writes the exit as killed; signalling here only starts that.
			processes.kill(stored.facts.id, "SIGTERM");
		}
		scheduleIdle();
	};

	/** The settled jobs this session is owed: addressed to it, and unacknowledged. */
	const pendingFor = async (sessionId: string): Promise<JobRecord[]> => {
		const jobs = await records.list();
		return jobs.filter((job) => job.exit !== null && !job.acked && job.owner === sessionId).map(rowOf);
	};

	const startJob = async (conn: Connection, request: Extract<JobRequest, { op: "start" }>): Promise<Outcome> => {
		const sessionId = conn.sessionId;
		if (sessionId === null) return { ok: false, refusal: "start needs a session: subscribe first." };
		if (running.size >= limits.maxRunning) {
			return {
				ok: false,
				refusal: `the store already runs ${limits.maxRunning} jobs; wait for one to finish, or raise job.maxRunning.`,
			};
		}
		const id = await records.reserve();
		let log: JobLog;
		try {
			log = openJobLog(records.pathOf(id), () => limits.maxLogBytes);
		} catch (error) {
			await records.remove(id);
			return { ok: false, refusal: `could not open ${id}'s log: ${messageOf(error)}` };
		}
		const cwd = request.cwd ?? seams.cwd();
		const deadlineAt = request.timeoutMs === undefined ? null : seams.now() + request.timeoutMs;
		const stdin = request.stdin === true;
		let started: StartedProcess;
		try {
			started = processes.start({
				id,
				command: request.command,
				cwd,
				env: seams.env,
				logFd: log.fd,
				statusPath: statusPathFor(dir, id),
				stdin,
				deadlineAt,
			});
		} catch (error) {
			log.close();
			await records.remove(id);
			return { ok: false, refusal: messageOf(error) };
		}
		const facts: JobFacts = {
			id,
			command: request.command,
			cwd,
			// A label is one sanitized line; the row that draws it clips it to its width.
			label: sanitizeUntrustedLine((request.label ?? "").trim()) || sanitizeUntrustedLine(request.command),
			startedAt: seams.now(),
			pid: started.pid,
			startToken: started.pid === null ? null : (seams.startToken(started.pid) ?? null),
			detached: request.detached ?? limits.detachedByDefault,
			wake: request.wake ?? limits.wakeOnFinish,
			stdin,
			sessionId,
			deadlineAt,
		};
		running.add(id);
		logs.set(id, log);
		try {
			await records.writeMeta(facts);
		} catch (error) {
			processes.kill(id, "SIGKILL");
			processes.forget(id);
			running.delete(id);
			logs.delete(id);
			log.close();
			await records.remove(id);
			return { ok: false, refusal: `could not write ${id}'s record: ${messageOf(error)}` };
		}
		await flushExit(id);
		const stored = await records.read(id);
		if (stored === undefined) return { ok: false, refusal: `${id} ended before its record was written.` };
		const row = rowOf(stored);
		broadcastRow(row);
		return { ok: true, result: row };
	};

	const killJob = async (request: Extract<JobRequest, { op: "kill" }>): Promise<Outcome> => {
		const stored = await records.read(request.id);
		if (stored === undefined) return { ok: false, refusal: `no job ${request.id} in this store.` };
		if (stored.exit !== null) {
			return { ok: false, refusal: `job ${request.id} is ${stored.exit.status}; there is nothing to kill.` };
		}
		if (!processes.holds(request.id)) {
			const adopted = await settleUnheld(stored);
			if (adopted.exit === null) {
				return { ok: false, refusal: `job ${request.id} is not running in this daemon.` };
			}
			return { ok: true, result: { job: rowOf(adopted), signal: request.signal ?? "SIGTERM" } };
		}
		const signal = request.signal ?? "SIGTERM";
		processes.kill(request.id, signal);
		return { ok: true, result: { job: rowOf(stored), signal } };
	};

	/**
	 * Drop finished jobs: one by id, this session's when the request names none, and any settled
	 * job when it says `all`.
	 *
	 * A running job is refused rather than force-dropped: the daemon holds its handle, so a row
	 * removed under it would leave a child nobody owns, which is the case `kill` exists for.
	 */
	const clearJobs = async (conn: Connection, request: Extract<JobRequest, { op: "clear" }>): Promise<Outcome> => {
		const sessionId = conn.sessionId;
		if (request.id === undefined && request.all !== true && sessionId === null) {
			return { ok: false, refusal: "clear needs a session: subscribe first, or say all: true." };
		}
		const stored = await records.list();
		const targets =
			request.id === undefined
				? stored.filter((job) => job.exit !== null && (request.all === true || job.owner === sessionId))
				: stored.filter((job) => job.facts.id === request.id);
		if (request.id !== undefined && targets.length === 0) {
			return { ok: false, refusal: `no job ${request.id} in this store.` };
		}
		if (request.id !== undefined && targets[0]?.owner !== sessionId) {
			return { ok: false, refusal: `job ${request.id} belongs to another session; claim it first.` };
		}
		for (const job of targets) {
			if (job.exit !== null) continue;
			const adopted = await settleUnheld(job);
			if (adopted.exit === null) {
				return { ok: false, refusal: `job ${job.facts.id} is still running; kill it first.` };
			}
		}
		for (const job of targets) await records.remove(job.facts.id);
		return { ok: true, result: { cleared: targets.length } };
	};

	const handle = async (conn: Connection, request: StoreRequest): Promise<Outcome> => {
		switch (request.op) {
			case "start":
				return startJob(conn, request);
			case "list":
				return { ok: true, result: (await records.list()).map(rowOf) };
			case "status": {
				const stored = await records.read(request.id);
				if (stored === undefined) return { ok: false, refusal: `no job ${request.id} in this store.` };
				return { ok: true, result: rowOf(stored) };
			}
			case "logs":
				return logsOf(
					{
						records,
						openLog: (id) => logs.get(id),
						rowOf,
						maxLogLines: limits.maxLogLines,
						maxLogBytes: limits.maxLogBytes,
					},
					request,
				);
			case "send": {
				const outcome = processes.send(request.id, request.input ?? "", {
					newline: request.newline,
					eof: request.eof,
				});
				if (!outcome.ok) return { ok: false, refusal: outcome.refusal };
				const stored = await records.read(request.id);
				if (stored === undefined) return { ok: false, refusal: `no job ${request.id} in this store.` };
				return { ok: true, result: { job: rowOf(stored), sent: outcome.sent, closed: outcome.closed } };
			}
			case "kill":
				return killJob(request);
			case "clear":
				return clearJobs(conn, request);
			case "markReported": {
				const sessionId = conn.sessionId;
				if (sessionId === null) return { ok: false, refusal: "markReported needs a session: subscribe first." };
				let reported = 0;
				for (const id of request.ids) {
					// The store names the address, so a peer's id is not this session's to mark: a claim
					// between the notice and its settle is a race, and zero reported is its answer.
					if (await records.markReported(id, sessionId)) reported++;
				}
				return { ok: true, result: { reported } };
			}
			case "claim":
				return claimJob({ records, leased, rowOf }, conn.sessionId, request.id);
		}
	};

	const subscribe = async (conn: Connection, request: Extract<JobRequest, { op: "subscribe" }>): Promise<void> => {
		conn.sessionId = request.sessionId;
		reply(conn, request.seq, { sessionId: request.sessionId });
		push(conn, { v: PROTOCOL_VERSION, event: "replay", jobs: await pendingFor(request.sessionId) });
	};

	/** One line as it was answered: in the order the lines arrived, and never twice. */
	const answer = async (conn: Connection, line: string): Promise<void> => {
		if (closed) return;
		const decoded = decodeFrame(line);
		if (decoded.kind === "refusal") {
			refuse(conn, decoded.seq ?? 0, decoded.refusal);
			// A peer that speaks another version cannot be read further, so its one refusal ends
			// the connection rather than leaving the daemon guessing at the next line.
			if (decoded.fatal) conn.socket.end();
			return;
		}
		if (decoded.kind !== "request") {
			const seq = decoded.kind === "reply" ? decoded.reply.seq : 0;
			refuse(conn, seq, "a client sends requests, not answers.");
			return;
		}
		const request = decoded.request;
		if (request.op === "subscribe") {
			await subscribe(conn, request);
			return;
		}
		const outcome = await handle(conn, request);
		if (outcome.ok) reply(conn, request.seq, outcome.result);
		else refuse(conn, request.seq, outcome.refusal);
	};

	const attach = (socket: Socket): void => {
		const conn: Connection = { socket, reader: createFrameReader(), sessionId: null, chain: Promise.resolve() };
		connections.add(conn);
		cancelIdle();
		socket.setEncoding("utf8");
		socket.on("data", (chunk: string) => {
			for (const line of conn.reader.push(chunk)) {
				conn.chain = conn.chain.then(() => answer(conn, line)).catch(() => undefined);
			}
		});
		socket.on("error", () => {
			// A peer that vanished is the close event's business, which is where the lease ends.
		});
		socket.on("close", () => {
			connections.delete(conn);
			void release(conn);
		});
	};

	const address: DaemonAddress = claimAddress(
		{
			dir,
			socketPath,
			pidPath,
			version: options.version,
			startToken: () => seams.startToken(process.pid) ?? null,
		} satisfies AddressOptions,
		attach,
	);

	const listen = async (): Promise<void> => {
		// The legacy store and the rows a crash left running are settled before the bind answers.
		await importLegacy({ dir, records, alive: seams.alive, now: seams.now() });
		await adoptRunning(adopt());
		await settler.watch();
		await address.open();
		scheduleIdle();
	};

	const close = async (): Promise<void> => {
		if (closed) return;
		closed = true;
		cancelIdle();
		settler.stop();
		for (const conn of connections) conn.socket.end();
		connections.clear();
		for (const log of logs.values()) log.close();
		logs.clear();
		processes.close();
		await address.clear();
	};

	return { socketPath, pidPath, listen, close };
}
