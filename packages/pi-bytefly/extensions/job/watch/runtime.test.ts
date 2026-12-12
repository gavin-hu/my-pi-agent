import { afterEach, describe, expect, test } from "bun:test";
import { makeHarnessSuite, runtimeHarness, settle } from "../../../../../test/helpers/fixtures/watch.ts";
import { clearChips } from "../../../../../test/helpers/chips.ts";
import { DEFAULT_CONFIG, normalizeConfig } from "./config.ts";
import { MAX_ID, MAX_LABEL, MAX_SOURCE, normalizeCall } from "./schema.ts";
import { overLimit } from "@gavin-hu/pi-bytefly/lib/base/copy.ts";

const suite = makeHarnessSuite();
// The harness paints the watch chip through a fake context, which never clears itself: the process
// record is given back here, so a suite that runs later prices no row this one left up (#1401).
afterEach(() => {
	suite.cleanup();
	clearChips();
});

describe("watch config", () => {
	test("returns the base for an absent section", () => {
		expect(normalizeConfig(undefined, DEFAULT_CONFIG)).toBe(DEFAULT_CONFIG);
	});

	test("takes booleans and ignores wrongly typed ones", () => {
		const config = normalizeConfig({ enabled: false, showStatus: "no", wakeOnMatch: true }, DEFAULT_CONFIG);
		expect(config.enabled).toBe(false);
		expect(config.showStatus).toBe(true);
		expect(config.wakeOnMatch).toBe(true);
	});

	test("clamps numeric fields into range", () => {
		const config = normalizeConfig(
			{ maxWatchers: 0, maxMatches: 10_000, maxLogLines: -3, matchLines: 5, pollMs: 1 },
			DEFAULT_CONFIG,
		);
		expect(config.maxWatchers).toBe(1);
		expect(config.maxMatches).toBe(5000);
		expect(config.maxLogLines).toBe(1);
		expect(config.matchLines).toBe(5);
		expect(config.pollMs).toBe(100);
	});

	test("keeps the default for a non-numeric value", () => {
		const config = normalizeConfig({ matchLines: null, pollMs: "fast" }, DEFAULT_CONFIG);
		expect(config.matchLines).toBe(DEFAULT_CONFIG.matchLines);
		expect(config.pollMs).toBe(DEFAULT_CONFIG.pollMs);
	});
});

describe("watch call schema", () => {
	test("rejects an unknown action", () => {
		expect(() => normalizeCall({ action: "bogus" })).toThrow(/action must be one of/);
	});

	test("add takes a file path and trims it", () => {
		expect(normalizeCall({ action: "add", path: "  app.log  ", pattern: " error " })).toEqual({
			action: "add",
			path: "app.log",
			pattern: "error",
		});
	});

	test("add takes a command", () => {
		expect(normalizeCall({ action: "add", command: "tail -f x", pattern: "x", exclude: ["a", "b"] })).toEqual({
			action: "add",
			command: "tail -f x",
			pattern: "x",
			exclude: ["a", "b"],
		});
	});

	test("add requires exactly one source", () => {
		expect(() => normalizeCall({ action: "add", pattern: "x" })).toThrow(/requires a path or a command/);
		expect(() => normalizeCall({ action: "add", path: "a", command: "b", pattern: "x" })).toThrow(
			/either a path or a command/,
		);
	});

	test("add requires a compilable pattern", () => {
		expect(() => normalizeCall({ action: "add", path: "a" })).toThrow(/requires a pattern/);
		expect(() => normalizeCall({ action: "add", path: "a", pattern: "(" })).toThrow(/not a valid regular expression/);
	});

	test("add refuses a pattern or an exclude that repeats a repeat without a bound", () => {
		// The shape cannot be allowed to reach the matcher: it is run once per line, on the poll
		// clock, and one line is enough to wedge the session (see #172).
		expect(() => normalizeCall({ action: "add", path: "a", pattern: "(a+)+" })).toThrow(
			/pattern `\(a\+\)\+` repeats `\(a\+\)`/,
		);
		expect(() => normalizeCall({ action: "add", path: "a", pattern: "x", exclude: ["(\\w+)+"] })).toThrow(
			/exclude `\(\\w\+\)\+` repeats `\(\\w\+\)`/,
		);
	});

	test("add rejects an invalid exclude pattern", () => {
		expect(() => normalizeCall({ action: "add", path: "a", pattern: "x", exclude: ["["] })).toThrow(
			/exclude is not a valid regular expression/,
		);
	});

	test("add rejects an oversized label", () => {
		expect(() => normalizeCall({ action: "add", path: "a", pattern: "x", label: "z".repeat(MAX_LABEL + 1) })).toThrow(
			overLimit("label", MAX_LABEL + 1, MAX_LABEL),
		);
	});

	test("the cwd and the id are bounded where codemode meets them", () => {
		// The published schema refuses both, and this is the path a caller takes without it — so each
		// check lives here as well as in `WatchParams`, and the tool's own id and cwd still pass.
		expect(() =>
			normalizeCall({ action: "add", command: "build", pattern: "x", cwd: "d".repeat(MAX_SOURCE + 1) }),
		).toThrow(overLimit("cwd", MAX_SOURCE + 1, MAX_SOURCE));
		expect(() => normalizeCall({ action: "status", id: "w".repeat(MAX_ID + 1) })).toThrow(
			overLimit("id", MAX_ID + 1, MAX_ID),
		);

		expect(normalizeCall({ action: "status", id: "w1" })).toEqual({ action: "status", id: "w1" });
		expect(normalizeCall({ action: "add", command: "build", pattern: "x", cwd: "/tmp/work" })).toMatchObject({
			cwd: "/tmp/work",
		});
	});

	test("id actions require an id", () => {
		for (const action of ["status", "matches", "logs", "stop"]) {
			expect(() => normalizeCall({ action })).toThrow(/requires an id/);
		}
	});

	test("matches and logs bound their line count", () => {
		expect(() => normalizeCall({ action: "matches", id: "w1", lines: 0 })).toThrow(/lines must be between/);
		expect(normalizeCall({ action: "logs", id: "w1", lines: 10 })).toEqual({ action: "logs", id: "w1", lines: 10 });
	});

	test("clear accepts an optional id and all flag", () => {
		expect(normalizeCall({ action: "clear" })).toEqual({ action: "clear" });
		expect(normalizeCall({ action: "clear", all: true })).toEqual({ action: "clear", all: true });
	});
});

