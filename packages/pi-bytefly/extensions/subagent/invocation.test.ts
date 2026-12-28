/**
 * Resolving how to launch a nested `pi`, and a script packaged with this one.
 *
 * Every case injects the process facts, so no test runs a second interpreter.
 */

import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import {
	CONTRACT_OVERRIDE,
	composeSystemPrompt,
	getPiInvocation,
	getScriptInvocation,
	type PiRuntime,
	READ_ONLY_NOTE,
	READ_ONLY_TOOLS,
	readOnlyTools,
} from "./invocation.ts";
import { BUILTIN_AGENTS } from "./agents.ts";

describe("getPiInvocation", () => {
	/** A path that exists, standing in for Pi's own entry script. */
	const SCRIPT = join(import.meta.dir, "invocation.ts");

	/** Process facts, defaulting to a plain Node run of the entry script. */
	function runtime(overrides: Partial<PiRuntime> = {}): PiRuntime {
		return { execPath: "/usr/local/bin/node", entryScript: SCRIPT, ...overrides };
	}

	test("reuses the interpreter and the entry script it was started with", () => {
		expect(getPiInvocation(["--version"], runtime())).toEqual({
			command: "/usr/local/bin/node",
			args: [SCRIPT, "--version"],
		});
	});

	test("falls back to pi on PATH when the runtime was given no script", () => {
		expect(getPiInvocation(["--version"], runtime({ entryScript: undefined }))).toEqual({
			command: "pi",
			args: ["--version"],
		});
	});

	test("skips a script path that does not exist", () => {
		expect(getPiInvocation([], runtime({ entryScript: join(import.meta.dir, "no-such-file.ts") }))).toEqual({
			command: "pi",
			args: [],
		});
	});

	test("skips a bundled Bun script, which no other process can run", () => {
		const bundled = runtime({ execPath: "/usr/local/bin/bun", entryScript: "/$bunfs/root/pi" });
		expect(getPiInvocation([], bundled)).toEqual({ command: "pi", args: [] });
	});

	test("re-executes a standalone pi instead of reading a user argument as a script", () => {
		const standalone = runtime({ execPath: "/usr/local/bin/pi", entryScript: "notes.md" });
		expect(getPiInvocation(["notes.md"], standalone)).toEqual({
			command: "/usr/local/bin/pi",
			args: ["notes.md"],
		});
	});

	test("treats a compiled Bun build as standalone whatever the binary is called", () => {
		const compiled = runtime({ execPath: "/opt/homebrew/bin/my-pi", entryScript: undefined, bunVersion: "1.4.3" });
		expect(getPiInvocation([], compiled)).toEqual({ command: "/opt/homebrew/bin/my-pi", args: [] });
	});

	test("still reuses the script for an interpreter under another name", () => {
		expect(getPiInvocation([], runtime({ execPath: "/usr/bin/nodejs" }))).toEqual({
			command: "/usr/bin/nodejs",
			args: [SCRIPT],
		});
	});

	test("runs a packaged script on this Bun", () => {
		const bun = runtime({ execPath: "/usr/local/bin/bun", bunVersion: "1.4.3" });
		expect(getScriptInvocation(SCRIPT, bun)).toEqual({ command: "/usr/local/bin/bun", args: [SCRIPT] });
	});

	test("falls back to bun on PATH outside Bun", () => {
		expect(getScriptInvocation(SCRIPT, runtime())).toEqual({ command: "bun", args: ["--version"] });
	});

	test("returns a missing script as itself, so the probe fails on the file", () => {
		const missing = join(import.meta.dir, "no-such-file.ts");
		expect(getScriptInvocation(missing, runtime())).toEqual({ command: missing, args: [] });
	});
});

describe("readOnlyTools", () => {
	test("includes the git and code tools and keeps the built-in explorers narrowed to readers", () => {
		expect(READ_ONLY_TOOLS).toContain("git");
		expect(READ_ONLY_TOOLS).toContain("code");
		const explorer = BUILTIN_AGENTS.find((agent) => agent.name === "explorer");
		expect(explorer).toBeDefined();
		expect(readOnlyTools(explorer!)).toContain("git");
		expect(readOnlyTools(explorer!)).toContain("code");
		const reviewer = BUILTIN_AGENTS.find((agent) => agent.name === "reviewer");
		expect(reviewer).toBeDefined();
		const tools = readOnlyTools(reviewer!);
		expect(tools).toContain("git");
		expect(tools).toContain("code");
		expect(tools).not.toContain("bash");
	});
});

describe("the reviewer prompt", () => {
	const reviewer = BUILTIN_AGENTS.find((agent) => agent.name === "reviewer");
	if (reviewer === undefined) throw new Error("reviewer agent is missing");

	test("points repository inspection at the git tool, not bash", () => {
		expect(reviewer.systemPrompt).toContain("`git` tool");
		expect(reviewer.systemPrompt).toContain("`diff`, `log`, and `show`");
		expect(reviewer.systemPrompt).not.toContain("Bash is for read-only commands only");
		expect(reviewer.systemPrompt).not.toContain("Run `git diff`");
	});
});

describe("composeSystemPrompt", () => {
	test("ends with the contract rule so a template's Markdown format cannot outrank it", () => {
		const prompt = composeSystemPrompt("You are an explorer.\n\nOutput format:\n## Files");
		expect(prompt.startsWith("You are an explorer.")).toBe(true);
		expect(prompt.endsWith(CONTRACT_OVERRIDE)).toBe(true);
	});

	test("puts the read-only note before the contract rule, not after it", () => {
		const prompt = composeSystemPrompt("You are an explorer.", true);
		const noteAt = prompt.indexOf(READ_ONLY_NOTE);
		const contractAt = prompt.indexOf(CONTRACT_OVERRIDE);
		expect(noteAt).toBeGreaterThan(0);
		expect(contractAt).toBeGreaterThan(noteAt);
		expect(prompt.endsWith(CONTRACT_OVERRIDE)).toBe(true);
	});

	test("omits the read-only note when the run is not forced read-only", () => {
		const prompt = composeSystemPrompt("You are an explorer.");
		expect(prompt).not.toContain(READ_ONLY_NOTE);
		expect(prompt.endsWith(CONTRACT_OVERRIDE)).toBe(true);
	});
});
