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
 * This module composes the pieces: framing and leases in `connections.ts`, handles and idle in
 * `lifecycle.ts`, and the store ops in `operations.ts`. Nothing here reaches for the host: a child,
 * a timer, and each seam come from `lib/`, so a suite drives the whole surface over a real socket
 * with no real child.
 */

import { readdir } from "node:fs/promises";
import { isLegacyRegistryFile, jobdPidPath, jobdSocketPath } from "../paths.ts";
import { PROTOCOL_VERSION, decodeFrame } from "../protocol.ts";
import { claimAddress, type AddressOptions, type DaemonAddress } from "./address.ts";
import { adoptHandler, adoptOptions, adoptRunning, createSettler } from "./adopt.ts";
import { DAEMON_LIMITS, defaultDaemonSeams, type DaemonLimits, type DaemonOptions, type Daemon } from "./config.ts";
import { type Connection, createConnections } from "./connections.ts";
import { createLifecycle, type Lifecycle } from "./lifecycle.ts";
import { createOperations } from "./operations.ts";
import { createProcesses } from "./processes.ts";
import { createRecords } from "./records.ts";
import { createRowReader, type RowReader } from "./rows.ts";

export { DAEMON_LIMITS, defaultDaemonSeams, limitsFromEnv } from "./config.ts";
export type { Daemon, DaemonLimits, DaemonOptions, DaemonSeams } from "./config.ts";

export function createDaemon(options: DaemonOptions): Daemon {
	const { dir } = options;
	const limits: DaemonLimits = { ...DAEMON_LIMITS, ...options.limits };
	const seams = { ...defaultDaemonSeams(), ...options.seams };
	const socketPath = options.socketPath ?? jobdSocketPath(dir);
	const pidPath = jobdPidPath(dir);
	const records = createRecords(dir);
	let closed = false;
	/** Assigned below; the callbacks only run after this function has returned a bound daemon. */
	let lifecycle!: Lifecycle;
	let rowOf!: RowReader;

	const connections = createConnections({
		onLine: (conn, line) => answerLine(conn, line),
		onClose: (conn) => {
			void lifecycle.release(conn.sessionId);
		},
		onAttach: () => lifecycle.cancelIdle(),
	});

	const processes = createProcesses(
		{
			spawn: seams.spawn,
			killTree: seams.killTree,
			now: seams.now,
			graceMs: () => limits.killGraceMs,
			arm: seams.arm,
			isWindows: () => process.platform === "win32",
		},
		{
			settled: (id, exit) => lifecycle.handleExit(id, exit),
		},
	);

	const adopt = () => adoptOptions(dir, seams.alive, seams.startToken, seams.now());
	/** Settle one row no handle here can reap, and tell the store's readers when it settled. */
	const settleUnheld = adoptHandler(adopt, records, async (adopted) => {
		connections.announce(await rowOf(adopted));
	});
	/** Settle the rows no handle here closes, each second, while any row still reads `running`. */
	const settler = createSettler({
		options: adopt,
		records,
		holds: processes.holds,
		settled: async (adopted) => {
			connections.announce(await rowOf(adopted));
		},
		arm: seams.arm,
		maxJobs: limits.maxJobs,
		now: seams.now,
		kill: (pid, signal) => seams.killTree(pid, signal, signal === "SIGKILL"),
		graceMs: limits.killGraceMs,
	});

	rowOf = createRowReader({
		records,
		openLog: (id) => lifecycle.logOf(id),
		maxLogBytes: () => limits.maxLogBytes,
		leased: (sessionId) => connections.leased(sessionId),
	});

	lifecycle = createLifecycle({
		limits,
		seams,
		records,
		processes,
		connectionCount: () => connections.count,
		leased: (sessionId) => connections.leased(sessionId),
		rowOf,
		announce: (job) => connections.announce(job),
		onIdle: options.onIdle,
	});

	const operations = createOperations({
		dir,
		limits,
		seams,
		records,
		processes,
		lifecycle,
		connections,
		rowOf,
		settleUnheld,
	});

	/** One line as it was answered: in the order the lines arrived, and never twice. */
	async function answerLine(conn: Connection, line: string): Promise<void> {
		if (closed) return;
		const decoded = decodeFrame(line);
		if (decoded.kind === "refusal") {
			connections.refuse(conn, decoded.seq ?? 0, decoded.refusal);
			// A peer that speaks another version cannot be read further, so its one refusal ends
			// the connection rather than leaving the daemon guessing at the next line.
			if (decoded.fatal) conn.socket.end();
			return;
		}
		if (decoded.kind !== "request") {
			const seq = decoded.kind === "reply" ? decoded.reply.seq : 0;
			connections.refuse(conn, seq, "a client sends requests, not answers.");
			return;
		}
		const request = decoded.request;
		if (request.op === "subscribe") {
			conn.sessionId = request.sessionId;
			connections.reply(conn, request.seq, { sessionId: request.sessionId });
			connections.push(conn, {
				v: PROTOCOL_VERSION,
				event: "replay",
				jobs: await operations.pendingFor(request.sessionId),
			});
			return;
		}
		const outcome = await operations.handle(conn, request);
		if (outcome.ok) connections.reply(conn, request.seq, outcome.result);
		else connections.refuse(conn, request.seq, outcome.refusal);
	}

	const address: DaemonAddress = claimAddress(
		{
			dir,
			socketPath,
			pidPath,
			version: options.version,
			startToken: () => seams.startToken(process.pid) ?? null,
		} satisfies AddressOptions,
		(socket) => connections.attach(socket),
	);

	/** Take a legacy registry across, loading the one-shot importer only when the store has one. */
	const importLegacyIfPresent = async (): Promise<void> => {
		const names = await readdir(dir).catch(() => []);
		if (!names.some(isLegacyRegistryFile)) return;
		const { importLegacy } = await import("./import.ts");
		await importLegacy({ dir, records, alive: seams.alive, now: seams.now() });
	};

	const listen = async (): Promise<void> => {
		// The legacy store and the rows a crash left running are settled before the bind answers.
		await importLegacyIfPresent();
		await adoptRunning(adopt());
		await settler.watch();
		await address.open();
		lifecycle.scheduleIdle();
	};

	const close = async (): Promise<void> => {
		if (closed) return;
		closed = true;
		lifecycle.close();
		settler.stop();
		connections.endAll();
		processes.close();
		await address.clear();
	};

	return { socketPath, pidPath, listen, close };
}
