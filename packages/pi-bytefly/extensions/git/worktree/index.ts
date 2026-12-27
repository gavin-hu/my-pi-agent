/**
 * worktree — Isolated git worktrees (EnterWorktree / ExitWorktree) for Pi.
 *
 * Mimics Claude Code's worktree isolation:
 *   - `worktree` action `enter` creates (or enters) an isolated `git worktree` under
 *     `.pi/worktrees/<name>` on branch `worktree-<name>`, and rebinds every
 *     path-taking tool to it.
 *   - `worktree` action `exit` returns to the main checkout and cleans up, checking for
 *     uncommitted work and unpushed commits first.
 *
 * Pi has no mutable session cwd and its built-ins capture cwd at construction,
 * so isolation is implemented by overriding the built-in tools at load time
 * (`root-tools.ts`) and re-rooting them at call time through the active root.
 *
 * This module wires the pieces together: shared state lives in `runtime.ts`,
 * the lifecycle in `lifecycle.ts`, and the model surface in `tools.ts` and
 * `commands.ts`.
 *
 * This is the `worktree` extension entrypoint: Pi calls the default export,
 * which registers the extension through {@link registerWorktree}.
 */

import { existsSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionAreaEnabled } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { realPathOfNearest } from "@gavin-hu/pi-bytefly/lib/host/real-path.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import type { Teardown } from "@gavin-hu/pi-bytefly/lib/host/teardown.ts";
import { adoptedState, linkedWorktreeAt } from "./adopt.ts";
import { checkCheckout, claimLock, liveLockSentence, repoRoot, unlockWorktree } from "./git.ts";
import { analyzeBashCommand, guardFileTool, guardPowershellTool, isUnverifiable } from "./guard.ts";
import {
	enterWorktree,
	findInactiveOverrides,
	isWorktreeCancelled,
	refusalMessage,
	worktreeFacts,
	enteredWorktree,
	worktreeLabel,
} from "./lifecycle.ts";
import { registerCommands } from "./commands.ts";
import { type BuiltinFactory, registerRootTools } from "./root-tools.ts";
import { loadState, persistState, type WorktreeState } from "./state.ts";
import { registerTools } from "./tools.ts";
import {
	ENV_BRANCH,
	ENV_MAIN,
	ENV_ROOT,
	applyWorktreeEnv,
	clearConfigCache,
	configFor,
	getActive,
	getInactiveOverrides,
	getRoot,
	getSkipOverrides,
	lockSelfFor,
	noteUnverifiableCommand,
	publishWorktree,
	resetDiagnostics,
	resetGitignoreOffer,
	setActive,
	setBaseCwd,
	setInactiveOverrides,
	setStatus,
} from "./runtime.ts";

export interface WorktreeRegistration {
	/** File Pi records as the extension entry, for inactive-override reporting. */
	entryPath: string;
	/** Test seam: override the host built-in factories used by `root-tools.ts`. */
	createBuiltin?: BuiltinFactory;
}

/** Prompt section describing the active worktree, shown while the session is isolated. */
export function formatWorktreeSection(state: WorktreeState): string {
	return (
		`You are in an isolated git worktree: relative paths resolve there, not in the checkout.\n` +
		`${worktreeFacts(state, "worktree", 10)}\n` +
		`Do not edit files or run git in the checkout.` +
		(state.borrowed ? "\nThis worktree is inherited; do not exit it." : "\nLeave with `worktree` action `exit`.")
	);
}

