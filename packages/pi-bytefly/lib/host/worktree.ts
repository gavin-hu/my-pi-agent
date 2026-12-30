/**
 * The worktree extension's effective root, published through the process environment so peer and
 * child code follows the isolated worktree. Pi loads each extension with an isolated module cache
 * and extensions cannot import one another, so the variable name and the "is it still on disk?"
 * check live here, along with the process-wide session binding map.
 */

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { processSlot } from "./process-state.ts";
import { sessionIdOf, type SessionContextLike } from "./session-context.ts";

/** Env var holding the active worktree path, set by the worktree extension. */
export const ENV_ROOT = "PI_WORKTREE_ROOT";

/** Env var holding the active worktree branch, set alongside {@link ENV_ROOT}. */
export const ENV_BRANCH = "PI_WORKTREE_BRANCH";

/**
 * Env var holding the main checkout a worktree session belongs to, set by the worktree extension.
 *
 * A child process (a subagent) inherits it, so a borrowed worktree reports the same checkout its
 * parent does.
 */
export const ENV_CHECKOUT = "PI_WORKTREE_MAIN";

/**
 * Env var marking a delegated child whose `git` tool may only read. The subagent sets it for a
 * read-only run, and the git tool refuses its writing verbs while it is `1`.
 */
export const ENV_GIT_READ_ONLY = "PI_GIT_READ_ONLY";

/** One session's worktree binding; absent fields mean the session is not bound. */
export interface WorktreeBinding {
	readonly root?: string;
	readonly branch?: string;
	readonly checkout?: string;
}

interface WorktreeBindings {
	readonly bySession: Map<string, WorktreeBinding | null>;
	mirrored: string | undefined;
}

/**
 * The process-wide map that keeps one session's worktree from leaking into another's reads.
 *
 * It uses `processSlot` because Pi loads every extension with its own module cache, so a value that
 * must agree across copies belongs in one typed slot on the process rather than a module variable.
 */
function worktreeBindings(): WorktreeBindings {
	return processSlot("@gavin-hu/my-pi-agent/worktree-bindings", () => ({
		bySession: new Map<string, WorktreeBinding | null>(),
		mirrored: undefined,
	}));
}

function envString(name: string): string | undefined {
	const value = process.env[name];
	return value && value !== "" ? value : undefined;
}

function writeWorktreeEnv(binding: WorktreeBinding | undefined): void {
	if (!binding?.root) {
		delete process.env[ENV_ROOT];
		delete process.env[ENV_BRANCH];
		delete process.env[ENV_CHECKOUT];
		return;
	}
	process.env[ENV_ROOT] = binding.root;
	if (binding.checkout) process.env[ENV_CHECKOUT] = binding.checkout;
	else delete process.env[ENV_CHECKOUT];
	if (binding.branch) process.env[ENV_BRANCH] = binding.branch;
	else delete process.env[ENV_BRANCH];
}

/**
 * Put one session's binding in the process env mirror, or republish another active session's
 * binding when this one clears. In-process readers keyed by session never consult the mirror;
 * it exists for child processes, which inherit the env at spawn and cannot see this registry.
 */
function mirrorAfterChange(sessionId: string): void {
	const record = worktreeBindings();
	const current = record.bySession.get(sessionId);
	if (current?.root) {
		writeWorktreeEnv(current);
		record.mirrored = sessionId;
		return;
	}
	record.mirrored = undefined;
	let fallbackId: string | undefined;
	let fallback: WorktreeBinding | undefined;
	for (const [id, binding] of record.bySession) {
		if (binding?.root) {
			fallbackId = id;
			fallback = binding;
		}
	}
	writeWorktreeEnv(fallback);
	record.mirrored = fallbackId;
}

/**
 * Bind one session's effective worktree and mirror it to the child-process env.
 *
 * `null` marks the session explicitly unbound: it will not inherit another session's mirror.
 */
export function bindWorktree(sessionId: string, binding: WorktreeBinding | null): void {
	worktreeBindings().bySession.set(sessionId, binding);
	mirrorAfterChange(sessionId);
}

/** Remove one session's binding; any other active session's binding becomes the env mirror. */
export function clearWorktreeBinding(sessionId: string): void {
	worktreeBindings().bySession.delete(sessionId);
	mirrorAfterChange(sessionId);
}

/** The session's binding, `null` when it is known unbound, `undefined` when the registry cannot answer. */
function bindingFor(sessionId: string | undefined): WorktreeBinding | null | undefined {
	if (sessionId === undefined) return undefined;
	const record = worktreeBindings();
	if (record.bySession.has(sessionId)) return record.bySession.get(sessionId) ?? null;
	// A process that has live session bindings must not let an unknown session borrow the
	// env mirror another session published. Empty registry keeps env as the fallback for
	// tests and for a child whose worktree extension is disabled.
	return record.bySession.size > 0 ? null : undefined;
}

