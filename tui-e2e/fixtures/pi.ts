/**
 * One real Pi terminal session on `@microsoft/tui-test`, opened per case.
 *
 * Every session gets its own isolated agent directory, explicit cwd/env/size, a unique session id,
 * failure artifacts and a trace under a per-case directory, and is closed in `finally`.
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { TuiTest, uniqueSession } from "@microsoft/tui-test";
import type { Locator, LocatorWaitOptions, TextSelectorOptions } from "@microsoft/tui-test";
import { COLUMNS, ROWS, TEXT_TIMEOUT_MS } from "../config.ts";
import { REPO_ROOT } from "./workspace.ts";

export { CASE_TIMEOUT_MS, COLUMNS, ROWS, TEXT_TIMEOUT_MS } from "../config.ts";

export const EXTENSIONS = {
	driver: join(REPO_ROOT, "tui-e2e", "driver", "index.ts"),
	serve: join(REPO_ROOT, "packages", "pi-bytefly", "extensions", "serve", "index.ts"),
	pending: join(REPO_ROOT, "packages", "pi-bytefly", "extensions", "pending", "index.ts"),
	goal: join(REPO_ROOT, "packages", "pi-bytefly", "extensions", "goal", "index.ts"),
	todo: join(REPO_ROOT, "packages", "pi-bytefly", "extensions", "todo", "index.ts"),
	plan: join(REPO_ROOT, "packages", "pi-bytefly", "extensions", "plan", "index.ts"),
	codebase: join(REPO_ROOT, "packages", "pi-bytefly-code", "extensions", "codebase", "index.ts"),
	team: join(REPO_ROOT, "packages", "pi-bytefly-team", "extensions", "team", "index.ts"),
} as const;

export type ExtensionName = keyof typeof EXTENSIONS;

export interface DriverStep {
	text?: string;
	toolCall?: { name: string; args: Record<string, unknown> };
}

export interface DriverTurn {
	prompt?: string;
	steps?: DriverStep[];
}

export interface PiSpec {
	fixture?: Record<string, unknown>;
	turns?: DriverTurn[];
}

export interface StateHandle {
	readonly path: string;
	read(): Record<string, unknown>;
	/** The variables the driver resolved, including the latest plan path and card ids. */
	vars(): Record<string, unknown>;
}

export interface PiOptions {
	readonly cwd: string;
	readonly agentDir: string;
	readonly statePath: string;
	readonly specPath: string;
	readonly caseName: string;
	readonly sessionId?: string;
	readonly extensions: readonly ExtensionName[];
	readonly spec?: PiSpec;
	readonly settings?: Record<string, unknown>;
	readonly env?: Record<string, string>;
}

export interface PiSession {
	readonly terminal: TuiTest;
	readonly state: StateHandle;
	readonly sessionId: string;
	readonly artifactDir: string;
	/** Type one prompt and wait for the driver's ack of its turn. */
	prompt(prompt: string): Promise<void>;
	/** Start one prompt without waiting for its ack (a blocking review screen needs keys). */
	startPrompt(prompt: string): Promise<number>;
	/** Wait for the ack of the turn numbered from zero. */
	ack(turn: number, options?: LocatorWaitOptions): Promise<Locator>;
	/** Submit one slash command. */
	command(command: string): Promise<void>;
	/** Type one character or sequence into the current editor. */
	type(text: string): Promise<void>;
	/** Press named keys. */
	press(...keys: string[]): Promise<void>;
	/** A locator over the live screen and retained scrollback. */
	text(text: string, options?: TextSelectorOptions): Locator;
	/** Assert a text is visible, waiting up to the text timeout. */
	expectText(text: string, options?: { regex?: boolean; timeout?: number; not?: boolean }): Promise<void>;
	/** Wait for a text to become visible. */
	waitText(text: string, options?: { regex?: boolean; timeout?: number }): Promise<Locator>;
}

function writeJson(path: string, value: unknown): void {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, JSON.stringify(value, null, 2));
}

function writeSettings(agentDir: string, extra: Record<string, unknown> | undefined): void {
	const settings = {
		defaultProvider: "e2e",
		defaultModel: "driver",
		defaultThinkingLevel: "off",
		theme: "dark",
		quietStartup: true,
		defaultProjectTrust: "never",
		hideThinkingBlock: true,
		compaction: { enabled: false },
		retry: { enabled: false },
		warnings: { anthropicExtraUsage: false },
		...(extra ?? {}),
	};
	writeJson(join(agentDir, "settings.json"), settings);
}

function sanitizeCase(name: string): string {
	return name.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "case";
}

function cleanedEnv(overrides: Record<string, string>): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [key, value] of Object.entries(process.env)) {
		if (value === undefined) continue;
		if (
			key === "PI_CODING_AGENT_DIR" ||
			key === "PI_WORKTREE_ROOT" ||
			key === "PI_WORKTREE_MAIN" ||
			key === "PI_DISABLED_EXTENSIONS" ||
			key === "PI_CHROME" ||
			key === "TUI_E2E_SPEC" ||
			key === "TUI_E2E_STATE"
		) {
			continue;
		}
		env[key] = value;
	}
	return { ...env, ...overrides };
}

function piBinary(): string {
	return resolve(REPO_ROOT, "node_modules", ".bin", "pi");
}