export function registerWorktree(pi: ExtensionAPI, { entryPath, createBuiltin }: WorktreeRegistration): void {
	if (!isExtensionAreaEnabled("worktree", "git")) return;
	registerRootTools(pi, { getRoot, getSkipOverrides }, { createBuiltin });
	/** The close seam, loaded with the first shutdown that has a lock to release. */
	let teardown: Teardown | undefined;
	const teardownOf = async (): Promise<Teardown> =>
		(teardown ??= (await import("@gavin-hu/pi-bytefly/lib/host/teardown.ts")).createTeardown());

	pi.registerFlag("worktree", {
		description: "Create or enter a git worktree at session start",
		type: "string",
	});

	// --- lifecycle ---------------------------------------------------------

	pi.on("session_start", async (event, ctx) => {
		// The three files of this extension that write an `import(`, checked against the tree
		// they are sitting in: the guard rides its own import so registration saves nothing for
		// it, and a module moved under this process fails here instead of in a tool call.
		const { assertDeferredPresent } = await import("@gavin-hu/pi-bytefly/lib/host/lazy.ts");
		assertDeferredPresent(import.meta.url, ["index.ts", "commands.ts", "registry.ts"]);
		setBaseCwd(ctx.cwd);
		setActive(null);
		clearConfigCache();
		resetDiagnostics();
		resetGitignoreOffer();

		// A child `pi` process (subagent) inherits an active worktree. Bind to
		// it without creating, locking, or persisting anything; the parent owns
		// the lifecycle. Only on a fresh process start: a `reload` re-runs this
		// factory inside the parent, which must restore its own recorded state.
		const envRoot = event.reason === "startup" ? process.env[ENV_ROOT] : undefined;
		if (envRoot) {
			const borrowedPath = realPathOfNearest(envRoot);
			if (existsSync(borrowedPath) && (await repoRoot(pi, borrowedPath))) {
				const borrowedMain = process.env[ENV_MAIN] ? realPathOfNearest(process.env[ENV_MAIN]) : borrowedPath;
				const borrowed: WorktreeState = {
					active: true,
					borrowed: true,
					path: borrowedPath,
					branch: process.env[ENV_BRANCH],
					repoRoot: borrowedMain,
					baseRef: "HEAD",
					baseRefMode: "head",
					createdByUs: false,
				};
				setActive(borrowed);
				setStatus(ctx, `${GLYPHS.worktree} ${worktreeLabel(borrowed)} (inherited)`);
				publishWorktree(pi, borrowed);
				ctx.ui.notify(`Using parent worktree ${borrowed.path}`, "info");
			} else {
				delete process.env[ENV_ROOT];
				delete process.env[ENV_BRANCH];
				delete process.env[ENV_MAIN];
			}
		}

		const recorded = loadState(ctx);
		if (!getActive() && recorded?.active) {
			const check = await checkCheckout(pi, recorded.path, recorded.repoRoot);
			if (check.ok) {
				// A restored binding is a tree this session is about to work in, so it holds the lock
				// or it says it does not: a `/resume` used to re-bind a worktree whose lock named the
				// process that had died, and a peer's prune read that as stale and could sweep it.
				const claim = await claimLock(pi, recorded.repoRoot, recorded.path, lockSelfFor(ctx));
				if (claim.status === "refused") {
					persistState((customType, data) => pi.appendEntry(customType, data), { ...recorded, active: false });
					setStatus(ctx, undefined);
					ctx.ui.notify(
						`${liveLockSentence(recorded.path, claim.held)} Its recorded binding was cleared and the session continues in ${ctx.cwd}.`,
						"warning",
					);
				} else {
					setActive({ ...recorded, lockReason: claim.reason });
					setStatus(ctx, `${GLYPHS.worktree} ${worktreeLabel(recorded)}`);
					ctx.ui.notify(`Restored worktree ${worktreeLabel(recorded)}`, "info");
					if (claim.status === "unheld") {
						ctx.ui.notify(
							"Could not lock the restored worktree; a peer's prune may remove it while this session works here.",
							"warning",
						);
					}
				}
			} else {
				// "unverified" keeps the recorded binding so a later resume can
				// retry; the others clear it because the worktree is gone/unsafe.
				if (check.reason !== "unverified") {
					persistState((customType, data) => pi.appendEntry(customType, data), { ...recorded, active: false });
				}
				setStatus(ctx, undefined);
				ctx.ui.notify(refusalMessage(check, recorded.path, ctx.cwd), "warning");
			}
		}

		// A session launched inside a linked worktree has neither an inherited env root nor a recorded
		// binding. Adopt it only when the branch records nothing at all: an explicit exit writes
		// `active: false`, and a reload of that branch must stay unbound rather than snap back.
		if (!getActive() && recorded === undefined) {
			const linked = await linkedWorktreeAt(pi, ctx.cwd);
			if (linked !== undefined) {
				const claim = await claimLock(pi, linked.repoRoot, linked.path, lockSelfFor(ctx));
				if (claim.status === "refused") {
					ctx.ui.notify(
						`${liveLockSentence(linked.path, claim.held)} This session continues in ${ctx.cwd} without isolation.`,
						"warning",
					);
				} else {
					const adopted = adoptedState(linked, claim.reason);
					setActive(adopted);
					persistState((customType, data) => pi.appendEntry(customType, data), adopted);
					setStatus(ctx, `${GLYPHS.worktree} ${worktreeLabel(adopted)}`);
					publishWorktree(pi, adopted);
					if (claim.status === "unheld") {
						ctx.ui.notify(
							"Could not lock the worktree; a peer's prune may remove it while this session works here.",
							"warning",
						);
					}
				}
			}
		}

		if (!getActive()) setStatus(ctx, undefined);

		setInactiveOverrides(findInactiveOverrides(pi, entryPath));
		const inactive = getInactiveOverrides();
		if (inactive.length > 0) {
			ctx.ui.notify(
				`Worktree isolation is not active for: ${inactive.join(", ")}. Those tools keep their default behavior; set skipOverrides or remove the conflicting extension.`,
				"warning",
			);
		}

		if (event.reason === "startup" && !getActive()) {
			const flag = pi.getFlag("worktree");
			if (typeof flag === "string" && flag.trim()) {
				const name = flag.trim() === "true" ? undefined : flag.trim();
				try {
					const { state } = await enterWorktree(pi, ctx, { name });
					ctx.ui.notify(enteredWorktree(state), "info");
				} catch (error) {
					if (isWorktreeCancelled(error)) {
						ctx.ui.notify(error instanceof Error ? error.message : String(error), "info");
						return;
					}
					ctx.ui.notify(`Could not enter worktree: ${error instanceof Error ? error.message : String(error)}`, "error");
				}
			}
		}

		// A lock this process wrote under a session id a `/new` replaced names a session nothing runs.
		// The start is where nobody asks about it, so it is reconciled here — the tree this session
		// stands in renewed, the rest released — before the environment below is cleared. Loaded on
		// first use: the registration graph pays for nothing a fresh start does not run.
		if (event.reason !== "startup") {
			// A shutdown's unlock may still be running behind its deadline: wait for it inside a
			// bounded window before reconciling, so two incarnations never race one lock (#1201).
			await (await teardownOf()).reclaim("worktree");
			const { reconcileOwnLocks } = await import("./locks.ts");
			const reconciled = await reconcileOwnLocks(pi, ctx);
			if (reconciled !== undefined) ctx.ui.notify(reconciled, "info");
		}

		// Keep the process environment in step with the restored binding: a peer
		// extension or a child process reads PI_WORKTREE_* (lib/env.ts), and this
		// session may have replaced one that exported a different root.
		applyWorktreeEnv(getActive());
	});

	pi.on("session_shutdown", (_event, ctx) => {
		// Release our lock but never remove the worktree on shutdown; cleanup is
		// an explicit exit or `/worktree prune`. The unlock runs behind the deadline, so a
		// git exec that never answers cannot hold `/reload` (#1201).
		const state = getActive();
		if (state && !state.borrowed && state.lockReason) {
			void teardownOf()
				.then((seam) =>
					seam.close("worktree", () => unlockWorktree(pi, state.repoRoot, state.path), {
						notify: (line) => ctx.ui.notify(line, "warning"),
					}),
				)
				.catch(() => {});
		}
		// Do not leave this session's root exported for the next one in this process.
		applyWorktreeEnv(null);
		setStatus(ctx, undefined);
	});

	pi.on("before_agent_start", (event) => {
		const state = getActive();
		if (!state) return;
		event.systemPromptOptions.cwd = state.path;
		event.systemPromptOptions.sections = {
			...event.systemPromptOptions.sections,
			worktree: formatWorktreeSection(state),
		};
	});

	pi.on("tool_call", (event) => {
		const state = getActive();
		if (!state) return;
		const config = configFor(state.repoRoot);
		if (event.toolName === "bash") {
			const command = (event.input as { command?: string }).command ?? "";
			const block = analyzeBashCommand(command, state.path, config);
			// A command the guard lets through unverified is the one gap the transcript
			// cannot show, so count it for `/worktree` instead of losing it.
			if (!block && isUnverifiable(command)) noteUnverifiableCommand();
			return block;
		}
		// The Windows shell has no re-rooting and no guard, so it is refused rather
		// than checked; the switch that allows it is reported as a gap.
		if (event.toolName === "powershell") return guardPowershellTool(config);
		return guardFileTool(event.toolName, event.input, state.path, config);
	});

	// --- model surface -----------------------------------------------------

	registerTools(pi);
	registerCommands(pi);
}
