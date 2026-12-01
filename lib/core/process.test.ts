/**
 * The floor's process seams: the shell-escape rule, the bounded-concurrency pool, and the one-shot
 * timer. No process is started here; every platform decision is taken from its argument.
 */

/**
 * The process capability: the shell-escape rule, the spawn and kill seams, the
 * bounded-concurrency pool, and the one-shot timer.
 *
 * No process is started here: every platform decision is taken from its argument
 * and every command runs through an injected seam. The one production default
 * covered is the timer's cancellation, which needs no clock.
 */

import { describe, expect, test } from "bun:test";
import { mapConcurrent } from "../core/pool.ts";
import { hasShellEscape, isShellEscapable } from "../core/shell.ts";
import { defaultTimer } from "../core/timer.ts";
import { settle } from "../../test/helpers/process.ts";

// --- The shell-escape rule --------------------------------------------------

describe("isShellEscapable", () => {
	const escapable = [" ", "\t", "\n", "'", '"', "\\", "$", "`", ";", "&", "|", "<", ">", "(", ")", "{", "}", "[", "]"];

	test("is true for the characters a shell escape reaches", () => {
		for (const char of escapable) expect(isShellEscapable(char), JSON.stringify(char)).toBe(true);
	});

	test("is false for a literal, such as the backslash in a Windows path", () => {
		for (const char of ["a", "p", ":", ".", "0", ""]) {
			expect(isShellEscapable(char), JSON.stringify(char)).toBe(false);
		}
	});

	test("carries no regex state between calls", () => {
		// A global regex would advance `lastIndex` and answer the second call from
		// where the first stopped; the alternation below would then be wrong.
		expect(isShellEscapable(" ")).toBe(true);
		expect(isShellEscapable("a")).toBe(false);
		expect(isShellEscapable(" ")).toBe(true);
		expect(isShellEscapable(";")).toBe(true);
	});
});

describe("hasShellEscape", () => {
	test("is false for a command whose backslashes are literals", () => {
		for (const command of ["git status", "git diff -- extensions\\plan", "git log --format='%h\\t%s'", "a\\b"]) {
			expect(hasShellEscape(command), JSON.stringify(command)).toBe(false);
		}
	});

	test("is true for an escape of a metacharacter, a quote, or a trailing backslash", () => {
		const escaped = [
			"git status \\; rm -rf x",
			"git status \\& rm",
			"git status \\| sh",
			"git diff -- C:\\repo\\\\",
			"git status \\",
			"echo \\'quoted\\'",
		];
		for (const command of escaped) expect(hasShellEscape(command), JSON.stringify(command)).toBe(true);
	});
});

// --- The process seam -------------------------------------------------------

describe("mapConcurrent", () => {
	/** A promise the test releases by hand, so no timer or clock is involved. */
	function deferred(): { promise: Promise<void>; resolve: () => void } {
		let resolve: () => void = () => {};
		const promise = new Promise<void>((settle) => {
			resolve = settle;
		});
		return { promise, resolve };
	}

	/** Run over `items` at `limit`, gated, recording the start order and peak width. */
	async function gated(items: readonly number[], limit: number) {
		const gate = deferred();
		const started: number[] = [];
		let inFlight = 0;
		let peak = 0;
		const pending = mapConcurrent(items, limit, async (item) => {
			started.push(item);
			inFlight++;
			peak = Math.max(peak, inFlight);
			await gate.promise;
			inFlight--;
			return item;
		});
		return { gate, started, pending, peak: () => peak };
	}

	test("returns results in input order, not completion order", async () => {
		expect(await mapConcurrent([3, 1, 2], 2, async (item) => item * 10)).toEqual([30, 10, 20]);
	});

	test("fills its width and never exceeds it", async () => {
		const run = await gated([0, 1, 2, 3, 4], 2);
		// The pool fills its width synchronously, then waits on the gate.
		expect(run.started).toEqual([0, 1]);
		expect(run.peak()).toBe(2);

		run.gate.resolve();
		expect(await run.pending).toEqual([0, 1, 2, 3, 4]);
		expect(run.peak()).toBe(2);
	});

	test("a limit of one, or a non-positive one, serializes the work", async () => {
		for (const limit of [1, 0, -3]) {
			const run = await gated([0, 1, 2], limit);
			expect(run.started, String(limit)).toEqual([0]);
			run.gate.resolve();
			expect(await run.pending).toEqual([0, 1, 2]);
			expect(run.peak(), String(limit)).toBe(1);
		}
	});

	test("a limit above the item count runs everything and keeps the order", async () => {
		const run = await gated([0, 1, 2], 100);
		expect(run.peak()).toBe(3);
		run.gate.resolve();
		expect(await run.pending).toEqual([0, 1, 2]);
	});

	test("an empty input calls nothing", async () => {
		let calls = 0;
		const result = await mapConcurrent([], 4, async () => {
			calls++;
			return 0;
		});
		expect(result).toEqual([]);
		expect(calls).toBe(0);
	});

	test("a rejection stops new work and rejects with the original error", async () => {
		const gate = deferred();
		const failure = new Error("first failed");
		const started: number[] = [];

		const pending = mapConcurrent([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 2, async (item) => {
			started.push(item);
			if (item === 0) throw failure;
			await gate.promise;
			return item;
		});

		// Only the width's worth of work was claimed; nothing new starts after that.
		expect(started).toEqual([0, 1]);
		gate.resolve();
		await expect(pending).rejects.toBe(failure);
		expect(started).toEqual([0, 1]);
	});
});

// --- The timer seam ---------------------------------------------------------

describe("defaultTimer", () => {
	test("a cancelled timer never runs its callback", async () => {
		// The firing half is a real clock, which is why callers inject the seam; the
		// cancellation half is decided synchronously and needs no wait.
		let fired = 0;
		const cancel = defaultTimer(0, () => {
			fired += 1;
		});
		cancel();
		await settle();
		expect(fired).toBe(0);
	});
});
