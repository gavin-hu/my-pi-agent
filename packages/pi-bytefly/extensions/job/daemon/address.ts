/**
 * A store's address: the socket the daemon binds and the pid file it publishes.
 *
 * Binding is the mutex — one daemon owns a store, and a second one is refused rather than made to
 * negotiate — but a daemon can die without clearing its address, so the bind probes what is there
 * once: a connection that opens is a live daemon to refuse to, and a refused connection means the
 * socket file is a leftover to clear.
 *
 * The pid file is the other half of the same record. A client reads it to name the daemon in a
 * report, and the `socket` in it is what says a store too deep for a `sockaddr_un` bound under the
 * temp directory instead.
 */

import { connect, createServer, type Server, type Socket } from "node:net";
import { rm } from "node:fs/promises";
import { ensurePrivateDir, writeJsonAtomic } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { PROTOCOL_VERSION } from "../protocol.ts";

/** The file that says which daemon owns a store, what it speaks, and where it listens. */
export interface DaemonPidFile {
	pid: number;
	/** Best-effort start-time token, so a reused pid is not read as this daemon. */
	startToken: string | null;
	/** The wire version this build speaks. */
	proto: number;
	/** The package build that wrote it. */
	version: string;
	/** The address it listens on. */
	socket: string;
}

export interface AddressOptions {
	/** The store directory the daemon owns. */
	dir: string;
	socketPath: string;
	pidPath: string;
	/** The build that answers, written to the pid file. */
	version: string;
	/** This process's start token, for the pid file. */
	startToken(): string | null;
}

/** One store's address: claimed by a bind, cleared on the way out. */
export interface DaemonAddress {
	/** Bind the socket and publish the pid file; throws when a daemon already answers there. */
	open(): Promise<void>;
	/** Clear the address this daemon took; a refused bind clears nothing. Idempotent. */
	clear(): Promise<void>;
}

const codeOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException).code;

/**
 * Whether a daemon answers at `path`.
 *
 * A socket file left by a daemon that died is not a daemon, so the bind clears it; a connection
 * that opens is one, and the second daemon refuses to bind rather than stealing its address.
 */
export function answersAt(path: string): Promise<boolean> {
	return new Promise((resolve) => {
		const probe = connect(path);
		probe.on("error", () => {
			probe.destroy();
			resolve(false);
		});
		probe.on("connect", () => {
			probe.destroy();
			resolve(true);
		});
	});
}

export function claimAddress(options: AddressOptions, attach: (socket: Socket) => void): DaemonAddress {
	const { socketPath, pidPath } = options;
	const server: Server = createServer(attach);
	let bound = false;
	let published = false;

	const bindOnce = (): Promise<void> =>
		new Promise((resolve, reject) => {
			const onError = (error: Error): void => {
				server.off("listening", onListening);
				reject(error);
			};
			const onListening = (): void => {
				server.off("error", onError);
				resolve();
			};
			server.once("error", onError);
			server.once("listening", onListening);
			server.listen(socketPath);
		});

	const bind = async (): Promise<void> => {
		try {
			await bindOnce();
		} catch (error) {
			if (codeOf(error) !== "EADDRINUSE") throw error;
			if (await answersAt(socketPath)) throw new Error(`another daemon already owns ${socketPath}`);
			await rm(socketPath, { force: true });
			await bindOnce();
		}
		bound = true;
	};

	return {
		open: async () => {
			ensurePrivateDir(options.dir);
			await bind();
			const pidFile: DaemonPidFile = {
				pid: process.pid,
				startToken: options.startToken(),
				proto: PROTOCOL_VERSION,
				version: options.version,
				socket: socketPath,
			};
			await writeJsonAtomic(pidPath, pidFile);
			published = true;
		},
		clear: async () => {
			// Only an address this daemon took is this daemon's to clear: a refused bind must leave
			// the daemon that answered it alone.
			if (bound) {
				bound = false;
				await new Promise<void>((resolve) => server.close(() => resolve()));
				await rm(socketPath, { force: true });
			}
			if (published) {
				published = false;
				await rm(pidPath, { force: true });
			}
		},
	};
}
