/**
 * The `Where` rail's session lifecycle.
 *
 * The anchor — the main checkout's root — is the one thing here that costs a process: it is
 * `git worktree list`, whose first entry is the repository's own directory. [`anchor.ts`](./anchor.ts)
 * owns the read and its cache, so the footer's project cell draws the same answer; this module decides
 * when to ask, which is off frame — at a turn's start and its end — so that a frame is a string
 * comparison. Nothing the bar renders may spawn git.
 *
 * A session can move: entering a worktree changes `ctx.cwd` inside a run, so a resolution tied
 * to `session_start` alone would answer about a directory the session has left. The anchor is
 * re-read at `turn_start` and `agent_end` — the two moments a run has settled — and the
 * widget is handed the live `ctx.cwd` every time it is set, so the frame after a move is
 * already right.
 *
 * A failed read is not a blank rail: the anchor keeps its last answer, because "cannot tell" and
 * "the main root" would otherwise flip the row on and off every time git was slow.
 *
 * The rail is the bottom of the stack (`goal`, `todo`, `where`), so it re-asserts itself when
 * either rail above it moves and announces nothing of its own. It hides while a dock screen
 * owns the editor slot, like its two neighbours.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { onRailsSuppressed, onUpperRailChanged } from "../../../lib/host/rails.ts";
import { createAnchor, realPath } from "./anchor.ts";
import { WIDGET_KEY, WhereWidget } from "./widget.ts";

/** Host seams, injected by the composition root and by tests. */
export interface WhereDeps {
	/**
	 * The main checkout's root for `cwd`, or `undefined` when nothing can name it.
	 *
	 * Absent, this asks git once through [`anchor.ts`](./anchor.ts) — the same read the footer's
	 * project cell draws from.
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

export function createWhereRuntime(pi: Pick<ExtensionAPI, "events" | "exec">, deps: WhereDeps = {}): WhereRuntime {
	// The anchor the footer's project cell draws from too: one read, one cache, one answer for the two
	// surfaces that name where a session works.
	const anchor = createAnchor(pi, { resolve: deps.resolve });
	let home = deps.home;
	/** The most recent interactive context, so the rail can re-assert itself unprompted. */
	let lastTuiCtx: ExtensionContext | undefined;
	/** True while a dock screen owns the editor slot. */
	let suppressed = false;

	const sync = (ctx?: ExtensionContext): void => {
		const target = ctx ?? lastTuiCtx;
		if (!target || target.mode !== "tui") return;
		lastTuiCtx = target;
		if (suppressed) {
			target.ui.setWidget(WIDGET_KEY, undefined);
			return;
		}
		const view = { cwd: realPath(target.cwd), home, mainRoot: anchor.peek() };
		target.ui.setWidget(WIDGET_KEY, (_tui, theme) => new WhereWidget(view, theme));
	};

	const refresh = async (ctx: ExtensionContext): Promise<void> => {
		if (ctx.mode !== "tui") return;
		// The home a path shortens against is the process's unless a caller stated one.
		home ??= process.env.HOME || process.env.USERPROFILE;
		// Only a moved session is worth a process: the anchor is a property of the checkout, and
		// four turns in one directory asking four times is four spawns for an answer the reader keeps.
		// Until a moved read answers, the previous anchor stands and the live directory is compared
		// against it: a moved session with no new anchor reads as away, which is the loud direction.
		await anchor.for(realPath(ctx.cwd));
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
			anchor.forget();
			if (ctx.mode === "tui") ctx.ui.setWidget(WIDGET_KEY, undefined);
		},
	};
}
