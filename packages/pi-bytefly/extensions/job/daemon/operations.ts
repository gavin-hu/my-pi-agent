/**
 * The daemon's job operations: every store op a connection asks for, from the job's start through
 * its settle, kill, clear, logs, send, ack and claim.
 *
 * Each op answers one `Outcome`: the result its reply carries, or the sentence saying why not.
 * Handles, idle timers and releases stay with the lifecycle; framing and broadcast stay with the
 * connections; this module composes them for one request.
 */

import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { sanitizeUntrustedLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { statusPathFor } from "../paths.ts";
import type { JobRecord } from "../types.ts";
import type { JobRequest } from "../protocol.ts";
import type { Connections, Connection } from "./connections.ts";
import type { DaemonLimits, DaemonSeams } from "./config.ts";
import type { Lifecycle } from "./lifecycle.ts";
import { claimJob } from "./claim.ts";
import { logsOf, openJobLog, type JobLog } from "./logs.ts";
import type { Processes, StartedProcess } from "./processes.ts";
import type { JobFacts, JobRecords, StoredJob } from "./records.ts";
import type { RowReader } from "./rows.ts";

/** Every op answered from the store: `subscribe` is answered by the connection itself. */
export type StoreRequest = Exclude<JobRequest, { op: "subscribe" }>;

/** What one op answered: the result its reply carries, or the sentence saying why not. */
export type Outcome = { ok: true; result?: unknown } | { ok: false; refusal: string };

export interface OperationsOptions {
	dir: string;
	limits: DaemonLimits;
	seams: DaemonSeams;
	records: JobRecords;
	processes: Processes;
	lifecycle: Lifecycle;
	connections: Connections;
	rowOf: RowReader;
	settleUnheld(stored: StoredJob): Promise<StoredJob>;
}

export interface Operations {
	pendingFor(sessionId: string): Promise<JobRecord[]>;
	handle(conn: Connection, request: StoreRequest): Promise<Outcome>;
}

export function createOperations(options: OperationsOptions): Operations {
	const { dir, limits, seams, records, processes, lifecycle, connections, rowOf, settleUnheld } = options;

	/** The settled jobs this session is owed: addressed to it, and unacknowledged. */
	const pendingFor = async (sessionId: string): Promise<JobRecord[]> => {
		const jobs = await records.list();
		const owed = jobs.filter((job) => job.exit !== null && !job.acked && job.owner === sessionId);
		return Promise.all(owed.map((job) => rowOf(job)));
	};

	const startJob = async (conn: Connection, request: Extract<JobRequest, { op: "start" }>): Promise<Outcome> => {
		const sessionId = conn.sessionId;
		if (sessionId === null) return { ok: false, refusal: "start needs a session: subscribe first." };
		if (lifecycle.runningCount() >= limits.maxRunning) {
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
		lifecycle.begin(id, log);
		try {
			await records.writeMeta(facts);
		} catch (error) {
			processes.kill(id, "SIGKILL");
			processes.forget(id);
			lifecycle.drop(id);
			await records.remove(id);
			return { ok: false, refusal: `could not write ${id}'s record: ${messageOf(error)}` };
		}
		await lifecycle.flushExit(id);
		const stored = await records.read(id);
		if (stored === undefined) return { ok: false, refusal: `${id} ended before its record was written.` };
		const row = await rowOf(stored);
		connections.broadcastRow(row);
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
			return { ok: true, result: { job: await rowOf(adopted), signalled: false } };
		}
		const signal = request.signal ?? "SIGTERM";
		const signalled = processes.kill(request.id, signal);
		return {
			ok: true,
			result: { job: await rowOf(stored), signalled, ...(signalled ? { signal } : {}) },
		};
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
				return { ok: true, result: await Promise.all((await records.list()).map((job) => rowOf(job))) };
			case "status": {
				const stored = await records.read(request.id);
				if (stored === undefined) return { ok: false, refusal: `no job ${request.id} in this store.` };
				return { ok: true, result: await rowOf(stored) };
			}
			case "logs":
				return logsOf(
					{
						records,
						openLog: (id) => lifecycle.logOf(id),
						rowOf,
						maxLogLines: limits.maxLogLines,
						maxLogBytes: limits.maxLogBytes,
					},
					request,
				);
			case "send": {
				const sessionId = conn.sessionId;
				if (sessionId === null) return { ok: false, refusal: "send needs a session: subscribe first." };
				const stored = await records.read(request.id);
				if (stored === undefined) return { ok: false, refusal: `no job ${request.id} in this store.` };
				if (stored.owner !== sessionId) {
					return { ok: false, refusal: `job ${request.id} belongs to another session; claim it first.` };
				}
				const outcome = processes.send(request.id, request.input ?? "", {
					newline: request.newline,
					eof: request.eof,
				});
				if (!outcome.ok) return { ok: false, refusal: outcome.refusal };
				const current = await records.read(request.id);
				if (current === undefined) return { ok: false, refusal: `no job ${request.id} in this store.` };
				return { ok: true, result: { job: await rowOf(current), sent: outcome.sent, closed: outcome.closed } };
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
				return claimJob({ records, leased: connections.leased, rowOf }, conn.sessionId, request.id);
		}
	};

	return { pendingFor, handle };
}
