import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { createDialer } from "./dial.ts";
import { jobdSocketPath } from "./paths.ts";
import { PROTOCOL_VERSION, createFrameReader, decodeFrame, encodeFrame } from "./protocol.ts";

function manualTimer(): { arm: ArmTimer; fire(): void } {
	const arms: Array<{ ms: number; fn: () => void; cancelled: boolean; fired: boolean }> = [];
	return {
		arm: (ms, fn) => {
			const entry = { ms, fn, cancelled: false, fired: false };
			arms.push(entry);
			return () => {
				entry.cancelled = true;
			};
		},
		fire: () => {
			const next = arms.find((entry) => !entry.cancelled && !entry.fired);
			if (next === undefined) throw new Error("no armed timer to fire");
			next.fired = true;
			next.fn();
		},
	};
}

function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

describe("job client link", () => {
	test("a request timeout rejects only that call, leaving the link and its peers alive", async () => {
		const dir = mkdtempSync(join(tmpdir(), "bytefly-job-dial-"));
		const socketPath = jobdSocketPath(dir);
		const sockets: Socket[] = [];
		let peer: Socket | undefined;
		let listSeq: number | undefined;
		const listSeen = deferred<number>();
		const server = createServer((socket) => {
			sockets.push(socket);
			peer = socket;
			const reader = createFrameReader();
			socket.setEncoding("utf8");
			socket.on("data", (chunk: string) => {
				for (const line of reader.push(chunk)) {
					const decoded = decodeFrame(line);
					if (decoded.kind !== "request") continue;
					const request = decoded.request;
					if (request.op === "subscribe") {
						socket.write(
							encodeFrame({
								v: PROTOCOL_VERSION,
								seq: request.seq,
								ok: true,
								result: { sessionId: request.sessionId },
							}),
						);
					} else if (request.op === "list") {
						listSeq = request.seq;
						listSeen.resolve(request.seq);
					}
					// `status` is never answered: it is the call whose deadline fires.
				}
			});
		});
		await new Promise<void>((resolve, reject) => {
			server.once("error", reject);
			server.listen(socketPath, () => resolve());
		});
		const timer = manualTimer();
		const dialer = createDialer({
			storeDir: () => dir,
			sessionId: () => "me",
			disposed: () => false,
			limits: () => ({}),
			receive: () => undefined,
			arm: timer.arm,
			bounds: () => ({ handshakeMs: 1000, replyMs: 500 }),
		});
		try {
			const link = await dialer.connect();
			const slow = dialer.request(link, { op: "status", id: "j1" });
			const fast = dialer.request<unknown[]>(link, { op: "list" });
			const slowOutcome = slow.then(
				() => "resolved",
				(error: unknown) => (error instanceof Error ? error.message : String(error)),
			);
			await listSeen.promise;

			timer.fire();
			expect(await slowOutcome).toContain("did not answer a `status` within 500 ms");
			expect(link.settled).toBe(false);
			expect(link.calls.size).toBe(1);

			const seq = listSeq ?? -1;
			peer?.write(encodeFrame({ v: PROTOCOL_VERSION, seq, ok: true, result: [] }));
			expect(await fast).toEqual([]);
		} finally {
			dialer.close();
			for (const socket of sockets) socket.destroy();
			await new Promise<void>((resolve) => server.close(() => resolve()));
			rmSync(socketPath, { force: true });
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
