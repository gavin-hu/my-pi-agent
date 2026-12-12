import { mkdtempSync, rmSync } from "node:fs";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG, type WatchConfig } from "@gavin-hu/pi-bytefly/extensions/job/watch/config.ts";
import type { KillTreeFn, SpawnFn } from "@gavin-hu/pi-bytefly/lib/host/spawn.ts";
import { createWatchRuntime, type WatchRuntime } from "@gavin-hu/pi-bytefly/extensions/job/watch/runtime.ts";
import type { WatchRecord } from "@gavin-hu/pi-bytefly/extensions/job/watch/types.ts";
import { makeClock, type Clock } from "../clock.ts";
import { fakeCtx as sharedFakeCtx, type FakeCtxResult } from "../context.ts";
import { makeJobSpawn, type JobChild } from "../process.ts";

export { makeJobSpawn as makeFakeSpawn, JobChild as FakeChild, settle, waitFor } from "../process.ts";

type FakeCtx = FakeCtxResult;

/** A settled `WatchRecord` a formatting or screen test can vary one field of. */
export function makeWatchRecord(overrides: Partial<WatchRecord> = {}): WatchRecord {
	return {
		id: "w1",
		label: "errors",
		source: { kind: "file", path: "/tmp/app.log" },
		pattern: "error",
		exclude: [],
		caseSensitive: false,
		wake: false,
		fromStart: false,
		status: "running",
		startedAt: 1000,
		linesRead: 3,
		matchCount: 1,
		...overrides,
	};
}

/** A minimal `ExtensionContext` for runtime and event handlers. */
export function makeCtx(options: { cwd?: string; mode?: string; sessionId?: string } = {}): FakeCtx {
	return sharedFakeCtx({
		mode: options.mode ?? "print",
		hasUI: false,
		cwd: options.cwd ?? "/tmp/watch-work",
		sessionId: options.sessionId ?? "s1",
	});
}

interface Harness {
	runtime: WatchRuntime;
	config: WatchConfig;
	clock: Clock;
	/** Temp directory tests may write watched files into. */
	dir: string;
	spawn: SpawnFn;
	children: JobChild[];
	kills: Array<{ pid: number; signal: NodeJS.Signals; force?: boolean }>;
	cleanup: () => void;
}

/** Build a runtime wired to fake process primitives and a temp file directory. */
function makeHarness(options: { script?: (child: JobChild) => void; config?: Partial<WatchConfig> } = {}): Harness {
	const clock = makeClock(1000);
	const dir = mkdtempSync(join(tmpdir(), "pi-watch-"));
	const config: WatchConfig = { ...DEFAULT_CONFIG, pollMs: 1_000_000, ...options.config };
	const { spawn, children } = makeJobSpawn(options.script);
	const kills: Harness["kills"] = [];
	const killTree: KillTreeFn = (pid, signal, force) => {
		kills.push({ pid, signal, force });
	};
	const runtime = createWatchRuntime({
		spawn,
		killTree,
		now: () => clock.advance(10),
		config,
		autoClock: false,
		// The fake child never closes on a signal, so escalation must be immediate
		// for a stop test to observe the force kill.
		killGraceMs: 0,
	});

	return {
		runtime,
		config,
		clock,
		dir,
		spawn,
		children,
		kills,
		cleanup: () => rmSync(dir, { recursive: true, force: true }),
	};
}

interface HarnessSuite {
	makeHarness: (options?: Parameters<typeof makeHarness>[0]) => Harness;
	cleanup: () => void;
}

/**
 * The watch runtime over a fresh temp dir, loaded as the session that uses it.
 *
 * Both watch suites start here — the file tailers and the command watchers — so a case
 * differing only in the file it writes is a case in the same suite.
 */
export function runtimeHarness(
	suite: HarnessSuite,
	options: { config?: Partial<WatchConfig> } = {},
): { h: Harness; ctx: ExtensionContext } {
	const h = suite.makeHarness(options);
	const { ctx } = makeCtx({ cwd: h.dir });
	h.runtime.load(ctx);
	return { h, ctx };
}

/** Build a suite-scoped harness factory whose `cleanup` removes every harness. */
export function makeHarnessSuite(): HarnessSuite {
	const live: Harness[] = [];
	return {
		makeHarness: (options) => {
			const harness = makeHarness(options);
			live.push(harness);
			return harness;
		},
		cleanup: () => {
			for (const harness of live.splice(0)) harness.cleanup();
		},
	};
}
