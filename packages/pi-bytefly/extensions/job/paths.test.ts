/**
 * The job store's path names: the socket address per platform, its short-path fallback, and the
 * Windows named-pipe bind smoke the three-OS check runs on Windows.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	DAEMON_PID_NAME,
	DAEMON_SOCKET_NAME,
	isLegacyRegistryFile,
	jobdPidPath,
	jobdSocketPath,
	sessionHash,
	sessionMarkerPath,
	statusPathFor,
} from "./paths.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "bytefly-job-paths-"));
	roots.push(dir);
	return dir;
}

describe("job store paths", () => {
	test("names the socket beside the store on a short POSIX path, and under tmp when long", () => {
		const short = join(tmpdir(), "jobs");
		expect(jobdSocketPath(short, "linux")).toBe(join(short, DAEMON_SOCKET_NAME));
		const long = `/${"a".repeat(100)}/store`;
		const fallback = jobdSocketPath(long, "darwin");
		expect(fallback).toBe(join(tmpdir(), `pi-jobs-${sessionHash(long)}.sock`));
		expect(Buffer.byteLength(fallback)).toBeLessThanOrEqual(100);
	});

	test("uses a named pipe on Windows, keyed by the store path", () => {
		const store = "C:\\Users\\me\\.pi\\jobs";
		const pipe = jobdSocketPath(store, "win32");
		expect(pipe).toBe(`\\\\.\\pipe\\pi-jobs-${sessionHash(store)}`);
		expect(pipe).toMatch(/^\\\\\.\\pipe\\pi-jobs-[0-9a-f]{16}$/);
		expect(jobdSocketPath(store, "linux")).not.toBe(pipe);
	});

	test("recognises only the legacy registry files", () => {
		expect(isLegacyRegistryFile("registry.json")).toBe(true);
		expect(isLegacyRegistryFile("registry-abc123.json")).toBe(true);
		expect(isLegacyRegistryFile("registry-abc123.imported")).toBe(false);
		expect(isLegacyRegistryFile("registry.json.tmp")).toBe(false);
		expect(isLegacyRegistryFile("meta.json")).toBe(false);
	});

	test("names the pid, session marker and status files", () => {
		const dir = join(tempDir(), "store");
		expect(jobdPidPath(dir)).toBe(join(dir, DAEMON_PID_NAME));
		expect(sessionMarkerPath(dir, "session-1")).toBe(join(dir, `session-${sessionHash("session-1")}.json`));
		expect(sessionHash("session-1")).toMatch(/^[0-9a-f]{16}$/);
		expect(statusPathFor(dir, "j1")).toBe(join(dir, "j1", "status"));
	});
});

describe("named pipe bind", () => {
	test.skipIf(process.platform !== "win32")("binds and closes the daemon's named pipe", async () => {
		const socket = jobdSocketPath(tempDir());
		expect(socket.startsWith("\\\\.\\pipe\\pi-jobs-")).toBe(true);
		const server = createServer();
		await new Promise<void>((resolve, reject) => {
			server.once("error", reject);
			server.listen(socket, () => resolve());
		});
		await new Promise<void>((resolve, reject) => {
			server.close((error) => (error === undefined ? resolve() : reject(error)));
		});
	});
});
