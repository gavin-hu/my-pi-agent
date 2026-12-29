/**
 * The worktree extension publishes its effective root through the process
 * environment so peer and child code follows the isolated worktree. Pi loads
 * each extension with an isolated module cache and extensions cannot import one
 * another, so the variable name and the "is it still on disk?" check live here.
 */

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

/**
 * Overlay environment variables for one synchronous call and restore them before returning.
 *
 * Host exec seams without an env option use this around the call that starts the child: the child
 * copies the environment at spawn, so the overlay must not span an await. A callback that awaits
 * would leave the overlay visible to sibling work; keep the wrapper around the synchronous start.
 */
export function withProcessEnv<T>(overlay: Readonly<Record<string, string>>, run: () => T): T {
	const saved: Array<[string, string | undefined]> = [];
	try {
		for (const [key, value] of Object.entries(overlay)) {
			saved.push([key, process.env[key]]);
			process.env[key] = value;
		}
		return run();
	} finally {
		for (const [key, value] of saved) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
	}
}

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

/**
 * Env var listing extension names to skip. Entries are separated by commas
 * and/or whitespace. Unset or empty means every extension loads.
 */
export const ENV_DISABLED_EXTENSIONS = "PI_DISABLED_EXTENSIONS";

/** Env var that turns off Pi's automatic network activity, including our own. */
export const ENV_OFFLINE = "PI_OFFLINE";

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

const WORKTREE_BINDINGS_KEY = "@gavin-hu/my-pi-agent/worktree-bindings";

/**
 * The process-wide map that keeps one session's worktree from leaking into another's reads.
 *
 * Read through the global symbol registry directly rather than importing `process-state.ts`:
 * every extension entry already statically reaches this module for its enablement check, and
 * the entry-graph ratchet counts a new static dependency on every one of them.
 */
function worktreeBindings(): WorktreeBindings {
	const symbol = Symbol.for(WORKTREE_BINDINGS_KEY);
	const host = globalThis as unknown as Record<symbol, WorktreeBindings | undefined>;
	const existing = host[symbol];
	if (existing !== undefined) return existing;
	const created: WorktreeBindings = { bySession: new Map(), mirrored: undefined };
	host[symbol] = created;
	return created;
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

/** What the environment says about one extension this session. */
export type ExtensionEnablement = "on" | "disabled";

/** The names in an extension-list variable, lowercased; empty when it is unset. */
function listedExtensions(variable: string): Set<string> {
	const raw = process.env[variable];
	if (!raw) return new Set();
	return new Set(
		raw
			.split(/[\s,]+/)
			.map((entry) => entry.trim().toLowerCase())
			.filter(Boolean),
	);
}

/**
 * How this session treats `name`: `disabled` when `PI_DISABLED_EXTENSIONS`
 * names it, and `on` otherwise.
 */
export function extensionEnablement(name: string): ExtensionEnablement {
	return listedExtensions(ENV_DISABLED_EXTENSIONS).has(name.toLowerCase()) ? "disabled" : "on";
}

/** Whether `name` loads this session, i.e. {@link extensionEnablement} says `on`. */
export function isExtensionEnabled(name: string): boolean {
	return extensionEnablement(name) === "on";
}

/**
 * Whether one area of a merged entry may run.
 *
 * `git` holds three surfaces a person used to switch separately — the tool, the checkout and the undo —
 * so the switch keeps meaning what it meant: naming `worktree` in `PI_DISABLED_EXTENSIONS` removes the
 * checkout and leaves the tool. An area runs only when its entry is enabled and the name it answered
 * to before the merge is not disabled.
 */
export function isExtensionAreaEnabled(area: string, entry: string): boolean {
	return isExtensionEnabled(entry) && isExtensionEnabled(area);
}

/**
 * Whether `PI_OFFLINE` is on, read the way Pi reads it: `1`, `true`, or `yes`
 * (case-insensitive). Any other value, including empty, is off.
 */
export function isOffline(): boolean {
	const raw = process.env[ENV_OFFLINE]?.trim().toLowerCase();
	return raw === "1" || raw === "true" || raw === "yes";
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

/** The part of a Pi context that identifies its session when a worktree read needs it. */
export interface SessionContextLike {
	sessionManager?: { getSessionId?(): string };
}

/** The session id a context carries, or `undefined` when the context or manager cannot give one. */
export function sessionIdOf(ctx: SessionContextLike | undefined): string | undefined {
	try {
		const id = ctx?.sessionManager?.getSessionId?.();
		return typeof id === "string" && id !== "" ? id : undefined;
	} catch {
		return undefined;
	}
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
 * `undefined` is the ordinary answer everywhere else — an ordinary checkout, a subdirectory, a bare
 * store, a submodule — and the caller then uses `cwd`, which is where that tree's settings are.
 */
export function checkoutRoot(cwd: string, sessionId?: string): string | undefined {
	const binding = bindingFor(sessionId);
	const named = binding === undefined ? envString(ENV_CHECKOUT) : binding?.checkout ? binding.checkout : undefined;
	if (named && existsSync(named)) return named;
	return linkedWorktreeCheckout(cwd);
}

/**
 * The checkout a linked worktree at `cwd` belongs to, read from its `.git` pointer.
 *
 * A linked worktree's `.git` is a file holding one `gitdir:` line, so this costs one small read. A
 * `.git` that is a directory is an ordinary checkout, and a `gitdir:` that does not sit under
 * `worktrees/` in a `.git` (a submodule's store, a separate git dir) is not a linked worktree: both
 * answer `undefined` rather than a guessed root, and a name whose checkout has gone is no answer.
 */
export function linkedWorktreeCheckout(cwd: string): string | undefined {
	const pointer = join(cwd, ".git");
	// A directory would throw on the read, and a missing path is the ordinary checkout: one stat.
	if (!existsSync(pointer)) return undefined;
	let text: string;
	try {
		text = readFileSync(pointer, "utf8");
	} catch {
		return undefined;
	}
	const target = /^gitdir:[ \t]*(.+?)[ \t]*$/m.exec(text)?.[1];
	if (target === undefined || target === "") return undefined;
	const gitDir = resolve(cwd, target);
	const store = dirname(gitDir);
	const dotGit = dirname(store);
	if (basename(store) !== "worktrees" || basename(dotGit) !== ".git") return undefined;
	const checkout = dirname(dotGit);
	return existsSync(checkout) ? checkout : undefined;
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
