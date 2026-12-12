/**
 * The launch rule: what runs the daemon's script, and what a session says when nothing can.
 */

import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "bun:test";
import { tempDir } from "../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { bunOnPath, daemonLaunch, type LaunchRuntime } from "./launch.ts";

const temps = makeTempTracker();
afterEach(() => temps.flush());

const SCRIPT = "/repo/extensions/job/daemon/main.ts";

/** A runtime with nothing on PATH, which each case overrides with the one fact it is about. */
function runtime(overrides: Partial<LaunchRuntime> = {}): LaunchRuntime {
	return { interpreter: undefined, path: [], platform: "darwin", ...overrides };
}

/** A directory that is on the launched PATH, and holds whatever the case puts in it. */
function dir(name = "pi-job-launch-"): string {
	return temps.track(tempDir(name));
}

/** A `bun` this platform would run, at `dir`. */
function putBun(path: string): string {
	const bun = join(path, "bun");
	writeFileSync(bun, "#!/bin/sh\nexit 0\n");
	chmodSync(bun, 0o755);
	return bun;
}

describe("the daemon's launch rule", () => {
	test("the interpreter running Pi runs the script, and beats a bun on PATH", () => {
		const path = dir();
		putBun(path);
		expect(daemonLaunch(SCRIPT, runtime({ interpreter: "/opt/bun/bin/bun", path: [path] }))).toEqual({
			command: "/opt/bun/bin/bun",
			args: [SCRIPT],
		});
	});

	test("with no Bun interpreter, the bun on PATH is found and named in full", () => {
		const empty = dir();
		const second = dir();
		const bun = putBun(second);
		const launch = daemonLaunch(SCRIPT, runtime({ path: [empty, second] }));
		expect(launch).toEqual({ command: bun, args: [SCRIPT] });
	});

	test.skipIf(process.platform === "win32")("a file named bun that is not executable is not the runtime", () => {
		const path = dir();
		writeFileSync(join(path, "bun"), "not a program\n");
		chmodSync(join(path, "bun"), 0o644);
		expect(bunOnPath(runtime({ path: [path] }))).toBeUndefined();
		expect("refusal" in daemonLaunch(SCRIPT, runtime({ path: [path] }))).toBe(true);
	});

	test("nothing that can run the daemon is a refusal naming what to install", () => {
		const launch = daemonLaunch(SCRIPT, runtime({ path: [dir()] }));
		if (!("refusal" in launch)) throw new Error("expected a refusal");
		expect(launch.refusal).toContain("The job daemon cannot start");
		expect(launch.refusal).toContain(SCRIPT);
		expect(launch.refusal).toContain("https://bun.sh");
	});

	test("the refusal is one sentence, not a stack of them", () => {
		const launch = daemonLaunch(SCRIPT, runtime());
		if (!("refusal" in launch)) throw new Error("expected a refusal");
		expect(launch.refusal.split("\n")).toHaveLength(1);
	});
});
