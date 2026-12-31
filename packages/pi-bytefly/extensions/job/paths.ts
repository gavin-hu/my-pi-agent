/**
 * Filesystem path helpers for the jobs extension.
 *
 * A project's job directory holds one daemon's address and pid file, one directory per job, and
 * the per-consumer markers under it. Deriving every name here keeps the hash and the prefixes in
 * one place, so the daemon, its client and the store cannot drift apart.
 */

import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The longest unix socket address this build puts in a `sockaddr_un`, terminator included. */
export const SOCKET_PATH_LIMIT = 100;

/** The daemon's address beside a store that fits one. */
export const DAEMON_SOCKET_NAME = "jobd.sock";

/** The shared registry file the legacy job store wrote before directories per job. */
export const LEGACY_REGISTRY_FILE = "registry.json";

/** Whether a file name is a registry-era job store document the one-shot import takes across. */
export function isLegacyRegistryFile(name: string): boolean {
	return name === LEGACY_REGISTRY_FILE || /^registry-.+\.json$/.test(name);
}

/** The daemon's record of itself: its pid, the version it speaks, and the address it took. */
export const DAEMON_PID_NAME = "jobd.pid";

/** Short, filename-safe hash of a string (arbitrary characters cannot escape the directory). */
function shortHash(value: string): string {
	return createHash("sha1").update(value).digest("hex").slice(0, 16);
}

/**
 * Short, filename-safe hash of a session id (arbitrary characters cannot escape the directory).
 *
 * A store's per-consumer marker is named by this rather than by the id itself: a session id
 * is arbitrary text, and a marker is a filename.
 */
export function sessionHash(sessionId: string): string {
	return shortHash(sessionId);
}

/**
 * The address one store's daemon listens on.
 *
 * Windows has named pipes, so the store is only a hash there. Elsewhere the address is
 * `jobd.sock` beside the records, unless the store sits deep enough that the path would not fit
 * the address a unix socket holds: then it moves under the temp directory, named by the store's
 * hash, and `jobd.pid` records the address so a client still finds it from the store alone.
 */
export function jobdSocketPath(storeDir: string, platform: NodeJS.Platform = process.platform): string {
	const key = shortHash(storeDir);
	if (platform === "win32") return `\\\\.\\pipe\\pi-jobs-${key}`;
	const beside = join(storeDir, DAEMON_SOCKET_NAME);
	if (Buffer.byteLength(beside) <= SOCKET_PATH_LIMIT) return beside;
	return join(tmpdir(), `pi-jobs-${key}.sock`);
}

/** Path of a store's daemon pid file. */
export function jobdPidPath(storeDir: string): string {
	return join(storeDir, DAEMON_PID_NAME);
}

/** Path of a session's heartbeat marker inside `dir`. */
export function sessionMarkerPath(dir: string, sessionId: string): string {
	return join(dir, `session-${sessionHash(sessionId)}.json`);
}

/** Path of a job's exit-status file, beside its record inside `dir`. */
export function statusPathFor(dir: string, id: string): string {
	return join(dir, id, "status");
}