/**
 * The active worktree root for a session (or the env mirror when no session is named), whether
 * or not it still exists.
 *
 * A missing directory stays the answer rather than falling back to the session's checkout: tools
 * fail on the missing path instead of silently operating on the tree isolation meant to protect.
 */
export function worktreeRoot(sessionId?: string): string | undefined {
	const binding = bindingFor(sessionId);
	if (binding === undefined) return envString(ENV_ROOT);
	return binding?.root && binding.root !== "" ? binding.root : undefined;
}

/** Whether this session (or the process env mirror) is bound to a worktree root. */
export function worktreeIsolated(sessionId?: string): boolean {
	return worktreeRoot(sessionId) !== undefined;
}

/** The branch published with the active worktree, absent on a detached or ordinary checkout. */
export function worktreeBranch(sessionId?: string): string | undefined {
	const binding = bindingFor(sessionId);
	if (binding === undefined) return worktreeIsolated() ? envString(ENV_BRANCH) : undefined;
	if (!binding?.root) return undefined;
	return binding.branch && binding.branch !== "" ? binding.branch : undefined;
}

/** `cwd`, or the active worktree root when this session is isolated. */
export function resolveEffectiveCwd(cwd: string, sessionId?: string): string {
	return worktreeRoot(sessionId) ?? cwd;
}

/** The session's effective working directory, resolved against its own worktree binding. */
export function effectiveCwdOf(ctx: { cwd: string } & SessionContextLike): string {
	return resolveEffectiveCwd(ctx.cwd, sessionIdOf(ctx));
}

/**
 * The checkout a worktree session belongs to: the tree this repository's settings live in.
 *
 * Two rungs, and neither starts a process — which is what lets a caller on a per-use path, such as
 * `configStamp` on every board read, ask it. A worktree the `worktree` tool entered publishes its
 * checkout through {@link ENV_CHECKOUT}, and a child process inherits it. A session *started* inside
 * a worktree directory has no such binding, so the second rung reads the worktree's own `.git` file,
 * where git writes `gitdir: <checkout>/.git/worktrees/<name>`.
 *
 * `undefined` is the ordinary answer everywhere else — an ordinary checkout (including its
 * subdirectories), a bare store, a submodule — and the caller then uses `cwd`, which is where that
 * tree's settings are.
 */
export function checkoutRoot(cwd: string, sessionId?: string): string | undefined {
	const binding = bindingFor(sessionId);
	const named = binding === undefined ? envString(ENV_CHECKOUT) : binding?.checkout ? binding.checkout : undefined;
	if (named && existsSync(named)) return named;
	return linkedWorktreeCheckout(cwd);
}

/**
 * The checkout a linked worktree at `cwd` belongs to, read from the nearest ancestor `.git` pointer.
 *
 * A linked worktree's `.git` is a file holding one `gitdir:` line, so this costs one small read. A
 * `.git` that is a directory is an ordinary checkout, and a `gitdir:` that does not sit under
 * `worktrees/` in a `.git` (a submodule's store, a separate git dir) is not a linked worktree: both
 * answer `undefined` rather than a guessed root, and a name whose checkout has gone is no answer.
 * The walk up ancestors is what lets a session whose cwd is a worktree subdirectory still resolve
 * the checkout root.
 */
export function linkedWorktreeCheckout(cwd: string): string | undefined {
	let dir = resolve(cwd);
	for (;;) {
		const pointer = join(dir, ".git");
		if (existsSync(pointer)) {
			let text: string;
			try {
				text = readFileSync(pointer, "utf8");
			} catch {
				// A `.git` directory is an ordinary checkout, not a linked worktree.
				return undefined;
			}
			const target = /^gitdir:[ \t]*(.+?)[ \t]*$/m.exec(text)?.[1];
			if (target === undefined || target === "") return undefined;
			const gitDir = resolve(dir, target);
			const store = dirname(gitDir);
			const dotGit = dirname(store);
			if (basename(store) !== "worktrees" || basename(dotGit) !== ".git") return undefined;
			const checkout = dirname(dotGit);
			return existsSync(checkout) ? checkout : undefined;
		}
		const parent = dirname(dir);
		if (parent === dir) return undefined;
		dir = parent;
	}
}

/**
 * The session's effective root as a page serves it: the worktree root when one is set,
 * else the working directory, with symlinks resolved.
 *
 * A checkout reached through a link — `/tmp` on macOS is `/private/tmp` — must be
 * canonicalized before a subpath is compared with it: the containment checks compare real
 * paths, so a raw root and a realpath'd candidate read as an escape. A path that does not
 * resolve is returned as given, which is the caller's own input rather than a guess.
 */
export function effectiveRealCwd(cwd: string, sessionId?: string): string {
	const root = resolveEffectiveCwd(cwd, sessionId);
	try {
		return realpathSync.native(root);
	} catch {
		return root;
	}
}
