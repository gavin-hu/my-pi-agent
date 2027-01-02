/**
 * Adopting a linked worktree the session was started in.
 *
 * The detection reads the `.git` pointer before asking git, so an ordinary checkout pays no
 * process spawn. The session-start cases pin the wiring the footer chip depends on: status,
 * persisted state and published event on adoption, and no adoption when the branch already
 * recorded a binding or an explicit exit.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { ENV_BRANCH, ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { WORKTREE_CHANGED_CHANNEL } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { linkedWorktreeAt } from "./adopt.ts";
import { registerWorktree } from "./index.ts";
import type { BuiltinFactory } from "./root-tools.ts";
import { createWorktreeRuntime, type WorktreeRuntime } from "./runtime.ts";
import type { WorktreeState } from "./state.ts";

type ExecResult = { stdout: string; stderr: string; code: number };
type ExecHandler = (command: string, args: string[], cwd: string) => Promise<ExecResult> | ExecResult;

interface RecordedEntry {
	type: string;
	customType?: string;
	data?: unknown;
}

const ENV_KEYS = [
	"PI_WORKTREE_ROOT",
	"PI_WORKTREE_MAIN",
	"PI_WORKTREE_BRANCH",
	"PI_CODING_AGENT_DIR",
	"GIT_DIR",
	"GIT_WORK_TREE",
] as const;

let root = "";
let main = "";
let worktree = "";
let previousEnv: Record<string, string | undefined> = {};
let currentRuntime: WorktreeRuntime | undefined;

const getActive = (): WorktreeState | null => currentRuntime?.getActive() ?? null;
const setActive = (state: WorktreeState | null): void => currentRuntime?.setActive(state);

function ok(stdout: string): ExecResult {
	return { stdout, stderr: "", code: 0 };
}

function failed(): ExecResult {
	return { stdout: "", stderr: "", code: 1 };
}

function linkedPaths(): { main: string; worktree: string } {
	mkdirSync(worktree, { recursive: true });
	const canonicalMain = realpathSync.native(main);
	const canonicalWorktree = realpathSync.native(worktree);
	mkdirSync(join(canonicalMain, ".git", "worktrees", "feature"), { recursive: true });
	writeFileSync(join(canonicalWorktree, ".git"), `gitdir: ${join(canonicalMain, ".git", "worktrees", "feature")}\n`);
	return { main: canonicalMain, worktree: canonicalWorktree };
}

function gitAnswers(paths: { main: string; worktree: string }): ExecHandler {
	const porcelain = [
		`worktree ${paths.main}`,
		"HEAD mainhead",
		"branch refs/heads/main",
		"",
		`worktree ${paths.worktree}`,
		"HEAD worktreehead",
		"branch refs/heads/worktree-feature",
		"",
	].join("\n");
	return (command, args) => {
		if (command !== "git") return failed();
		const joined = args.join(" ");
		if (joined === "rev-parse --show-toplevel") return ok(`${paths.worktree}\n`);
		if (joined === "rev-parse --verify --quiet HEAD") return ok("worktreehead\n");
		if (joined === "rev-parse --abbrev-ref HEAD") return ok("worktree-feature\n");
		if (joined === "rev-parse --absolute-git-dir") return ok(`${join(paths.main, ".git", "worktrees", "feature")}\n`);
		if (joined === "rev-parse --path-format=absolute --git-common-dir") return ok(`${join(paths.main, ".git")}\n`);
		if (joined === "rev-parse HEAD") return ok("mainhead\n");
		if (joined.startsWith("merge-base ")) return ok("basecommit\n");
		if (joined === "worktree list --porcelain") return ok(porcelain);
		if (joined.startsWith("worktree lock ")) return ok("");
		if (joined.startsWith("worktree unlock ")) return ok("");
		return failed();
	};
}

function fakePi(
	exec: ExecHandler,
	cwd: string,
	branch: RecordedEntry[] = [],
): {
	ctx: ExtensionContext;
	branch: RecordedEntry[];
	statuses: Map<string, string | undefined>;
	events: Array<{ channel: string; event: unknown }>;
	notices: string[];
	emit(event: string, payload: unknown): Promise<void>;
} {
	const handlers = new Map<string, Array<(event: unknown, ctx: ExtensionContext) => unknown>>();
	const statuses = new Map<string, string | undefined>();
	const events: Array<{ channel: string; event: unknown }> = [];
	const notices: string[] = [];
	const createBuiltin: BuiltinFactory = (name) =>
		({
			name,
			description: "",
			parameters: {},
			execute: async () => ({ content: [] }),
		}) as unknown as ReturnType<BuiltinFactory>;
	const pi = {
		on: (event: string, handler: (payload: unknown, ctx: ExtensionContext) => unknown) => {
			const list = handlers.get(event) ?? [];
			list.push(handler);
			handlers.set(event, list);
			return () => {};
		},
		registerTool: () => {},
		registerCommand: () => {},
		registerFlag: () => {},
		getFlag: () => undefined,
		getActiveTools: () => [],
		getAllTools: () => [],
		getSettings: () => ({}),
		appendEntry: (customType: string, data?: unknown) => {
			branch.push({ type: "custom", customType, data });
		},
		exec: async (command: string, args: string[], options: { cwd: string }) => exec(command, args, options.cwd),
		events: {
			emit: (channel: string, event: unknown) => {
				events.push({ channel, event });
			},
		},
	} as unknown as ExtensionAPI;
	const runtime = createWorktreeRuntime(pi);
	currentRuntime = runtime;
	registerWorktree(pi, { entryPath: "/entry.ts", createBuiltin, runtime });
	const ctx = {
		mode: "tui",
		hasUI: true,
		cwd,
		ui: {
			theme: { fg: (_role: string, text: string) => text },
			setStatus: (key: string, text: string | undefined) => {
				if (text === undefined) statuses.delete(key);
				else statuses.set(key, text);
			},
			notify: (message: string) => {
				notices.push(message);
			},
		},
		sessionManager: {
			getSessionId: () => "s-adopt",
			getBranch: () => [...branch],
		},
	} as unknown as ExtensionContext;
	return {
		ctx,
		branch,
		statuses,
		events,
		notices,
		emit: async (event, payload) => {
			for (const handler of handlers.get(event) ?? []) await handler(payload, ctx);
		},
	};
}

beforeEach(() => {
	previousEnv = {};
	for (const key of ENV_KEYS) {
		previousEnv[key] = process.env[key];
		delete process.env[key];
	}
	root = realpathSync.native(mkdtempSync(join(tmpdir(), "pi-worktree-adopt-")));
	main = join(root, "main");
	worktree = join(root, "feature");
	mkdirSync(main, { recursive: true });
	const agentDir = join(root, "agent");
	mkdirSync(agentDir, { recursive: true });
	process.env.PI_CODING_AGENT_DIR = agentDir;
});

afterEach(() => {
	setActive(null);
	for (const key of ENV_KEYS) {
		const value = previousEnv[key];
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
	rmSync(root, { recursive: true, force: true });
});

describe("linkedWorktreeAt", () => {
	test("reads the linked worktree and main checkout without spawning on an ordinary checkout", async () => {
		mkdirSync(join(main, ".git"), { recursive: true });
		const calls: string[][] = [];
		const pi = {
			exec: async (_command: string, args: string[]) => {
				calls.push(args);
				return failed();
			},
		} as unknown as ExtensionAPI;
		expect(await linkedWorktreeAt(pi, main)).toBeUndefined();
		expect(calls).toEqual([]);
	});

	test("reads a real worktree layout from its files, spawning git only for the fork point", async () => {
		mkdirSync(worktree, { recursive: true });
		const canonicalMain = realpathSync.native(main);
		const canonicalWorktree = realpathSync.native(worktree);
		mkdirSync(join(canonicalWorktree, "a", "b"), { recursive: true });
		mkdirSync(join(canonicalMain, ".git", "worktrees", "feature"), { recursive: true });
		mkdirSync(join(canonicalMain, ".git", "refs", "heads"), { recursive: true });
		writeFileSync(join(canonicalMain, ".git", "HEAD"), "ref: refs/heads/main\n");
		writeFileSync(join(canonicalMain, ".git", "refs", "heads", "main"), "0123456789abcdef0123456789abcdef01234567\n");
		writeFileSync(join(canonicalMain, ".git", "worktrees", "feature", "HEAD"), "ref: refs/heads/worktree-feature\n");
		writeFileSync(join(canonicalMain, ".git", "worktrees", "feature", "commondir"), "../..\n");
		writeFileSync(
			join(canonicalMain, ".git", "refs", "heads", "worktree-feature"),
			"abcdef0123456789abcdef0123456789abcdef01\n",
		);
		writeFileSync(join(canonicalWorktree, ".git"), `gitdir: ${join(canonicalMain, ".git", "worktrees", "feature")}\n`);
		const calls: string[][] = [];
		const pi = {
			exec: async (_command: string, args: string[]) => {
				calls.push(args);
				return args[0] === "merge-base" ? ok("basecommit\n") : failed();
			},
		} as unknown as ExtensionAPI;
		expect(await linkedWorktreeAt(pi, join(canonicalWorktree, "a", "b"))).toEqual({
			path: canonicalWorktree,
			repoRoot: canonicalMain,
			branch: "worktree-feature",
			baseCommit: "basecommit",
		});
		expect(calls).toEqual([["merge-base", "0123456789abcdef0123456789abcdef01234567", "HEAD"]]);
	});

	test("returns the canonical worktree, main checkout, branch and fork point", async () => {
		const paths = linkedPaths();
		const calls: string[][] = [];
		const exec = gitAnswers(paths);
		const pi = {
			exec: async (command: string, args: string[], options: { cwd: string }) => {
				calls.push(args);
				return exec(command, args, options.cwd);
			},
		} as unknown as ExtensionAPI;
		const nested = join(paths.worktree, "a", "b");
		mkdirSync(nested, { recursive: true });
		expect(await linkedWorktreeAt(pi, nested)).toEqual({
			path: paths.worktree,
			repoRoot: paths.main,
			branch: "worktree-feature",
			baseCommit: "basecommit",
		});
		expect(calls.some((args) => args.join(" ") === "rev-parse --show-toplevel")).toBe(true);
	});

	test("ignores a submodule-style pointer that names no linked worktree store", async () => {
		mkdirSync(join(main, ".git"), { recursive: true });
		const submodule = join(root, "sub");
		mkdirSync(submodule, { recursive: true });
		writeFileSync(join(submodule, ".git"), `gitdir: ${join(main, ".git", "modules", "sub")}\n`);
		const exec = gitAnswers({ main, worktree: submodule });
		const pi = {
			exec: async (command: string, args: string[], options: { cwd: string }) => exec(command, args, options.cwd),
		} as unknown as ExtensionAPI;
		expect(await linkedWorktreeAt(pi, submodule)).toBeUndefined();
	});
});

describe("session_start adoption", () => {
	test("binds, persists, publishes and shows the worktree chip for a linked worktree", async () => {
		const paths = linkedPaths();
		const host = fakePi(gitAnswers(paths), paths.worktree);
		await host.emit("session_start", { reason: "startup" });
		expect(host.statuses.get("worktree")).toBe(`⑂ ${basename(paths.worktree)}`);
		const persisted = host.branch.filter((entry) => entry.customType === "worktree");
		expect(persisted).toHaveLength(1);
		const active = getActive() as WorktreeState | null;
		expect(active?.path).toBe(paths.worktree);
		expect(active?.repoRoot).toBe(paths.main);
		expect(active?.createdByUs).toBe(false);
		expect(active?.baseCommit).toBe("basecommit");
		expect(active?.lockReason).toBe(`pi:${process.pid}:s-adopt`);
		expect(host.events).toContainEqual({
			channel: WORKTREE_CHANGED_CHANNEL,
			event: {
				active: true,
				path: paths.worktree,
				branch: "worktree-feature",
				borrowed: false,
			},
		});
		expect(process.env[ENV_ROOT]).toBe(paths.worktree);
	});

	test("does not spawn git or adopt from the main checkout", async () => {
		mkdirSync(join(main, ".git"), { recursive: true });
		const calls: string[][] = [];
		const host = fakePi((command, args) => {
			calls.push([command, ...args]);
			return failed();
		}, main);
		await host.emit("session_start", { reason: "startup" });
		expect(getActive()).toBeNull();
		expect(host.statuses.has("worktree")).toBe(false);
		expect(host.branch).toEqual([]);
		expect(calls).toEqual([]);
	});

	test("keeps an explicit inactive exit unbound on reload", async () => {
		const paths = linkedPaths();
		const recorded: WorktreeState = {
			active: false,
			name: basename(paths.worktree),
			path: paths.worktree,
			branch: "worktree-feature",
			repoRoot: paths.main,
			baseRef: "HEAD",
			baseRefMode: "head",
			createdByUs: false,
		};
		const branch: RecordedEntry[] = [{ type: "custom", customType: "worktree", data: recorded }];
		const calls: string[][] = [];
		const host = fakePi(
			(command, args) => {
				calls.push([command, ...args]);
				return failed();
			},
			paths.worktree,
			branch,
		);
		await host.emit("session_start", { reason: "reload" });
		expect(getActive()).toBeNull();
		expect(host.statuses.has("worktree")).toBe(false);
		expect(branch).toHaveLength(1);
		const adoptionCalls = calls.filter((args) => {
			const joined = args.join(" ");
			return (
				joined === "git rev-parse --abbrev-ref HEAD" ||
				joined.includes("merge-base") ||
				joined.startsWith("git worktree lock")
			);
		});
		expect(adoptionCalls).toEqual([]);
	});
});

describe("session_tree reconciliation", () => {
	function recorded(paths: { main: string; worktree: string }, active = true): WorktreeState {
		return {
			active,
			name: basename(paths.worktree),
			path: paths.worktree,
			branch: "worktree-feature",
			repoRoot: paths.main,
			baseRef: "HEAD",
			baseRefMode: "head",
			createdByUs: true,
		};
	}

	function setBranch(branch: RecordedEntry[], entries: RecordedEntry[]): void {
		branch.splice(0, branch.length, ...entries);
	}

	test("restores an active binding after a tree hop and clears it on an inactive branch", async () => {
		const paths = linkedPaths();
		const host = fakePi(gitAnswers(paths), paths.main);
		await host.emit("session_start", { reason: "startup" });
		expect(getActive()).toBeNull();

		setBranch(host.branch, [{ type: "custom", customType: "worktree", data: recorded(paths) }]);
		await host.emit("session_tree", {});
		expect(getActive()?.path).toBe(paths.worktree);
		expect(getActive()?.lockReason).toBe(`pi:${process.pid}:s-adopt`);
		expect(process.env[ENV_ROOT]).toBe(paths.worktree);
		expect(process.env[ENV_BRANCH]).toBe("worktree-feature");
		expect(host.statuses.get("worktree")).toBe(`⑂ ${basename(paths.worktree)}`);
		expect(host.events).toContainEqual({
			channel: WORKTREE_CHANGED_CHANNEL,
			event: {
				active: true,
				path: paths.worktree,
				branch: "worktree-feature",
				borrowed: false,
			},
		});

		setBranch(host.branch, [{ type: "custom", customType: "worktree", data: recorded(paths, false) }]);
		await host.emit("session_tree", {});
		expect(getActive()).toBeNull();
		expect(process.env[ENV_ROOT]).toBeUndefined();
		expect(process.env[ENV_BRANCH]).toBeUndefined();
		expect(host.statuses.has("worktree")).toBe(false);
		expect(host.events).toContainEqual({ channel: WORKTREE_CHANGED_CHANNEL, event: { active: false } });
	});

	test("leaves a borrowed worktree untouched across a tree hop", async () => {
		const paths = linkedPaths();
		process.env[ENV_ROOT] = paths.worktree;
		process.env[ENV_BRANCH] = "worktree-feature";
		process.env.PI_WORKTREE_MAIN = paths.main;
		const host = fakePi(gitAnswers(paths), paths.worktree);
		await host.emit("session_start", { reason: "startup" });
		expect(getActive()?.borrowed).toBe(true);
		const events = host.events.length;

		setBranch(host.branch, [{ type: "custom", customType: "worktree", data: recorded(paths, false) }]);
		await host.emit("session_tree", {});
		expect(getActive()?.path).toBe(paths.worktree);
		expect(getActive()?.borrowed).toBe(true);
		expect(process.env[ENV_ROOT]).toBe(paths.worktree);
		expect(host.events).toHaveLength(events);
		await host.emit("session_shutdown", {});
	});
});
