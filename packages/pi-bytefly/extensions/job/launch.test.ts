import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { daemonLaunch, defaultLaunchRuntime, nodeRunsTypeScript } from "./launch.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "bytefly-job-launch-"));
	roots.push(dir);
	return dir;
}

const SCRIPT = "/pkg/extensions/job/daemon/main.ts";

describe("job daemon launch", () => {
	test("runs the script directly on the Bun interpreter", () => {
		const launch = daemonLaunch(SCRIPT, { interpreter: "/bun", interpreterArgs: [], path: [], platform: "linux" });
		expect(launch).toEqual({ command: "/bun", args: [SCRIPT] });
	});

	test("runs the script through Node's type transform flag", () => {
		const launch = daemonLaunch(SCRIPT, {
			interpreter: "/node",
			interpreterArgs: ["--experimental-transform-types"],
			path: [],
			platform: "linux",
		});
		expect(launch).toEqual({ command: "/node", args: ["--experimental-transform-types", SCRIPT] });
	});

	test("falls back to a bun on PATH and refuses when neither runtime exists", () => {
		const dir = tempDir();
		const bun = join(dir, "bun");
		writeFileSync(bun, "#!/bin/sh\n");
		chmodSync(bun, 0o755);
		expect(daemonLaunch(SCRIPT, { interpreter: undefined, path: [dir], platform: "linux" })).toEqual({
			command: bun,
			args: [SCRIPT],
		});

		const refused = daemonLaunch(SCRIPT, { interpreter: undefined, path: [], platform: "linux" });
		expect("refusal" in refused).toBe(true);
		if (!("refusal" in refused)) return;
		expect(refused.refusal).toContain("cannot start");
		expect(refused.refusal).toContain("Node 22.7");
	});

	test("detects the Node versions that carry the type transform flag", () => {
		expect(nodeRunsTypeScript("22.7.0")).toBe(true);
		expect(nodeRunsTypeScript("22.19.0")).toBe(true);
		expect(nodeRunsTypeScript("23.0.0")).toBe(true);
		expect(nodeRunsTypeScript("25.9.0")).toBe(true);
		expect(nodeRunsTypeScript("22.6.9")).toBe(false);
		expect(nodeRunsTypeScript("20.19.0")).toBe(false);
		expect(nodeRunsTypeScript(undefined)).toBe(false);
	});

	test("the running process reuses its own interpreter", () => {
		const runtime = defaultLaunchRuntime({});
		expect(runtime.interpreter).toBe(process.execPath);
	});
});
