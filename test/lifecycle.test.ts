/**
 * A shutdown cannot hold the host.
 *
 * Pi awaits every `session_shutdown` handler with no timeout, so the shape of the handler is the
 * fact: one that returns a promise can wedge `/reload` and `/resume`, however careful the rest of
 * the tree is. The source scan holds the shape — no `async`, no `await` inside the body — and the
 * seam's own cases hold the behaviour a person sees: a close that never settles still lets the
 * handler return, says one line, and the next start can reclaim the key.
 *
 * The close's deadline is injected, so a case drives the timer rather than waiting on it.
 */

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { createTeardown, TEARDOWN_MS } from "../lib/kernel/host/teardown.ts";
import { extensionsDir, repo, sourceFiles, textOf } from "./helpers/scan.ts";

/** A timer whose callbacks a case fires by the delay they armed, oldest first. */
function manualTimer(): { timer: (ms: number, fn: () => void) => () => void; fire: (ms: number) => void } {
	const timers: Array<{ ms: number; fn: () => void }> = [];
	return {
		timer: (ms, fn) => {
			const entry = { ms, fn };
			timers.push(entry);
			return () => {
				const index = timers.indexOf(entry);
				if (index >= 0) timers.splice(index, 1);
			};
		},
		fire: (ms) => {
			for (const entry of timers.filter((armed) => armed.ms === ms)) {
				const index = timers.indexOf(entry);
				if (index >= 0) timers.splice(index, 1);
				entry.fn();
			}
		},
	};
}

/** The registration that must never be `async` and must never await inside its body. */
const SHUTDOWN = /pi\.on\(\s*["']session_shutdown["']\s*,\s*/g;

/** The code a handler carries: comments are prose, and one may name the word the scan looks for. */
function code(text: string): string {
	return text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
}

/** The shutdown handlers in one module that break the rule, as the sentences a reader acts on. */
function violations(text: string): string[] {
	const found: string[] = [];
	for (const match of text.matchAll(SHUTDOWN)) {
		const at = (match.index ?? 0) + match[0].length;
		const rest = text.slice(at);
		if (/^async\b/.test(rest)) found.push("the handler is async");
		const arrow = rest.indexOf("=>");
		if (arrow < 0) continue;
		const lineEnd = rest.indexOf("\n", arrow);
		const end = lineEnd < 0 ? rest.length : lineEnd;
		const brace = rest.indexOf("{", arrow);
		const expression = rest.slice(arrow, end);
		if (brace < 0 || brace > end) {
			if (/\bawait\b/.test(code(expression))) found.push("the handler awaits in an expression body");
			continue;
		}
		let depth = 0;
		let closeAt = -1;
		for (let index = brace; index < rest.length; index++) {
			const char = rest[index];
			if (char === "{") depth += 1;
			else if (char === "}") {
				depth -= 1;
				if (depth === 0) {
					closeAt = index;
					break;
				}
			}
		}
		const body = rest.slice(brace, closeAt < 0 ? undefined : closeAt + 1);
		if (/\bawait\b/.test(code(body))) found.push("the handler awaits inside its body");
	}
	return found;
}

/** The one module outside `extensions/` that registers a shutdown for the sources it wires. */
const PENDING_SOURCE = join(repo, "lib", "kernel/host", "pending-source.ts");

describe("a shutdown handler hands the host nothing to wait on", () => {
	test("no handler is async or awaits", () => {
		const files = [...sourceFiles(extensionsDir), PENDING_SOURCE];
		const offenders = files
			.filter((file) => textOf(file).includes('"session_shutdown"') || textOf(file).includes("'session_shutdown'"))
			.flatMap((file) =>
				violations(textOf(file)).map((why) => `${file.slice(repo.length + 1)}: ${why}; schedule a close instead`),
			);
		expect(offenders).toEqual([]);
	});

	test("the scan bites on a handler that awaits", () => {
		// The gate's own premise, shown by construction: a tree with no offender is not evidence
		// that the reader works.
		expect(violations('pi.on("session_shutdown", async () => { await close(); });')).toEqual([
			"the handler is async",
			"the handler awaits inside its body",
		]);
		expect(violations('pi.on("session_shutdown", () => { close(); });')).toEqual([]);
	});
});

describe("the teardown seam", () => {
	test("a close that never settles becomes one line, not a hang", async () => {
		const clock = manualTimer();
		const lines: string[] = [];
		const teardown = createTeardown({ timer: clock.timer });
		const closing = teardown.close("wechat", () => new Promise<void>(() => {}), {
			notify: (line) => lines.push(line),
		});

		clock.fire(TEARDOWN_MS);
		await closing;
		expect(lines).toEqual([`wechat did not close in ${TEARDOWN_MS} ms; the next session reclaims it`]);
		expect(await teardown.reclaim("wechat")).toBe(true);
	});

	test("a throwing close is a line, not a rejection", async () => {
		const lines: string[] = [];
		const teardown = createTeardown();
		await teardown.close(
			"serve",
			() => {
				throw new Error("socket busy");
			},
			{ notify: (line) => lines.push(line) },
		);
		expect(lines).toEqual(["serve could not close (socket busy); the next session reclaims it"]);
	});

	test("a start is a handle, so abort is synchronous", async () => {
		const teardown = createTeardown();
		let seen: AbortSignal | undefined;
		const handle = teardown.start((signal) => {
			seen = signal;
			return new Promise<void>(() => {});
		});
		handle.abort();
		handle.abort();
		await Promise.resolve();
		expect(seen?.aborted).toBe(true);
	});

	test("two reclaims of one key share one promise, and a miss is bounded", async () => {
		const clock = manualTimer();
		const teardown = createTeardown({ timer: clock.timer });
		const closing = teardown.close("worktree", () => new Promise<void>(() => {}));
		const first = teardown.reclaim("worktree", 50);
		const second = teardown.reclaim("worktree", 50);
		expect(first).toBe(second);

		clock.fire(50);
		expect(await first).toBe(false);
		expect(await teardown.reclaim("unknown")).toBe(true);
		clock.fire(TEARDOWN_MS);
		await closing;
	});
});
