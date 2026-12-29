/**
 * The `code` tool's argv, refusals, structured output, telemetry-off runner,
 * checkout-local index flow and integration with plan/read-only guards.
 */

import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { ENV_GIT_READ_ONLY, ENV_ROOT, resolveEffectiveCwd } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { effectOf } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { CODE_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { CODEGRAPH_NOT_INSTALLED, codeArgv, registerCodeTool, type CodeToolDeps } from "./tool.ts";
import { createCodeRunner, codegraphOnPath, CODE_RUNNER_ENV, type CodeResult, type RunCode } from "./runner.ts";
import type { CodeDetails } from "./schema.ts";
import { indexPath } from "./workspace.ts";

const roots: string[] = [];
const savedReadOnly = process.env[ENV_GIT_READ_ONLY];
const savedRoot = process.env[ENV_ROOT];

function dir(): string {
	const root = mkdtempSync(join(tmpdir(), "bytefly-code-tool-"));
	roots.push(root);
	return root;
}

function addIndex(root: string): void {
	mkdirSync(join(root, ".codegraph"), { recursive: true });
	writeFileSync(indexPath(root), "index");
}

beforeEach(() => {
	delete process.env[ENV_ROOT];
});

afterEach(() => {
	if (savedReadOnly === undefined) delete process.env[ENV_GIT_READ_ONLY];
	else process.env[ENV_GIT_READ_ONLY] = savedReadOnly;
	delete process.env[ENV_ROOT];
});

afterAll(() => {
	if (savedReadOnly === undefined) delete process.env[ENV_GIT_READ_ONLY];
	else process.env[ENV_GIT_READ_ONLY] = savedReadOnly;
	if (savedRoot === undefined) delete process.env[ENV_ROOT];
	else process.env[ENV_ROOT] = savedRoot;
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

interface RegisteredTool {
	name: string;
	outputSchema?: unknown;
	execute: (
		toolCallId: string,
		params: unknown,
		signal?: AbortSignal,
		onUpdate?: unknown,
		ctx?: unknown,
	) => Promise<{
		content: { type?: string; text?: string }[];
		details?: unknown;
		structuredContent?: unknown;
		isError?: boolean;
	}>;
}

function captureTool(deps: CodeToolDeps): { tool: RegisteredTool; pi: ExtensionAPI } {
	let captured: RegisteredTool | undefined;
	const pi = {
		registerTool: (tool: unknown) => {
			captured = tool as RegisteredTool;
		},
		on: () => () => {},
		events: { on: () => () => {}, emit: () => {} },
	} as unknown as ExtensionAPI;
	registerCodeTool(pi, deps);
	if (captured === undefined) throw new Error("code tool was not registered");
	return { tool: captured, pi };
}

interface RecordedCall {
	argv: string[];
	cwd: string;
}

function fakeRun(
	reply: (argv: string[], root: string) => Partial<CodeResult> | Promise<Partial<CodeResult>> = () => ({}),
): {
	calls: RecordedCall[];
	run: RunCode;
} {
	const calls: RecordedCall[] = [];
	const run: RunCode = async (argv, options) => {
		calls.push({ argv, cwd: options.cwd });
		const result = await reply(argv, options.cwd);
		return { stdout: "", stderr: "", code: 0, ...result };
	};
	return { calls, run };
}

function ctxFor(root: string, patch: Record<string, unknown> = {}): ExtensionContext {
	return {
		cwd: root,
		hasUI: false,
		sessionManager: { getBranch: () => [] },
		...patch,
	} as unknown as ExtensionContext;
}

const noInitConfig = () => ({ autoIndex: "off" as const, autoSync: false });

describe("code argv", () => {
	const root = "/repo";

	test("builds typed argv for all eleven actions", () => {
		expect(codeArgv({ action: "explore", query: "auth", maxFiles: 3 }, root)).toEqual([
			"explore",
			"auth",
			"--path",
			root,
			"--max-files",
			"3",
		]);
		expect(codeArgv({ action: "node", symbol: "login" }, root)).toEqual(["node", "login", "--path", root]);
		expect(codeArgv({ action: "node", file: "auth.ts", offset: 10, limit: 20 }, root)).toEqual([
			"node",
			"--path",
			root,
			"--file",
			"auth.ts",
			"--offset",
			"10",
			"--limit",
			"20",
		]);
		expect(codeArgv({ action: "search", query: "login", kind: "function", limit: 5 }, root)).toEqual([
			"query",
			"login",
			"--path",
			root,
			"--json",
			"--kind",
			"function",
			"--limit",
			"5",
		]);
		expect(codeArgv({ action: "files", filter: "src", pattern: "*.ts" }, root)).toEqual([
			"files",
			"--path",
			root,
			"--json",
			"--filter",
			"src",
			"--pattern",
			"*.ts",
		]);
		expect(codeArgv({ action: "callers", symbol: "login", file: "auth.ts", limit: 10 }, root)).toEqual([
			"callers",
			"login",
			"--path",
			root,
			"--json",
			"--file",
			"auth.ts",
			"--limit",
			"10",
		]);
		expect(codeArgv({ action: "callees", symbol: "login" }, root)).toEqual([
			"callees",
			"login",
			"--path",
			root,
			"--json",
		]);
		expect(codeArgv({ action: "impact", symbol: "login", file: "auth.ts", depth: 3 }, root)).toEqual([
			"impact",
			"login",
			"--path",
			root,
			"--json",
			"--file",
			"auth.ts",
			"--depth",
			"3",
		]);
		expect(codeArgv({ action: "implementations", symbol: "Store", depth: 2 }, root)).toEqual([
			"implementations",
			"Store",
			"--path",
			root,
			"--json",
			"--depth",
			"2",
		]);
		expect(
			codeArgv({ action: "affected", files: ["src/a.ts", "src/b.ts"], depth: 3, filter: "*.test.ts" }, root),
		).toEqual([
			"affected",
			"--path",
			root,
			"--json",
			"--depth",
			"3",
			"--filter",
			"*.test.ts",
			"--",
			"src/a.ts",
			"src/b.ts",
		]);
		expect(codeArgv({ action: "cycles" }, root)).toEqual(["cycles", "--json", root]);
		expect(codeArgv({ action: "status" }, root)).toEqual(["status", "--json", root]);
	});

	test("refuses missing fields, leading dashes, control characters and invalid node combinations", () => {
		expect(() => codeArgv({ action: "explore" }, root)).toThrow("needs a `query`");
		expect(() => codeArgv({ action: "search", query: "-x" }, root)).toThrow('cannot start with "-"');
		expect(() => codeArgv({ action: "node", symbol: "bad\u0007name" }, root)).toThrow("control characters");
		expect(() => codeArgv({ action: "node" }, root)).toThrow("needs a `symbol` or a `file`");
		expect(() => codeArgv({ action: "node", symbol: "login", limit: 5 }, root)).toThrow("file mode");
		expect(() => codeArgv({ action: "affected" }, root)).toThrow("needs the changed source `files`");
		expect(() => codeArgv({ action: "affected", files: ["-x"] }, root)).toThrow('cannot start with "-"');
		expect(() => codeArgv({ action: "search", query: "login", limit: 0 }, root)).toThrow("integer from 1");
	});
});

describe("code tool results", () => {
	test("searches parse JSON into data and mirror it", async () => {
		const root = dir();
		addIndex(root);
		const payload = [{ node: { name: "login", filePath: "auth.ts", startLine: 12 } }];
		const { calls, run } = fakeRun(() => ({ stdout: JSON.stringify(payload) }));
		const { tool } = captureTool({ run, codegraphAvailable: () => true, config: noInitConfig });
		const result = await tool.execute("call", { action: "search", query: "login" }, undefined, undefined, ctxFor(root));
		expect(calls[0]?.argv).toEqual(["query", "login", "--path", root, "--json"]);
		expect(result.isError).toBeUndefined();
		const details = result.details as CodeDetails;
		expect(details.data).toEqual(payload);
		expect((result.structuredContent as { data?: unknown }).data).toEqual(payload);
	});

	test("cycles exit 1 with JSON is data, while a malformed exit 1 is an error", async () => {
		const root = dir();
		addIndex(root);
		const { run } = fakeRun((argv) =>
			argv[0] === "cycles"
				? { code: 1, stdout: JSON.stringify({ count: 1, cycles: [["a.ts", "b.ts"]] }) }
				: { code: 0, stdout: "[]" },
		);
		const { tool } = captureTool({ run, codegraphAvailable: () => true, config: noInitConfig });
		const ok = await tool.execute("call", { action: "cycles" }, undefined, undefined, ctxFor(root));
		expect(ok.isError).toBeUndefined();
		expect(ok.details).toMatchObject({ action: "cycles", exitCode: 1, data: { count: 1 } });

		const failedRun = fakeRun(() => ({ code: 1, stderr: "cycles failed: boom" }));
		const failed = captureTool({ run: failedRun.run, codegraphAvailable: () => true, config: noInitConfig });
		const bad = await failed.tool.execute("call", { action: "cycles" }, undefined, undefined, ctxFor(root));
		expect(bad.isError).toBe(true);
		expect(bad.details).toMatchObject({ action: "cycles", exitCode: 1, error: "cycles failed: boom" });
	});

	test("refuses stray fields, a missing CLI and invalid fields without spawning", async () => {
		const root = dir();
		const { calls, run } = fakeRun();
		const available = captureTool({ run, codegraphAvailable: () => true, config: noInitConfig });
		const stray = await available.tool.execute(
			"call",
			{ action: "status", query: "nope" },
			undefined,
			undefined,
			ctxFor(root),
		);
		expect(stray.isError).toBe(true);
		expect(stray.structuredContent).toEqual({
			action: "status",
			argv: [],
			exitCode: 1,
			error: expect.stringContaining("status does not act on query"),
		});
		const missing = await available.tool.execute("call", { action: "explore" }, undefined, undefined, ctxFor(root));
		expect(missing.isError).toBe(true);
		expect((missing.structuredContent as { error?: string }).error).toContain("needs a `query`");
		expect(calls).toEqual([]);

		const noCli = captureTool({ run, codegraphAvailable: () => false, config: noInitConfig });
		const refused = await noCli.tool.execute(
			"call",
			{ action: "search", query: "login" },
			undefined,
			undefined,
			ctxFor(root),
		);
		expect(refused.isError).toBe(true);
		expect((refused.structuredContent as { error?: string }).error).toBe(CODEGRAPH_NOT_INSTALLED);
		expect(calls).toEqual([]);
	});

	test("status never triggers init or sync, even on a missing index", async () => {
		const root = dir();
		const { calls, run } = fakeRun(() => ({
			stdout: JSON.stringify({ initialized: false, projectPath: root }),
		}));
		const { tool } = captureTool({
			run,
			codegraphAvailable: () => true,
			config: () => ({ autoIndex: "on", autoSync: true }),
		});
		const result = await tool.execute("call", { action: "status" }, undefined, undefined, ctxFor(root));
		expect(result.isError).toBeUndefined();
		expect(calls.map((call) => call.argv)).toEqual([["status", "--json", root]]);
		expect(result.details).toMatchObject({ action: "status", data: { initialized: false } });
	});

	test("status reports worktree mismatch and pending changes without maintaining the index", async () => {
		const root = dir();
		const status = {
			initialized: true,
			fileCount: 10,
			pendingChanges: { added: 1, modified: 2, removed: 0 },
			worktreeMismatch: { worktreeRoot: "/wt", indexRoot: "/main" },
		};
		const { calls, run } = fakeRun(() => ({ stdout: JSON.stringify(status) }));
		const { tool } = captureTool({
			run,
			codegraphAvailable: () => true,
			config: () => ({ autoIndex: "on", autoSync: true }),
		});
		const result = await tool.execute("call", { action: "status" }, undefined, undefined, ctxFor(root));
		expect(result.isError).toBeUndefined();
		expect(result.details).toMatchObject({
			action: "status",
			data: status,
		});
		expect(calls.map((call) => call.argv[0])).toEqual(["status"]);
		expect(result.details).not.toHaveProperty("maintenance");
	});

	test("a linked worktree refuses a main-only index and queries its own root once indexed", async () => {
		const main = dir();
		mkdirSync(join(main, ".git", "worktrees", "wt"), { recursive: true });
		addIndex(main);
		const wt = join(main, ".pi", "worktrees", "wt");
		mkdirSync(wt, { recursive: true });
		writeFileSync(join(wt, ".git"), `gitdir: ${join(main, ".git", "worktrees", "wt")}\n`);
		const { calls, run } = fakeRun(() => ({ stdout: JSON.stringify([]) }));
		const { tool } = captureTool({
			run,
			codegraphAvailable: () => true,
			config: noInitConfig,
		});
		const refused = await tool.execute("call", { action: "search", query: "login" }, undefined, undefined, ctxFor(wt));
		expect(refused.isError).toBe(true);
		expect((refused.structuredContent as { error?: string }).error).toContain("no CodeGraph index");
		expect(calls).toEqual([]);

		addIndex(wt);
		const queried = await tool.execute("call", { action: "search", query: "login" }, undefined, undefined, ctxFor(wt));
		expect(queried.isError).toBeUndefined();
		expect(calls).toEqual([{ argv: ["query", "login", "--path", wt, "--json"], cwd: wt }]);
	});

	test("a successful result keeps stderr as a warning in details and model text", async () => {
		const root = dir();
		addIndex(root);
		const { run } = fakeRun(() => ({
			stdout: JSON.stringify([{ node: { name: "login" } }]),
			stderr: "Results truncated at 10; pass --limit to widen.\n",
		}));
		const { tool } = captureTool({ run, codegraphAvailable: () => true, config: noInitConfig });
		const result = await tool.execute("call", { action: "search", query: "login" }, undefined, undefined, ctxFor(root));
		expect(result.isError).toBeUndefined();
		const details = result.details as CodeDetails;
		expect(details.warning).toContain("Results truncated");
		expect((result.structuredContent as { warning?: string }).warning).toContain("Results truncated");
		expect(result.content[0]?.text).toContain("Results truncated");
	});

	test("auto init from a checkout subdirectory builds at the checkout root", async () => {
		const main = dir();
		mkdirSync(join(main, ".git"), { recursive: true });
		const sub = join(main, "packages", "app");
		mkdirSync(sub, { recursive: true });
		const { calls, run } = fakeRun((argv) => {
			if (argv[0] === "init") addIndex(main);
			return { stdout: "[]" };
		});
		const { tool } = captureTool({
			run,
			codegraphAvailable: () => true,
			config: () => ({ autoIndex: "on", autoSync: false }),
		});
		const result = await tool.execute("call", { action: "search", query: "login" }, undefined, undefined, ctxFor(sub));
		expect(result.isError).toBeUndefined();
		expect(calls.map((call) => call.argv)).toEqual([
			["init", "--yes", "--local-only", main],
			["query", "login", "--path", sub, "--json"],
		]);
		expect(calls.map((call) => call.cwd)).toEqual([main, sub]);
	});

	test("auto init asks once, runs init and then queries; later queries skip confirm", async () => {
		const root = dir();
		let confirms = 0;
		const { calls, run } = fakeRun((argv) => {
			if (argv[0] === "init") {
				addIndex(root);
				return { code: 0 };
			}
			return { code: 0, stdout: "[]" };
		});
		const { tool } = captureTool({
			run,
			codegraphAvailable: () => true,
			config: () => ({ autoIndex: "ask", autoSync: true }),
		});
		const ctx = ctxFor(root, {
			hasUI: true,
			ui: {
				confirm: async () => {
					confirms += 1;
					return true;
				},
			},
		});
		const first = await tool.execute("call", { action: "search", query: "login" }, undefined, undefined, ctx);
		expect(first.isError).toBeUndefined();
		expect(first.details).toMatchObject({
			action: "search",
			maintenance: { indexed: true },
			data: [],
		});
		expect(confirms).toBe(1);
		expect(calls.map((call) => call.argv[0])).toEqual(["init", "query"]);

		const second = await tool.execute("call", { action: "search", query: "login" }, undefined, undefined, ctx);
		expect(second.isError).toBeUndefined();
		expect(confirms).toBe(1);
		expect(calls.map((call) => call.argv[0])).toEqual(["init", "query", "query"]);
	});

	test("auto sync runs before a query when not already synced", async () => {
		const root = dir();
		addIndex(root);
		const { calls, run } = fakeRun((argv) =>
			argv[0] === "sync" ? { code: 0 } : { code: 0, stdout: JSON.stringify([{ node: { name: "login" } }]) },
		);
		const { tool } = captureTool({
			run,
			codegraphAvailable: () => true,
			config: () => ({ autoIndex: "ask", autoSync: true }),
		});
		const result = await tool.execute("call", { action: "search", query: "login" }, undefined, undefined, ctxFor(root));
		expect(result.isError).toBeUndefined();
		expect(calls.map((call) => call.argv[0])).toEqual(["sync", "query"]);
		expect(result.details).toMatchObject({ maintenance: { synced: true } });
	});

	test("plan mode and read-only children skip maintenance and refuse a missing index", async () => {
		const root = dir();
		const { calls, run } = fakeRun();
		const { tool } = captureTool({
			run,
			codegraphAvailable: () => true,
			config: () => ({ autoIndex: "on", autoSync: true }),
		});
		const planCtx = ctxFor(root, {
			sessionManager: {
				getBranch: () => [{ type: "custom", customType: "plan-mode", data: { enabled: true } }],
			},
		});
		const plan = await tool.execute("call", { action: "search", query: "login" }, undefined, undefined, planCtx);
		expect(plan.isError).toBe(true);
		expect((plan.structuredContent as { error?: string }).error).toContain("plan mode is read-only");

		process.env[ENV_GIT_READ_ONLY] = "1";
		const readOnly = await tool.execute(
			"call",
			{ action: "search", query: "login" },
			undefined,
			undefined,
			ctxFor(root),
		);
		expect(readOnly.isError).toBe(true);
		expect((readOnly.structuredContent as { error?: string }).error).toContain("read-only delegation");
		expect(calls).toEqual([]);
	});

	test("unknown plan-mode state fails closed and refuses index writes", async () => {
		const root = dir();
		const { calls, run } = fakeRun();
		const { tool } = captureTool({
			run,
			codegraphAvailable: () => true,
			config: () => ({ autoIndex: "on", autoSync: true }),
		});
		const states = [
			ctxFor(root, {
				sessionManager: {
					getBranch: () => {
						throw new Error("branch read failed");
					},
				},
			}),
			ctxFor(root, { sessionManager: { getBranch: () => "not-an-array" } }),
			{ cwd: root, hasUI: false } as unknown as ExtensionContext,
		];
		for (const ctx of states) {
			const result = await tool.execute("call", { action: "search", query: "login" }, undefined, undefined, ctx);
			expect(result.isError).toBe(true);
			expect((result.structuredContent as { error?: string }).error).toContain("plan mode is read-only");
		}
		expect(calls).toEqual([]);
	});
});

describe("the local-only runner", () => {
	test("overlays telemetry-off env and a per-spawn env for the child start and restores it", async () => {
		const savedTrack = process.env.DO_NOT_TRACK;
		const savedTelemetry = process.env.CODEGRAPH_TELEMETRY;
		const savedForceWatch = process.env.CODEGRAPH_FORCE_WATCH;
		delete process.env.DO_NOT_TRACK;
		delete process.env.CODEGRAPH_TELEMETRY;
		delete process.env.CODEGRAPH_FORCE_WATCH;
		let seen: { track?: string; telemetry?: string; forceWatch?: string } = {};
		const run = createCodeRunner({
			exec: async (command: string, args: string[]) => {
				expect(command).toBe("codegraph");
				expect(args).toEqual(["status"]);
				seen = {
					track: process.env.DO_NOT_TRACK,
					telemetry: process.env.CODEGRAPH_TELEMETRY,
					forceWatch: process.env.CODEGRAPH_FORCE_WATCH,
				};
				return { stdout: "{}", stderr: "", code: 0 };
			},
		} as unknown as Pick<ExtensionAPI, "exec">);
		try {
			const result = await run(["status"], { cwd: "/repo", env: { CODEGRAPH_FORCE_WATCH: "1" } });
			expect(result).toMatchObject({ stdout: "{}", code: 0 });
			expect(seen).toEqual({
				track: CODE_RUNNER_ENV.DO_NOT_TRACK,
				telemetry: CODE_RUNNER_ENV.CODEGRAPH_TELEMETRY,
				forceWatch: "1",
			});
			expect(process.env.DO_NOT_TRACK).toBeUndefined();
			expect(process.env.CODEGRAPH_TELEMETRY).toBeUndefined();
			expect(process.env.CODEGRAPH_FORCE_WATCH).toBeUndefined();
		} finally {
			if (savedTrack === undefined) delete process.env.DO_NOT_TRACK;
			else process.env.DO_NOT_TRACK = savedTrack;
			if (savedTelemetry === undefined) delete process.env.CODEGRAPH_TELEMETRY;
			else process.env.CODEGRAPH_TELEMETRY = savedTelemetry;
			if (savedForceWatch === undefined) delete process.env.CODEGRAPH_FORCE_WATCH;
			else process.env.CODEGRAPH_FORCE_WATCH = savedForceWatch;
		}
	});

	test("finds an executable codegraph on PATH and ignores an empty one", () => {
		const bin = dir();
		const empty = join(bin, "empty");
		mkdirSync(empty);
		const binDir = join(bin, "bin");
		mkdirSync(binDir);
		const exe = join(binDir, process.platform === "win32" ? "codegraph.exe" : "codegraph");
		writeFileSync(exe, "#!/bin/sh\n");
		if (process.platform !== "win32") chmodSync(exe, 0o755);
		expect(codegraphOnPath({ PATH: binDir })).toBe(true);
		expect(codegraphOnPath({ PATH: empty })).toBe(false);
	});
});

test("the code tool is classified none so read-only modes admit it", () => {
	expect(effectOf(CODE_TOOL)).toBe("none");
	expect(effectOf(CODE_TOOL, { action: "status" })).toBe("none");
});

test("effective root follows the worktree environment", () => {
	const main = dir();
	const wt = join(main, ".pi", "worktrees", "wt");
	mkdirSync(join(main, ".git", "worktrees", "wt"), { recursive: true });
	mkdirSync(wt, { recursive: true });
	writeFileSync(join(wt, ".git"), `gitdir: ${join(main, ".git", "worktrees", "wt")}\n`);
	process.env[ENV_ROOT] = wt;
	expect(resolveEffectiveCwd(main)).toBe(wt);
});
