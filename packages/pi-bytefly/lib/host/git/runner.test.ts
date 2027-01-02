/**
 * The shared git runner's host seam: output caps and truncation forwarding, and per-call environment
 * isolation so concurrent git calls never observe each other's overlay.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createExecRunner, createProcessRunner, type GitResult } from "./runner.ts";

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

describe("createExecRunner env isolation", () => {
	test("restores a per-call env before the call awaits, so concurrent calls never share it", async () => {
		const seen: Array<{ tag: string; index: string | undefined; prompt: string | undefined }> = [];
		let releaseFirst!: () => void;
		const firstPending = new Promise<void>((resolve) => {
			releaseFirst = resolve;
		});
		const pi = {
			exec: async (_command: string, args: string[]) => {
				seen.push({
					tag: args[0] ?? "",
					index: process.env.GIT_INDEX_FILE,
					prompt: process.env.GIT_TERMINAL_PROMPT,
				});
				if (args[0] === "add") await firstPending;
				return { stdout: "", stderr: "", code: 0, killed: false, truncated: false };
			},
		} as unknown as Pick<ExtensionAPI, "exec">;
		const previousIndex = process.env.GIT_INDEX_FILE;
		const previousPrompt = process.env.GIT_TERMINAL_PROMPT;
		delete process.env.GIT_INDEX_FILE;
		delete process.env.GIT_TERMINAL_PROMPT;
		try {
			const run = createExecRunner(pi);
			const first = run(["add"], { cwd: "/tmp", env: { GIT_INDEX_FILE: "/tmp/index.one" } });
			expect(process.env.GIT_INDEX_FILE).toBeUndefined();
			const second = run(["fetch"], { cwd: "/tmp", env: { GIT_TERMINAL_PROMPT: "0" } });
			expect(process.env.GIT_TERMINAL_PROMPT).toBeUndefined();
			await second;
			releaseFirst();
			await first;
			expect(seen).toEqual([
				{ tag: "add", index: "/tmp/index.one", prompt: undefined },
				{ tag: "fetch", index: undefined, prompt: "0" },
			]);
			expect(process.env.GIT_INDEX_FILE).toBeUndefined();
			expect(process.env.GIT_TERMINAL_PROMPT).toBeUndefined();
		} finally {
			if (previousIndex === undefined) delete process.env.GIT_INDEX_FILE;
			else process.env.GIT_INDEX_FILE = previousIndex;
			if (previousPrompt === undefined) delete process.env.GIT_TERMINAL_PROMPT;
			else process.env.GIT_TERMINAL_PROMPT = previousPrompt;
		}
	});

	test("restores a per-call env when pi.exec rejects", async () => {
		const pi = {
			exec: async () => {
				throw new Error("host unavailable");
			},
		} as unknown as Pick<ExtensionAPI, "exec">;
		const previous = process.env.GIT_INDEX_FILE;
		delete process.env.GIT_INDEX_FILE;
		try {
			const run = createExecRunner(pi);
			const call = run(["status"], { cwd: "/tmp", env: { GIT_INDEX_FILE: "/tmp/index.two" } });
			expect(process.env.GIT_INDEX_FILE).toBeUndefined();
			await expect(call).rejects.toThrow("host unavailable");
			expect(process.env.GIT_INDEX_FILE).toBeUndefined();
		} finally {
			if (previous === undefined) delete process.env.GIT_INDEX_FILE;
			else process.env.GIT_INDEX_FILE = previous;
		}
	});
});

describe("createProcessRunner", () => {
	test("runs git without a Pi host", async () => {
		const run = createProcessRunner({ timeoutMs: 4000 });
		const result = await run(["--version"], { cwd: process.cwd() });
		expect(result.code).toBe(0);
		expect(result.killed).toBe(false);
		expect(result.stdout).toContain("git version");
	});

	test("maps an output cap to truncation and a normalized code", async () => {
		const run = createProcessRunner();
		const result = await run(["--version"], { cwd: process.cwd(), maxBuffer: 1 });
		expect(result.code).toBe(1);
		expect(result.truncated).toBe(true);
		expect(typeof result.killed).toBe("boolean");
	});

	test("overlays the per-call environment on the child process", async () => {
		const run = createProcessRunner();
		const normal = await run(["rev-parse", "--git-dir"], { cwd: process.cwd() });
		expect(normal.code).toBe(0);
		const overridden = await run(["rev-parse", "--git-dir"], {
			cwd: process.cwd(),
			env: { GIT_DIR: "/nonexistent/git-dir-for-runner-test" },
		});
		expect(overridden.code).not.toBe(0);
	});
});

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

	test("applies the runner default timeout only when the call names none, and forwards signal", async () => {
		const seen: Seen[] = [];
		const signal = new AbortController().signal;
		const run = createExecRunner(fakePi({ stdout: "", stderr: "", code: 0 }, seen), { timeoutMs: 4000 });
		await run(["status"], { cwd: "/tmp", signal, maxBuffer: 99 });
		await run(["diff"], { cwd: "/tmp", timeoutMs: 25 });
		expect(seen[0]?.options).toEqual({ cwd: "/tmp", timeout: 4000, signal, maxBuffer: 99 });
		expect(seen[1]?.options).toEqual({ cwd: "/tmp", timeout: 25 });
	});
});
