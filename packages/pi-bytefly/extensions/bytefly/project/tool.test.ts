/**
 * The project activation tool: git initialization/baseline and project-check recording confirm
 * once in the TUI, write only after acceptance, and leave a declined or headless call untouched.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Check } from "typebox/value";
import { ENV_CHECKOUT, ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { PROJECT_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { ProjectResult, registerProjectTool } from "./tool.ts";

let dir = "";
let previousRoot: string | undefined;
let previousCheckout: string | undefined;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "bytefly-project-tool-"));
	previousRoot = process.env.PI_WORKTREE_ROOT;
	previousCheckout = process.env.PI_WORKTREE_MAIN;
	delete process.env.PI_WORKTREE_ROOT;
	delete process.env.PI_WORKTREE_MAIN;
});

afterEach(() => {
	if (previousRoot === undefined) delete process.env.PI_WORKTREE_ROOT;
	else process.env.PI_WORKTREE_ROOT = previousRoot;
	if (previousCheckout === undefined) delete process.env.PI_WORKTREE_MAIN;
	else process.env.PI_WORKTREE_MAIN = previousCheckout;
	rmSync(dir, { recursive: true, force: true });
});

interface CapturedTool {
	name: string;
	execute: (
		toolCallId: string,
		params: Record<string, unknown>,
		signal: unknown,
		onUpdate: unknown,
		ctx: ExtensionContext,
	) => Promise<{ content: Array<{ text: string }>; details: unknown; structuredContent?: unknown; isError?: boolean }>;
}

function tool(
	fakeExec: ExtensionAPI["exec"] = async () => ({ stdout: "", stderr: "", code: 1, killed: false, truncated: false }),
	deps: { gitAvailable?: () => boolean } = {},
): CapturedTool {
	let captured: CapturedTool | undefined;
	const pi = {
		registerTool: (entry: CapturedTool) => {
			captured = entry;
		},
		exec: fakeExec,
	} as unknown as ExtensionAPI;
	registerProjectTool(pi, deps);
	if (captured === undefined) throw new Error("project tool was not registered");
	expect(captured.name).toBe(PROJECT_TOOL);
	return captured;
}

function ctx(options: { hasUI?: boolean; confirm?: boolean } = {}): ExtensionContext {
	return {
		cwd: dir,
		hasUI: options.hasUI ?? true,
		mode: "tui",
		ui: {
			notify: () => {},
			confirm: async () => options.confirm ?? true,
		},
	} as unknown as ExtensionContext;
}

function gitRunner(calls: string[][], options: { committed?: boolean } = {}) {
	return (async (_command: string, args: string[]) => {
		calls.push(args);
		const joined = args.join(" ");
		const ok = (stdout = "") => ({ stdout, stderr: "", code: 0, killed: false });
		const fail = (stderr = "fatal") => ({ stdout: "", stderr, code: 1, killed: false });
		if (joined === "init") return ok();
		if (joined === "symbolic-ref HEAD refs/heads/main") return ok();
		if (joined === "rev-parse --show-toplevel") return ok(`${dir}\n`);
		if (joined === "rev-parse --git-path info/exclude") return ok(`${join(dir, ".git", "info", "exclude")}\n`);
		if (joined === "rev-parse --verify --quiet HEAD") return options.committed ? ok("abc\n") : fail("no head");
		if (joined === "rev-parse --abbrev-ref HEAD") return ok("main\n");
		if (joined === "rev-parse --absolute-git-dir") return ok(`${join(dir, ".git")}\n`);
		if (joined === "rev-parse --path-format=absolute --git-common-dir") return ok(`${join(dir, ".git")}\n`);
		if (joined.startsWith("rev-parse --verify --quiet refs/heads/")) return options.committed ? ok("abc\n") : fail();
		if (joined.startsWith("commit --allow-empty")) return ok();
		return fail();
	}) as ExtensionAPI["exec"];
}

describe("project tool: verify", () => {
	test("detects a manifest command, confirms once, and writes project.check", async () => {
		writeFileSync(join(dir, "bun.lock"), "");
		writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { check: "bun run check" } }));
		const result = await tool().execute("call", { action: "verify" }, undefined, undefined, ctx({ confirm: true }));
		expect(result.isError).toBeUndefined();
		const target = join(dir, ".pi", "bytefly.json");
		expect(JSON.parse(readFileSync(target, "utf8"))).toEqual({ project: { check: "bun run check" } });
		expect(result.structuredContent).toMatchObject({
			action: "verify",
			ok: true,
			command: "bun run check",
			path: target,
		});
		expect(Check(ProjectResult, result.structuredContent)).toBe(true);
	});

	test("a declined or headless verify writes nothing", async () => {
		writeFileSync(join(dir, "bun.lock"), "");
		writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { check: "bun run check" } }));
		const target = join(dir, ".pi", "bytefly.json");

		const declined = await tool().execute("call", { action: "verify" }, undefined, undefined, ctx({ confirm: false }));
		expect(declined.isError).toBeUndefined();
		expect(declined.details).toMatchObject({ ok: false, message: "Cancelled; nothing was written." });
		expect(existsSync(target)).toBe(false);

		const headless = await tool().execute("call", { action: "verify" }, undefined, undefined, ctx({ hasUI: false }));
		expect(headless.isError).toBe(true);
		expect(existsSync(target)).toBe(false);
	});

	test("records the check and privately excludes .pi/ in an existing repository", async () => {
		mkdirSync(join(dir, ".git"), { recursive: true });
		writeFileSync(join(dir, "bun.lock"), "");
		writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { check: "bun run check" } }));
		const calls: string[][] = [];
		const result = await tool(gitRunner(calls, { committed: true })).execute(
			"call",
			{ action: "verify" },
			undefined,
			undefined,
			ctx({ confirm: true }),
		);
		expect(result.isError).toBeUndefined();
		expect(JSON.parse(readFileSync(join(dir, ".pi", "bytefly.json"), "utf8"))).toEqual({
			project: { check: "bun run check" },
		});
		expect(readFileSync(join(dir, ".git", "info", "exclude"), "utf8")).toContain(".pi/");
	});

	test("detects the check in the active worktree while writing settings to the checkout", async () => {
		const worktree = join(dir, "worktree");
		mkdirSync(worktree, { recursive: true });
		writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { check: "main check" } }));
		writeFileSync(join(dir, "bun.lock"), "");
		writeFileSync(join(worktree, "package.json"), JSON.stringify({ scripts: { check: "worktree check" } }));
		writeFileSync(join(worktree, "bun.lock"), "");
		process.env[ENV_ROOT] = worktree;
		process.env[ENV_CHECKOUT] = dir;
		const result = await tool().execute("call", { action: "verify" }, undefined, undefined, ctx({ confirm: true }));
		expect(result.isError).toBeUndefined();
		expect(result.structuredContent).toMatchObject({ action: "verify", ok: true, command: "worktree check" });
		expect(JSON.parse(readFileSync(join(dir, ".pi", "bytefly.json"), "utf8"))).toEqual({
			project: { check: "worktree check" },
		});
		expect(existsSync(join(worktree, ".pi", "bytefly.json"))).toBe(false);
	});

	test("an explicit command wins and a missing command is refused", async () => {
		const explicit = await tool().execute(
			"call",
			{ action: "verify", command: "make check" },
			undefined,
			undefined,
			ctx({ confirm: true }),
		);
		expect(explicit.structuredContent).toMatchObject({ command: "make check", ok: true });
		expect(JSON.parse(readFileSync(join(dir, ".pi", "bytefly.json"), "utf8"))).toEqual({
			project: { check: "make check" },
		});

		const emptyDir = mkdtempSync(join(tmpdir(), "bytefly-project-tool-empty-"));
		try {
			const missing = await tool().execute("call", { action: "verify" }, undefined, undefined, {
				...ctx({ confirm: true }),
				cwd: emptyDir,
			} as ExtensionContext);
			expect(missing.isError).toBe(true);
			expect(existsSync(join(emptyDir, ".pi", "bytefly.json"))).toBe(false);
		} finally {
			rmSync(emptyDir, { recursive: true, force: true });
		}
	});
});

describe("project tool: git", () => {
	test("refuses a missing git with the install door and no confirm or spawn", async () => {
		const calls: string[][] = [];
		const result = await tool(gitRunner(calls), { gitAvailable: () => false }).execute(
			"call",
			{ action: "git" },
			undefined,
			undefined,
			ctx({ confirm: true }),
		);
		expect(result.isError).toBe(true);
		expect(result.details).toMatchObject({
			action: "git",
			ok: false,
			message: "Git is not installed or not on PATH.",
			error: "Install git and make sure `git` is on PATH, then restart Pi.",
		});
		expect(calls).toEqual([]);
		expect(existsSync(join(dir, ".git"))).toBe(false);
	});

	test("confirms and initializes a non-repo on main with the private .pi/ exclude", async () => {
		const calls: string[][] = [];
		const result = await tool(gitRunner(calls)).execute(
			"call",
			{ action: "git" },
			undefined,
			undefined,
			ctx({ confirm: true }),
		);
		expect(result.isError).toBeUndefined();
		expect(result.structuredContent).toMatchObject({ action: "git", ok: true });
		expect(calls.map((args) => args[0])).toContain("init");
		expect(calls.map((args) => args[0])).toContain("commit");
		expect(readFileSync(join(dir, ".git", "info", "exclude"), "utf8")).toContain(".pi/");
	});

	test("decline and headless git actions spawn nothing and write nothing", async () => {
		const calls: string[][] = [];
		const declined = await tool(gitRunner(calls)).execute(
			"call",
			{ action: "git" },
			undefined,
			undefined,
			ctx({ confirm: false }),
		);
		expect(declined.isError).toBeUndefined();
		expect(declined.details).toMatchObject({ ok: false });
		expect(calls).toEqual([]);
		expect(existsSync(join(dir, ".git"))).toBe(false);

		const headlessCalls: string[][] = [];
		const headless = await tool(gitRunner(headlessCalls)).execute(
			"call",
			{ action: "git" },
			undefined,
			undefined,
			ctx({ hasUI: false }),
		);
		expect(headless.isError).toBe(true);
		expect(headlessCalls).toEqual([]);
		expect(existsSync(join(dir, ".git"))).toBe(false);
	});

	test("a repository with commits answers without initializing or confirming", async () => {
		mkdirSync(join(dir, ".git"), { recursive: true });
		const calls: string[][] = [];
		const result = await tool(gitRunner(calls, { committed: true })).execute(
			"call",
			{ action: "git" },
			undefined,
			undefined,
			ctx(),
		);
		expect(result.structuredContent).toMatchObject({ action: "git", ok: true, message: "Already a git repository." });
		expect(result.isError).toBeUndefined();
		expect(calls.map((args) => args[0])).not.toContain("init");
		expect(calls.map((args) => args[0])).not.toContain("commit");
	});
});
