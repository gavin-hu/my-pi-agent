/**
 * The shared git runner forwards an output cap to the host and surfaces its truncation flag,
 * leaving both off ordinary calls.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createExecRunner, type GitResult } from "./runner.ts";

interface Seen {
	command: string;
	args: string[];
	options: Record<string, unknown> | undefined;
}

function fakePi(result: GitResult, seen: Seen[]): Pick<ExtensionAPI, "exec"> {
	return {
		exec: async (command: string, args: string[], options?: Record<string, unknown>) => {
			seen.push({ command, args: [...args], options });
			return {
				stdout: result.stdout,
				stderr: result.stderr,
				code: result.code,
				killed: result.killed ?? false,
				truncated: result.truncated ?? false,
			};
		},
	} as unknown as Pick<ExtensionAPI, "exec">;
}

describe("createExecRunner output caps", () => {
	test("forwards maxBuffer and surfaces truncation", async () => {
		const seen: Seen[] = [];
		const run = createExecRunner(
			fakePi({ stdout: "partial", stderr: "", code: 1, killed: true, truncated: true }, seen),
		);
		const result = await run(["diff", "HEAD"], { cwd: "/tmp", maxBuffer: 1234 });
		expect(seen[0]).toEqual({ command: "git", args: ["diff", "HEAD"], options: { cwd: "/tmp", maxBuffer: 1234 } });
		expect(result).toEqual({ stdout: "partial", stderr: "", code: 1, killed: true, truncated: true });
	});

	test("omits an absent cap and a false truncation flag", async () => {
		const seen: Seen[] = [];
		const run = createExecRunner(fakePi({ stdout: "ok", stderr: "", code: 0 }, seen));
		const result = await run(["status"], { cwd: "/tmp", timeoutMs: 50 });
		expect(seen[0]?.options).toEqual({ cwd: "/tmp", timeout: 50 });
		expect(seen[0]?.options).not.toHaveProperty("maxBuffer");
		expect(result).toEqual({ stdout: "ok", stderr: "", code: 0, killed: false });
		expect("truncated" in result).toBe(false);
	});
});