describe("watch runtime", () => {
	test("refuses add when watch is disabled", () => {
		const { h, ctx } = runtimeHarness(suite, { config: { enabled: false } });
		expect(() => h.runtime.add({ command: "build", pattern: "x" }, ctx)).toThrow(/watch is disabled/);
	});

	test("refuses add when every live watcher is running", () => {
		const { h, ctx } = runtimeHarness(suite, { config: { maxWatchers: 1 } });
		h.runtime.add({ command: "build", pattern: "x" }, ctx);

		expect(() => h.runtime.add({ command: "build", pattern: "y" }, ctx)).toThrow(
			"at most 1 live watcher; stop one first.",
		);
	});

	test("keeps the record of a child that started and then failed", () => {
		// The boundary the refusal must not cross: a child that a spawn reported and that then emits
		// `error` has lines that were read, so its record stays and says how it ended. Only a spawn
		// that never produced a process leaves nothing behind.
		const { h, ctx } = runtimeHarness(suite);
		const watch = h.runtime.add({ command: "build", pattern: "x" }, ctx);

		h.children[0]?.emit("error", new Error("spawn EBADF"));

		expect(h.runtime.list()).toHaveLength(1);
		expect(h.runtime.get(watch.id)?.status).toBe("error");
		expect(h.runtime.get(watch.id)?.error).toBe("spawn EBADF");
	});

	test("keeps the table inside maxRecords by dropping the oldest finished watcher", () => {
		// Every finished record still holds its matches and raw lines; without a bound a session
		// that watched one command after another grew the table for as long as it ran (see #173).
		const { h, ctx } = runtimeHarness(suite, { config: { maxRecords: 3 } });
		const ids: string[] = [];
		for (let n = 0; n < 5; n++) {
			const watch = h.runtime.add({ command: "echo", pattern: "x" }, ctx);
			ids.push(watch.id);
			h.runtime.stop(watch.id);
		}

		const kept = h.runtime.list().map((watch) => watch.id);
		expect(kept).toHaveLength(3);
		// The two oldest went first, and the one just added is still there.
		expect(kept).not.toContain(ids[0]);
		expect(kept).not.toContain(ids[1]);
		expect(kept).toContain(ids[4]);
	});

	test("never evicts a running watcher to make room", () => {
		// `maxWatchers` bounds the running ones; a table of nothing but running records stays
		// over `maxRecords` rather than cutting one loose mid-flight.
		const { h, ctx } = runtimeHarness(suite, { config: { maxRecords: 1, maxWatchers: 3 } });
		h.runtime.add({ command: "sleep", pattern: "x" }, ctx);
		h.runtime.add({ command: "sleep", pattern: "y" }, ctx);

		expect(h.runtime.list()).toHaveLength(2);
		expect(h.runtime.list().every((watch) => watch.status === "running")).toBe(true);
	});

	test("a stopped watcher frees its slot", () => {
		const { h, ctx } = runtimeHarness(suite, { config: { maxWatchers: 1 } });
		h.runtime.add({ command: "build", pattern: "x" }, ctx);
		h.runtime.stop("w1");

		const second = h.runtime.add({ command: "build", pattern: "y" }, ctx);

		expect(second.id).toBe("w2");
		expect(h.runtime.runningCount()).toBe(1);
	});

	test("an exited watcher frees its slot", () => {
		const { h, ctx } = runtimeHarness(suite, { config: { maxWatchers: 1 } });
		h.runtime.add({ command: "build", pattern: "x" }, ctx);
		h.children[0].close(0);

		const second = h.runtime.add({ command: "build", pattern: "y" }, ctx);

		expect(h.runtime.get("w1")?.status).toBe("exited");
		expect(second.id).toBe("w2");
	});

	test("tails merged stdout and stderr", () => {
		const { h, ctx } = runtimeHarness(suite);
		const watch = h.runtime.add({ command: "build", pattern: "FAIL" }, ctx);

		h.children[0].write("ok\n");
		h.children[0].emitStderr("FAIL: stderr line\n");

		expect(h.runtime.matches(watch.id)?.lines).toEqual(["FAIL: stderr line"]);
	});

	test("logs returns the raw sanitized tail, not only matches", () => {
		const { h, ctx } = runtimeHarness(suite);
		const watch = h.runtime.add({ command: "build", pattern: "FAIL" }, ctx);

		h.children[0].write("ok\n\u001b[31mFAIL\u001b[0m\n");

		expect(h.runtime.matches(watch.id)?.lines).toEqual(["FAIL"]);
		expect(h.runtime.logs(watch.id)?.lines).toEqual(["ok", "FAIL"]);
	});

	test("marks a watcher exited when its command closes", () => {
		const { h, ctx } = runtimeHarness(suite);
		const watch = h.runtime.add({ command: "build", pattern: "x" }, ctx);

		h.children[0].close(0);

		expect(h.runtime.get(watch.id)?.status).toBe("exited");
		expect(h.runtime.get(watch.id)?.exitCode).toBe(0);
	});

	test("keeps the signal of a command that was killed", () => {
		const { h, ctx } = runtimeHarness(suite);
		const watch = h.runtime.add({ command: "build", pattern: "x" }, ctx);

		// Node reports a killed child as a null code plus the signal, which is the only account
		// of what happened to it; a bare "exited" reads like a clean finish.
		h.children[0].close(null, "SIGKILL");

		const record = h.runtime.get(watch.id);
		if (!record) throw new Error("the watcher was not listed");
		expect(record.status).toBe("exited");
		expect(record.exitCode).toBeNull();
		// `statusWord` reads this field; `tools.test.ts` holds the sentence it produces.
		expect(record.signal).toBe("SIGKILL");
	});

	test("stop signals the process tree and flushes a partial line", () => {
		const { h, ctx } = runtimeHarness(suite);
		const watch = h.runtime.add({ command: "build", pattern: "FAIL" }, ctx);
		h.children[0].write("FAIL partial");

		expect(h.runtime.stop(watch.id)).toBe(true);
		expect(h.runtime.get(watch.id)?.status).toBe("stopped");
		expect(h.runtime.matches(watch.id)?.lines).toEqual(["FAIL partial"]);
		expect(h.kills[0]?.signal).toBe("SIGTERM");
	});

	test("a stopped watcher ignores output that arrives while its command winds down", () => {
		const { h, ctx } = runtimeHarness(suite);
		const woke: number[] = [];
		h.runtime.onMatch = (matches) => woke.push(matches.length);
		const watch = h.runtime.add({ command: "build", pattern: "FAIL", wake: true }, ctx);
		h.children[0].write("FAIL one\n");

		h.runtime.stop(watch.id);
		// The child is signalled but still open until it closes, so its dying output reaches
		// `onData`; a stopped watcher must not count it or wake a turn with it.
		h.children[0].write("FAIL two\n");

		const record = h.runtime.get(watch.id);
		expect(record?.linesRead).toBe(1);
		expect(record?.matchCount).toBe(1);
		expect(h.runtime.matches(watch.id)?.lines).toEqual(["FAIL one"]);
		expect(h.runtime.logs(watch.id)?.lines).toEqual(["FAIL one"]);
		expect(woke).toEqual([1]);
	});

	test("a stopped command that never closes is escalated to SIGKILL", async () => {
		const { h, ctx } = runtimeHarness(suite);
		const watch = h.runtime.add({ command: "build", pattern: "x" }, ctx);

		h.runtime.stop(watch.id);
		await settle();

		expect(h.kills.some((kill) => kill.signal === "SIGKILL" && kill.force === true)).toBe(true);
	});

	test("a command that closes after SIGTERM is not force-killed", async () => {
		const { h, ctx } = runtimeHarness(suite);
		const watch = h.runtime.add({ command: "build", pattern: "x" }, ctx);

		h.runtime.stop(watch.id);
		h.children[0].close(null, "SIGTERM");
		await settle();

		expect(h.kills.some((kill) => kill.signal === "SIGKILL")).toBe(false);
	});

	test("clear refuses a running watcher unless all is set", () => {
		const { h, ctx } = runtimeHarness(suite);
		const watch = h.runtime.add({ command: "build", pattern: "x" }, ctx);

		expect(h.runtime.clear(watch.id, false).refused).toBeDefined();
		expect(h.runtime.clear(watch.id, true).cleared).toBe(1);
		expect(h.runtime.list()).toHaveLength(0);
	});

	test("clear of an unknown id is a no-op", () => {
		const { h } = runtimeHarness(suite);
		expect(h.runtime.clear("w9")).toEqual({ cleared: 0 });
	});

	test("shutdown is idempotent and leaves nothing running", async () => {
		const { h, ctx } = runtimeHarness(suite);
		h.runtime.add({ command: "build", pattern: "x" }, ctx);

		await h.runtime.shutdown();
		await h.runtime.shutdown();

		expect(h.runtime.list()).toHaveLength(0);
		expect(h.kills.some((kill) => kill.signal === "SIGTERM")).toBe(true);
		expect(h.kills.some((kill) => kill.signal === "SIGKILL" && kill.force === true)).toBe(true);
	});

	test("pending matches survive until marked reported", () => {
		const { h, ctx } = runtimeHarness(suite);
		const watch = h.runtime.add({ command: "build", pattern: "FAIL", label: "ci" }, ctx);
		h.children[0].write("FAIL\n");

		const pending = h.runtime.pendingMatches();
		expect(pending).toHaveLength(1);
		expect(pending[0]?.watcherId).toBe(watch.id);
		expect(pending[0]?.label).toBe("ci");
		expect(pending[0]?.line).toBe("FAIL");

		h.runtime.markReported(pending);
		expect(h.runtime.pendingMatches()).toHaveLength(0);
	});

	test("a wake watcher fires onMatch once per batch with all pending", () => {
		const { h, ctx } = runtimeHarness(suite);
		const batches: number[] = [];
		h.runtime.onMatch = (matches) => batches.push(matches.length);
		h.runtime.add({ command: "build", pattern: "FAIL", wake: true }, ctx);

		h.children[0].write("FAIL one\nFAIL two\n");

		expect(batches).toEqual([2]);
	});

	test("wakeOnMatch is the default for a new watcher", () => {
		const { h, ctx } = runtimeHarness(suite, { config: { wakeOnMatch: true } });
		const seen: number[] = [];
		h.runtime.onMatch = (matches) => seen.push(matches.length);
		h.runtime.add({ command: "build", pattern: "FAIL" }, ctx);
		h.children[0].write("FAIL\n");
		expect(seen).toEqual([1]);
	});

	test("an explicit wake overrides the config default", () => {
		const { h, ctx } = runtimeHarness(suite, { config: { wakeOnMatch: true } });
		const seen: number[] = [];
		h.runtime.onMatch = (matches) => seen.push(matches.length);
		const watch = h.runtime.add({ command: "build", pattern: "FAIL", wake: false }, ctx);
		h.children[0].write("FAIL\n");
		expect(h.runtime.get(watch.id)?.wake).toBe(false);
		expect(seen).toEqual([]);
	});

	test("unseenCount counts every unreported match", () => {
		const { h, ctx } = runtimeHarness(suite);
		h.runtime.add({ command: "build", pattern: "FAIL" }, ctx);
		h.children[0].write("FAIL one\nFAIL two\n");
		expect(h.runtime.unseenCount()).toBe(2);
	});
});
