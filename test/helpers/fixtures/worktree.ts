import { join } from "node:path";
import { utimesSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DEFAULT_CONFIG, type WorktreeConfig } from "@gavin-hu/pi-bytefly/extensions/git/worktree/config.ts";
import { realPathOfNearest } from "@gavin-hu/pi-bytefly/lib/host/real-path.ts";
import { ENV_BRANCH, ENV_MAIN, ENV_ROOT } from "@gavin-hu/pi-bytefly/extensions/git/worktree/runtime.ts";
import { touchRecord } from "@gavin-hu/pi-bytefly/extensions/git/worktree/registry.ts";
import {
	ROOT_TOOL_NAMES,
	type BuiltinFactory,
	type FactoryOptions,
	type RootToolName,
} from "@gavin-hu/pi-bytefly/extensions/git/worktree/root-tools.ts";
import { registerWorktree } from "@gavin-hu/pi-bytefly/extensions/git/worktree/index.ts";
import { WORKTREE_TOOL, type WorktreeAction } from "@gavin-hu/pi-bytefly/extensions/git/worktree/tools.ts";
import { createFakePi, emitFirst } from "../fakes.ts";
import { execP } from "../git.ts";
import { fakeCtx } from "../context.ts";
import { useAgentDir } from "../env.ts";

export {
	cleanup,
	execP,
	makeRepo,
	makeRepoWithRemote,
	makeTempTracker,
	type ExecResult,
	type TempTracker,
} from "../git.ts";

type TestConfigOverrides = Partial<Omit<WorktreeConfig, "guard">> & {
	guard?: Partial<WorktreeConfig["guard"]>;
};

/** Build a config from the production defaults, applying test overrides. */
export function testConfig(overrides: TestConfigOverrides = {}): WorktreeConfig {
	const { guard, ...rest } = overrides;
	return {
		...DEFAULT_CONFIG,
		...rest,
		guard: { ...DEFAULT_CONFIG.guard, ...(guard ?? {}) },
	};
}

/** The file Pi records as the extension entry, for inactive-override checks. */
const WORKTREE_ENTRY = realPathOfNearest(
	fileURLToPath(new URL("@gavin-hu/pi-bytefly/extensions/git/worktree/index.ts", import.meta.url)),
);

/** Test `createBuiltin` seam: a minimal host built-in definition. */
function makeBuiltinStub(): {
	createBuiltin: BuiltinFactory;
	calls: Array<{ name: RootToolName; cwd: string; options: FactoryOptions }>;
} {
	const calls: Array<{ name: RootToolName; cwd: string; options: FactoryOptions }> = [];
	const createBuiltin: BuiltinFactory = (name, cwd, options: FactoryOptions) => {
		calls.push({ name, cwd, options });
		return {
			name,
			label: name,
			description: `${name} tool`,
			parameters: {},
			promptSnippet: "",
			promptGuidelines: [],
			defaultActive: false,
			async execute() {
				return { content: [{ type: "text", text: `${name}:${cwd}` }], details: {} };
			},
		};
	};
	return { createBuiltin, calls };
}

// Set or clear the worktree env vars the extension reads on startup.
function setWorktreeEnv(env: { root?: string; branch?: string; main?: string } = {}): void {
	if (env.root) process.env[ENV_ROOT] = env.root;
	else delete process.env[ENV_ROOT];
	if (env.branch) process.env[ENV_BRANCH] = env.branch;
	else delete process.env[ENV_BRANCH];
	if (env.main) process.env[ENV_MAIN] = env.main;
	else delete process.env[ENV_MAIN];
}

/**
 * Point `PI_CODING_AGENT_DIR` at a fresh temp dir so `loadConfig` never reads
 * the developer's `~/.pi/agent/bytefly.json` (the reason the old suite used
 * `mock.module`). The preload restores the variable after every test.
 */
function isolateAgentDir(): void {
	// The preload restores the variable after every test, so the restore handle
	// is intentionally dropped here.
	useAgentDir("pi-wt-agent-");
}

/** A minimal `pi` API for driving the extension without the Pi runtime. */
export function makeBareWorktreePi() {
	isolateAgentDir();
	const fake = createFakePi({
		exec: (command, args, options) => execP(command, args, options),
	});
	return fake.pi;
}

interface WorktreePiOptions {
	/** Tools reported by `getAllTools`, for inactive-override checks. */
	allTools?: any[];
	/** Override the recorded entry path. */
	entryPath?: string;
	/** Defaults returned by `getFlag` for flags registered without one. */
	flagDefaults?: Record<string, unknown>;
	/** Settings returned by `getSettings`, for root-tool option forwarding. */
	settings?: unknown;
}

/** Built-in entries that a healthy session reports as our own overrides. */
function selfToolEntries(entryPath: string) {
	return ROOT_TOOL_NAMES.map((name) => ({
		name,
		description: "",
		parameters: {},
		promptGuidelines: [],
		exposure: "direct",
		sourceInfo: { path: entryPath, source: "extension", scope: "temporary", origin: "top-level" },
	}));
}

