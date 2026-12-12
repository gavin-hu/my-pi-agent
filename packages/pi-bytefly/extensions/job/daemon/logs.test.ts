import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { openJobLog, trimWindow } from "./logs.ts";

const temps = makeTempTracker();
const openedLogs: Array<{ close: () => void }> = [];
afterEach(() => {
	for (const log of openedLogs.splice(0)) log.close();
	temps.flush();
});

/** A job directory and a log over it, with the cap that log reads. */
function opened(cap = 1024) {
	const dir = temps.track(tempDir("pi-jobs-log-"));
	const handle = openJobLog(dir, () => cap);
	openedLogs.push(handle);
	return { dir, handle, path: join(dir, "log"), rotated: join(dir, "log.1") };
}

const sizeOf = (path: string): number => statSync(path).size;

describe("trim window", () => {
	test("is half the cap, and nothing for a cap with no room in it", () => {
		expect(trimWindow(200)).toBe(100);
		expect(trimWindow(101)).toBe(50);
		expect(trimWindow(1)).toBe(0);
		expect(trimWindow(0)).toBe(0);
	});
});

describe("job log", () => {
	test("the descriptor appends, and the tail is what was written", () => {
		const { handle, path } = opened();
		writeSync(handle.fd, "one\ntwo\nthree\n");
		expect(handle.tail(10).lines).toEqual(["one", "two", "three"]);
		expect(handle.tail(2)).toEqual({ lines: ["two", "three"], more: true });
		expect(sizeOf(path)).toBe(14);
	});

	test("the tail is sanitized, so a program cannot paint the reader", () => {
		const { handle } = opened();
		writeSync(handle.fd, "plain\n\u001b[31mred\u001b[0m\n");
		expect(handle.tail(10).lines).toEqual(["plain", "red"]);
	});

	test("a tail past the byte window says earlier output exists", () => {
		const { handle } = opened();
		writeSync(handle.fd, `${"a".repeat(70_000)}\nend\n`);
		expect(handle.tail(5)).toEqual({ lines: ["end"], more: true });
	});

	test("a log under the cap is not trimmed", () => {
		const { handle, path } = opened(200);
		writeSync(handle.fd, "short\n");
		expect(handle.window()).toBe(100);
		expect(handle.trim()).toBe(0);
		expect(sizeOf(path)).toBe(6);
		expect(existsSync(handle.rotated)).toBe(false);
	});

	test("a trim keeps the window in log.1 and empties the live segment", () => {
		const { handle, path, rotated } = opened(200);
		const written = "0123456789".repeat(30);
		writeSync(handle.fd, written);
		expect(handle.trim()).toBe(100);
		expect(readFileSync(rotated, "utf-8")).toBe(written.slice(200));
		expect(sizeOf(path)).toBe(0);
		// The descriptor still appends, at the front of the emptied segment.
		writeSync(handle.fd, "after\n");
		expect(readFileSync(path, "utf-8")).toBe("after\n");
	});

	test("the tail is filled from log.1 when the live segment is short", () => {
		const { handle } = opened(200);
		const written = "0123456789".repeat(30);
		writeSync(handle.fd, written);
		expect(handle.trim()).toBe(100);
		writeSync(handle.fd, "after\n");
		expect(handle.tail(3)).toEqual({ lines: [written.slice(200), "after"], more: false });
	});

	test("a second trim with nothing new under the cap does nothing", () => {
		const { handle } = opened(200);
		writeSync(handle.fd, "x".repeat(400));
		expect(handle.trim()).toBe(100);
		expect(handle.trim()).toBe(0);
	});

	test("an unbounded cap never trims", () => {
		const { handle, path } = opened(0);
		writeSync(handle.fd, "x".repeat(5000));
		expect(handle.window()).toBe(0);
		expect(handle.trim()).toBe(0);
		expect(sizeOf(path)).toBe(5000);
	});

	test("a deleted log reads empty and trims nothing rather than throwing", () => {
		const { handle, path } = opened(200);
		writeSync(handle.fd, "x".repeat(400));
		rmSync(path);
		expect(handle.tail(10)).toEqual({ lines: [], more: false });
		expect(handle.trim()).toBe(0);
	});

	test("close is idempotent", () => {
		const { handle } = opened();
		writeSync(handle.fd, "one\n");
		handle.close();
		expect(() => handle.close()).not.toThrow();
	});

	test("a log that cannot be opened is a refusal, not a silent empty file", () => {
		const dir = temps.track(tempDir("pi-jobs-log-missing-"));
		expect(() => openJobLog(join(dir, "gone"), () => 200)).toThrow();
	});
});
