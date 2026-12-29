/**
 * One worktree extension registration's runtime state.
 *
 * The active binding, base cwd, cached config, diagnostics, status chip and environment export are
 * created per `registerWorktree` call and injected into the lifecycle, guard, tool and command
 * modules. Nothing here lives at module scope, so two registrations, reloads and tests never share
 * an active binding or a config cache.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { createExecRunner, type RunGit } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import { setChip, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import {
	bindWorktree,
	ENV_BRANCH,
	ENV_CHECKOUT,
	ENV_ROOT,
	worktreeRoot,
} from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { WORKTREE_CHANGED_CHANNEL, type WorktreeChangedEvent } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { loadConfig, type WorktreeConfig } from "./config.ts";
import { sessionLockReason, type LockSelf } from "./git.ts";
import type { WorktreeState } from "./state.ts";

const STATUS_KEY = STATUS_KEYS.worktree;

/** Environment variables a parent session passes to child processes (subagents). */
export { ENV_BRANCH, ENV_ROOT };
/** Main checkout a borrowed worktree forked from, so a child knows its `repoRoot`. */
export const ENV_MAIN = ENV_CHECKOUT;

/** The injected state and host seam of one worktree extension registration. */
export interface WorktreeRuntime {
	readonly pi: ExtensionAPI;
	/** The one git runner this registration uses for every worktree command. */
	readonly runGit: RunGit;

	getActive(): WorktreeState | null;
	setActive(state: WorktreeState | null): void;

	/** Root every path-taking tool resolves against, from the same published workspace as every extension. */
	getRoot(): string;
	setBaseCwd(cwd: string): void;

	/** The session this registration serves, so in-process worktree reads stay per-session. */
	setSession(sessionId: string | undefined): void;
	getSession(): string | undefined;

	/** Overridden tools whose effective implementation is not ours, because skipOverrides excluded them. */
	getInactiveOverrides(): string[];
	setInactiveOverrides(names: string[]): void;

	isGitignoreOffered(): boolean;
	markGitignoreOffered(): void;
	resetGitignoreOffer(): void;

	noteUnverifiableCommand(): void;
	getUnverifiableCommands(): number;
	resetDiagnostics(): void;

	/** Cached config for the hot tool_call path; cleared on enter and exit. */
	configFor(root: string): WorktreeConfig;
	clearConfigCache(): void;
	getSkipOverrides(): string[];

	setStatus(ctx: ExtensionContext, text: string | undefined): void;
	lockSelfFor(ctx: ExtensionContext): LockSelf;
	lockReasonFor(ctx: ExtensionContext): string;
	publishWorktree(state: WorktreeState | null): void;
	applyWorktreeEnv(state: WorktreeState | null, sessionId?: string): void;
}

/** Create the state and seams one registration owns. */
export function createWorktreeRuntime(pi: ExtensionAPI): WorktreeRuntime {
	let active: WorktreeState | null = null;
	let baseCwd: string | undefined;
	let sessionId: string | undefined;
	let inactiveOverrides: string[] = [];
	let gitignoreOffered = false;
	let unverifiableCommands = 0;
	const configCache = new Map<string, WorktreeConfig>();
	const runGit = createExecRunner(pi);

	const configFor = (root: string): WorktreeConfig => {
		let config = configCache.get(root);
		if (!config) {
			config = loadConfig(root);
			configCache.set(root, config);
		}
		return config;
	};

	const runtime: WorktreeRuntime = {
		pi,
		runGit,
		getActive: () => active,
		setActive: (state) => {
			active = state;
		},
		getRoot: () => worktreeRoot(sessionId) ?? baseCwd ?? process.cwd(),
		setBaseCwd: (cwd) => {
			baseCwd = cwd;
		},
		setSession: (next) => {
			sessionId = next;
		},
		getSession: () => sessionId,
		getInactiveOverrides: () => inactiveOverrides,
		setInactiveOverrides: (names) => {
			inactiveOverrides = names;
		},
		isGitignoreOffered: () => gitignoreOffered,
		markGitignoreOffered: () => {
			gitignoreOffered = true;
		},
		resetGitignoreOffer: () => {
			gitignoreOffered = false;
		},
		noteUnverifiableCommand: () => {
			unverifiableCommands += 1;
		},
		getUnverifiableCommands: () => unverifiableCommands,
		resetDiagnostics: () => {
			unverifiableCommands = 0;
		},
		configFor,
		clearConfigCache: () => configCache.clear(),
		getSkipOverrides: () => {
			try {
				return configFor(active?.repoRoot ?? baseCwd ?? process.cwd()).skipOverrides;
			} catch {
				return [];
			}
		},
		setStatus: (ctx, text) => {
			setChip(ctx.ui, STATUS_KEY, text);
		},
		lockSelfFor: (ctx) => ({ pid: process.pid, sessionId: ctx.sessionManager.getSessionId() }),
		lockReasonFor: (ctx) => sessionLockReason({ pid: process.pid, sessionId: ctx.sessionManager.getSessionId() }),
		publishWorktree: (state) => {
			try {
				const event: WorktreeChangedEvent = state
					? { active: true, path: state.path, branch: state.branch, borrowed: !!state.borrowed }
					: { active: false };
				pi.events.emit(WORKTREE_CHANGED_CHANNEL, event);
			} catch {
				// Event bus is optional.
			}
		},
		applyWorktreeEnv: (state, targetSession = sessionId) => {
			// Session-scoped path: in-process readers use this binding, and the env mirror is
			// republished for child processes. A test or caller with no session keeps the
			// original process-wide mirror rule.
			if (targetSession !== undefined) {
				bindWorktree(
					targetSession,
					state
						? { root: state.path, branch: state.branch, checkout: state.repoRoot }
						: null,
				);
				return;
			}
			if (state && !state.borrowed) {
				process.env[ENV_ROOT] = state.path;
				process.env[ENV_MAIN] = state.repoRoot;
				if (state.branch) process.env[ENV_BRANCH] = state.branch;
				else delete process.env[ENV_BRANCH];
				return;
			}
			if (!state) {
				delete process.env[ENV_ROOT];
				delete process.env[ENV_BRANCH];
				delete process.env[ENV_MAIN];
			}
		},
	};
	return runtime;
}
