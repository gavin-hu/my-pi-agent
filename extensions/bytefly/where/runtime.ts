/**
 * The `Where` rail's session lifecycle.
 *
 * The anchor — the main checkout's root — is the one thing here that costs a process: it is
 * `git worktree list`, whose first entry is the repository's own directory. So it is resolved
 * off frame, once per session and again at a turn's start and its end, and a frame is then a
 * string comparison. Nothing the bar renders may spawn git.
 *
 * A session can move: entering a worktree changes `ctx.cwd` inside a run, so a resolution tied
 * to `session_start` alone would answer about a directory the session has left. The anchor is
 * re-resolved at `turn_start` and `agent_end` — the two moments a run has settled — and the
 * widget is handed the live `ctx.cwd` every time it is set, so the frame after a move is
 * already right.
 *
 * A failed read is not a blank rail. `mainRoot` keeps its last answer, because "cannot tell"
 * and "the main root" would otherwise flip the row on and off every time git was slow.
 *
 * The rail is the bottom of the stack (`goal`, `todo`, `where`), so it re-asserts itself when
 * either rail above it moves and announces nothing of its own. It hides while a dock screen
 * owns the editor slot, like its two neighbours.
 */

import { realpathSync } from "node:fs";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { createExecRunner } from "../../../lib/host/git/runner.ts";
import { worktrees } from "../../../lib/host/git/read.ts";
import { onRailsSuppressed, onUpperRailChanged } from "../../../lib/host/rails.ts";
import { WIDGET_KEY, WhereWidget } from "./widget.ts";

/** Host seams, injected by the composition root and by tests. */
export interface WhereDeps {
	/**
	 * The main checkout's root for `cwd`, or `undefined` when nothing can name it.
	 *
	 * Absent, this asks git once: `git worktree list` prints the repository's own directory
	 * first, which is the anchor — the worktree a session sits in lists itself second.
	 */
	resolve?: (cwd: string) => Promise<string | undefined>;
	/** The home a path shortens against; absent reads the process's. */
	home?: string | undefined;
}

/** What the rail's lifecycle exposes: the widget sync, the re-resolve, and the clear. */
export interface WhereRuntime {
	/** Draw the rail from the current context, or remove it. */
	sync(ctx: ExtensionContext): void;
	/** Re-resolve the anchor, then draw. */
	refresh(ctx: ExtensionContext): Promise<void>;
	/** Remove the widget and forget the context it was drawn for. */
	clear(ctx: ExtensionContext): void;
}

/** A path with its symlinks resolved, or the string as given when it cannot be. */
function realPath(path: string): string {
	try {
		return realpathSync.native(path);
	} catch {
		return path;
	}
}

/** The production resolver: the first working tree of the repository containing `cwd`. */
function gitAnchor(pi: Pick<ExtensionAPI, "exec">): (cwd: string) => Promise<string | undefined> {
	return async (cwd) => {
		const entries = await worktrees(createExecRunner(pi), cwd);
		const main = entries[0]?.path;
		return main === undefined ? undefined : realPath(main);
	};
}

export function createWhereRuntime(pi: Pick<ExtensionAPI, "events" | "exec">, deps: WhereDeps = {}): WhereRuntime {
	const resolve = deps.resolve ?? gitAnchor(pi);
	let home = deps.home;
	/** The anchor the last successful read answered; `undefined` means nothing answered yet. */
	let mainRoot: string | undefined;
	/** The most recent interactive context, so the rail can re-assert itself unprompted. */
	let lastTuiCtx: ExtensionContext | undefined;
	/** True while a dock screen owns the editor slot. */
	let suppressed = false;
	/** The directory the anchor was read for, so a session that has not moved pays no process. */
	let resolvedFor: string | undefined;

	const sync = (ctx?: ExtensionContext): void => {
		const target = ctx ?? lastTuiCtx;
		if (!target || target.mode !== "tui") return;
		lastTuiCtx = target;
		if (suppressed) {
			target.ui.setWidget(WIDGET_KEY, undefined);
			return;
		}
		const view = { cwd: realPath(target.cwd), home, mainRoot };
		target.ui.setWidget(WIDGET_KEY, (_tui, theme) => new WhereWidget(view, theme));
	};

	const refresh = async (ctx: ExtensionContext): Promise<void> => {
		if (ctx.mode !== "tui") return;
		// The home a path shortens against is the process's unless a caller stated one.
		home ??= process.env.HOME || process.env.USERPROFILE;
		// Only a moved session is worth a process: the anchor is a property of the checkout, and
		// four turns in one directory asking four times is four spawns for one answer.
		const current = realPath(ctx.cwd);
		if (resolvedFor !== current) {
			try {
				mainRoot = await resolve(current);
				// Marked only on success, so a failed read is retried at the next turn rather than
				// leaving the rail believing an answer it never got. Until then the previous anchor
				// stands and the live directory is compared against it: a moved session with no new
				// anchor reads as away, which is the loud direction.
				resolvedFor = current;
			} catch {
				// Keep the last answer: a failed read is not a moved session, and a rail that blinked
				// on every slow `git` would be the loudest thing in the window.
			}
		}
		sync(ctx);
	};

	onUpperRailChanged(pi, "where", () => sync());
	onRailsSuppressed(pi, (open) => {
		suppressed = open;
		sync();
	});

	return {
		sync,
		refresh,
		clear: (ctx) => {
			lastTuiCtx = undefined;
			if (ctx.mode === "tui") ctx.ui.setWidget(WIDGET_KEY, undefined);
		},
	};
}
