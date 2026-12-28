/**
 * The daemon's connections: one socket, the frames it has yet to answer, and the session it acts
 * for once it subscribes.
 *
 * This layer only frames and routes: it hands each incoming line to `onLine`, reports a close to
 * `onClose`, and answers frames on the connection that asked. A connection's replies leave in the
 * order its lines arrived, because the handler chains them.
 */

import type { Socket } from "node:net";
import {
	PROTOCOL_VERSION,
	type JobEvent,
	type JobFrame,
	type JobReply,
	createFrameReader,
	encodeFrame,
} from "../protocol.ts";
import type { JobRecord } from "../types.ts";

/** One socket, the frames it has yet to answer, and the session it acts for once it subscribes. */
export interface Connection {
	socket: Socket;
	reader: ReturnType<typeof createFrameReader>;
	/** Set by `subscribe`; the lease, and the session a `markReported` or a disconnect speaks for. */
	sessionId: string | null;
	/** One answer at a time, so a connection's replies leave in the order its lines arrived. */
	chain: Promise<void>;
}

export interface ConnectionHandlers {
	/** One line as it was decoded; chained per connection by this layer. */
	onLine(conn: Connection, line: string): Promise<void>;
	/** The socket closed; the connection has already left the registry. */
	onClose(conn: Connection): void;
	/** A socket attached, so idle exit is no longer armed. */
	onAttach(): void;
}

export interface Connections {
	readonly count: number;
	/** Whether a connection here holds this session's lease, so its outcomes are not held. */
	leased(sessionId: string): boolean;
	attach(socket: Socket): void;
	reply(conn: Connection, seq: number, result: unknown): void;
	refuse(conn: Connection, seq: number, refusal: string): void;
	push(conn: Connection, event: JobEvent): void;
	/** The job's row to every subscriber, as a cache update. */
	broadcastRow(job: JobRecord): void;
	/** The row to every subscriber, and the outcome to the session the job is addressed to. */
	announce(job: JobRecord): void;
	/** End every connection and forget them; the daemon is leaving. */
	endAll(): void;
}

export function createConnections(handlers: ConnectionHandlers): Connections {
	const connections = new Set<Connection>();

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

	return {
		get count(): number {
			return connections.size;
		},
		leased(sessionId: string): boolean {
			for (const conn of connections) if (conn.sessionId === sessionId) return true;
			return false;
		},
		attach(socket: Socket): void {
			const conn: Connection = { socket, reader: createFrameReader(), sessionId: null, chain: Promise.resolve() };
			connections.add(conn);
			handlers.onAttach();
			socket.setEncoding("utf8");
			socket.on("data", (chunk: string) => {
				for (const line of conn.reader.push(chunk)) {
					conn.chain = conn.chain.then(() => handlers.onLine(conn, line)).catch(() => undefined);
				}
			});
			socket.on("error", () => {
				// A peer that vanished is the close event's business, which is where the lease ends.
			});
			socket.on("close", () => {
				connections.delete(conn);
				handlers.onClose(conn);
			});
		},
		reply,
		refuse,
		push,
		broadcastRow,
		announce,
		endAll(): void {
			for (const conn of connections) conn.socket.end();
			connections.clear();
		},
	};
}