/** Build a `pi` with the worktree extension registered and a stubbed host. */
export function makeWorktreePi(options: WorktreePiOptions = {}) {
	isolateAgentDir();
	const fake = createFakePi({
		exec: (command, args, options) => execP(command, args, options),
		flagDefaults: options.flagDefaults,
		settings: options.settings,
	});
	const pi = fake.pi;
	pi.allTools = options.allTools ?? selfToolEntries(options.entryPath ?? WORKTREE_ENTRY);
	const builtins = makeBuiltinStub();
	registerWorktree(pi, { entryPath: options.entryPath ?? WORKTREE_ENTRY, createBuiltin: builtins.createBuiltin });
	return { pi, builtins };
}

interface WorktreeCtxOptions {
	cwd: string;
	hasUI?: boolean;
	confirm?: boolean;
	select?: string;
}

/** A minimal `ExtensionContext` for tool and event handlers. */
export function makeFakeCtx(pi: any, options: WorktreeCtxOptions) {
	const hasUI = options.hasUI ?? false;
	const result = fakeCtx({
		cwd: options.cwd,
		hasUI,
		mode: hasUI ? "tui" : "print",
		confirm: options.confirm ?? true,
		select: options.select ?? "Keep it for later",
		branch: pi.entries,
		sessionId: "test-session",
	});
	// The worktree suite reads notification messages as plain strings.
	result.ctx.notices = result.notifications;
	// Kinded notices (message + level) for tests that assert `info` vs `error`.
	result.ctx.noticeEntries = result.notices;
	return result.ctx;
}

/** Invoke every registered handler for an event, returning the first defined result. */
export async function emitEvent(pi: any, event: string, payload: unknown, ctx: any): Promise<any> {
	return emitFirst(pi, event, payload, ctx);
}

interface WorktreeBootOptions extends WorktreePiOptions {
	hasUI?: boolean;
	confirm?: boolean;
	select?: string;
	env?: { root?: string; branch?: string; main?: string };
}

export interface WorktreeHarness {
	pi: any;
	ctx: any;
	builtins: ReturnType<typeof makeBuiltinStub>;
	/** Run a registered tool by name, for the root overrides this extension rebinds. */
	run(name: string, params?: unknown): Promise<any>;
	/** Run one action of the folded `worktree` tool. */
	action(action: WorktreeAction, params?: Record<string, unknown>): Promise<any>;
	/** Run the `/worktree` command with a raw argument string. */
	command(args: string): Promise<unknown>;
}

/**
 * Register the extension, build a context, and start the session. The caller
 * owns the repo and its teardown via `makeTempTracker`.
 */
export async function bootWorktree(repo: string, options: WorktreeBootOptions = {}): Promise<WorktreeHarness> {
	setWorktreeEnv(options.env);
	const { pi, builtins } = makeWorktreePi(options);
	const ctx = makeFakeCtx(pi, {
		cwd: repo,
		hasUI: options.hasUI,
		confirm: options.confirm,
		select: options.select,
	});
	await emitEvent(pi, "session_start", { reason: "startup" }, ctx);
	return {
		pi,
		ctx,
		builtins,
		run: (name, params = {}) => pi.tools.get(name).execute("call-1", params, undefined, undefined, ctx),
		action: (action, params = {}) =>
			pi.tools.get(WORKTREE_TOOL).execute("call-1", { ...params, action }, undefined, undefined, ctx),
		command: (args) => pi.commands.get("worktree").handler(args, ctx),
	};
}

/**
 * Where a managed worktree for `repo` lives once git canonicalizes it: the path a
 * suite compares against, never the one it typed.
 */
export function managedPath(repo: string, name: string): string {
	return realPathOfNearest(join(repo, ".pi", "worktrees", name));
}

/** Well past the default 7-day prune age, with no wall clock involved. */
const AGED_MS = 30 * 86_400_000;

/** Create a clean worktree and leave it behind, as a previous session would. */
export async function keptWorktree(repo: string, name: string): Promise<string> {
	const harness = await bootWorktree(repo);
	await harness.action("enter", { name });
	await harness.action("exit", { remove: false });
	return managedPath(repo, name);
}

/** Backdate a worktree on disk and in the registry, so a sweep sees it as old. */
export function age(repo: string, dir: string): void {
	const seconds = AGED_MS / 1000;
	utimesSync(dir, seconds, seconds);
	touchRecord(join(repo, "worktrees.json"), dir, AGED_MS);
}

/** Drive one prune, as the command does, and hand back the sentence it printed. */
export async function prune(repo: string): Promise<string> {
	const harness = await bootWorktree(repo);
	return (await harness.action("prune", {})).content[0].text;
}