async function waitForState(statePath: string): Promise<void> {
	const deadline = Date.now() + TEXT_TIMEOUT_MS;
	for (;;) {
		try {
			JSON.parse(readFileSync(statePath, "utf8"));
			return;
		} catch {
			if (Date.now() > deadline) throw new Error(`the driver wrote no state at ${statePath}`);
			await new Promise((resolveWait) => setTimeout(resolveWait, 25));
		}
	}
}

function makeState(statePath: string): StateHandle {
	return {
		path: statePath,
		read() {
			const value = JSON.parse(readFileSync(statePath, "utf8")) as Record<string, unknown>;
			return value;
		},
		vars() {
			const value = JSON.parse(readFileSync(statePath, "utf8")) as { vars?: Record<string, unknown> };
			return value.vars ?? {};
		},
	};
}

export async function withPi<T>(options: PiOptions, fn: (session: PiSession) => Promise<T>): Promise<T> {
	const sessionId =
		options.sessionId ?? `e2e-${sanitizeCase(options.caseName)}-${Math.random().toString(36).slice(2, 8)}`;
	const artifactDir = join(REPO_ROOT, "tui-e2e", "artifacts", `${sanitizeCase(options.caseName)}-${sessionId}`);
	writeSettings(options.agentDir, options.settings);
	writeJson(options.specPath, options.spec ?? {});

	const terminal = new TuiTest(uniqueSession(`pi-${sanitizeCase(options.caseName)}`), {
		timeouts: { text: TEXT_TIMEOUT_MS, idle: 10_000, command: 30_000, exit: 30_000, ready: 30_000 },
		screenHistoryLimit: 50,
		artifacts: { dir: artifactDir, onFailure: "all", includeRecording: true },
		trace: { mode: "on-failure", directory: artifactDir },
	});
	const args = [
		"-ne",
		"-ns",
		"-np",
		"-nc",
		"-nbt",
		"--no-mcp",
		"--offline",
		"--approve",
		"--session-id",
		sessionId,
		"--thinking",
		"off",
		"--provider",
		"e2e",
		"--model",
		"driver",
	];
	for (const name of ["driver", ...options.extensions] as ExtensionName[]) {
		args.push("-e", EXTENSIONS[name]);
	}
	const env = cleanedEnv({
		// tui-test layers env over the parent environment, so an inherited variable is cleared by
		// setting it empty rather than by leaving the key out.
		PI_WORKTREE_ROOT: "",
		PI_WORKTREE_MAIN: "",
		PI_DISABLED_EXTENSIONS: "",
		PI_CHROME: "",
		PI_CODING_AGENT_DIR: options.agentDir,
		PI_OFFLINE: "1",
		PI_SKIP_VERSION_CHECK: "1",
		TERM: "xterm-256color",
		COLORTERM: "truecolor",
		TUI_E2E_SPEC: options.specPath,
		TUI_E2E_STATE: options.statePath,
		TUI_E2E_SESSION_ID: sessionId,
		...(options.env ?? {}),
	});
	let failed = false;
	let turnCount = 0;
	try {
		await terminal.run(piBinary(), args, {
			cols: COLUMNS,
			rows: ROWS,
			cwd: options.cwd,
			env,
			waitReady: false,
		});
		await terminal.getByText("driver").wait({ state: "visible", timeout: TEXT_TIMEOUT_MS });
		await waitForState(options.statePath);
		const session: PiSession = {
			terminal,
			state: makeState(options.statePath),
			sessionId,
			artifactDir,
			async prompt(prompt) {
				const turn = turnCount;
				turnCount += 1;
				await terminal.submit(prompt);
				await session.ack(turn);
			},
			async startPrompt(prompt) {
				const turn = turnCount;
				turnCount += 1;
				await terminal.submit(prompt);
				return turn;
			},
			ack(turn, waitOptions = {}) {
				const locator = terminal.getByText(`e2e-ack-${turn}`, { full: true, whitespace: "normalize" });
				return locator.wait({ state: "visible", timeout: TEXT_TIMEOUT_MS, ...waitOptions });
			},
			async command(command) {
				await terminal.submit(command);
			},
			async type(text) {
				await terminal.type(text);
			},
			async press(...keys) {
				await terminal.press(...keys);
			},
			text(text, selectorOptions = {}) {
				return terminal.getByText(text, { full: true, whitespace: "normalize", ...selectorOptions });
			},
			async expectText(text, expectOptions = {}) {
				await terminal
					.getByText(text, {
						full: true,
						whitespace: "normalize",
						regex: expectOptions.regex === true,
					})
					.expect({ not: expectOptions.not === true, timeout: expectOptions.timeout ?? TEXT_TIMEOUT_MS });
			},
			async waitText(text, waitOptions = {}) {
				return terminal
					.getByText(text, {
						full: true,
						whitespace: "normalize",
						regex: waitOptions.regex === true,
					})
					.wait({ state: "visible", timeout: waitOptions.timeout ?? TEXT_TIMEOUT_MS });
			},
		};
		return await fn(session);
	} catch (error) {
		failed = true;
		throw error;
	} finally {
		await terminal.close({ failed }).catch(() => terminal.closeQuiet());
		if (!failed) rmSync(artifactDir, { recursive: true, force: true });
	}
}
