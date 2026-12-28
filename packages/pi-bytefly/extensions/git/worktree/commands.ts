/**
 * Slash commands for the worktree extension.
 *
 * One `/worktree` command keeps the surface small: the bare command is the
 * worktree screen (the status text when the session is not a terminal), and three
 * verbs do the lifecycle.
 *
 *   /worktree                     the worktree screen
 *   /worktree enter [name]        create or re-enter a worktree (name may be a PR/MR ref)
 *   /worktree exit                leave; worktree.onExit and the prompt decide the fate
 *   /worktree prune               remove clean, unused, old managed worktrees
 *
 * There are no flags: the exit prompt already offers keep or remove and the
 * config sets the default, so a flag could only disagree with one of the two.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import {
	enteredWorktree,
	enterWorktree,
	exitWorktree,
	formatWorktreeStatus,
	isWorktreeCancelled,
	pruneWorktrees,
	worktreeSnapshot,
} from "./lifecycle.ts";
import type { WorktreeRuntime } from "./runtime.ts";
import type { WorktreeAction } from "./screen.ts";
import { withRailsSuppressed } from "@gavin-hu/pi-bytefly/lib/host/rails.ts";
import { dockSlot } from "@gavin-hu/pi-bytefly/lib/surface/tui/dock.ts";

interface Completion {
	value: string;
	label: string;
	description?: string;
}

const SUBCOMMANDS: Completion[] = [
	{ value: "enter", label: "enter", description: "Create or enter a worktree: enter [name]" },
	{ value: "exit", label: "exit", description: "Return to the main checkout" },
	{ value: "prune", label: "prune", description: "Remove clean, unused managed worktrees older than pruneAfterDays" },
];

const USAGE = "Usage: /worktree [enter [name]|exit|prune]";

/** Refuse a lifecycle change while a mode holds the session. */
async function refuseInMode(ctx: ExtensionContext): Promise<boolean> {
	const { modeOf } = await import("@gavin-hu/pi-bytefly/lib/host/mode-state.ts");
	const mode = modeOf(ctx.sessionManager.getBranch());
	if (mode === "auto") return false;
	const { modeRefusal } = await import("@gavin-hu/pi-bytefly/lib/host/mode-entry.ts");
	ctx.ui.notify(modeRefusal("changing worktrees"), "warning");
	return true;
}

/**
 * Run one lifecycle verb and report it the way a command does.
 *
 * Enter and exit differ in what they call and in the sentence a success prints, never in
 * how a refusal is reported: a cancellation is the choice the user just made and reads as
 * info, and everything else is a failure that names the verb that failed.
 */
async function reportLifecycle(ctx: ExtensionContext, verb: string, run: () => Promise<string>): Promise<void> {
	try {
		ctx.ui.notify(await run(), "info");
	} catch (error) {
		if (isWorktreeCancelled(error)) {
			ctx.ui.notify(messageOf(error), "info");
			return;
		}
		ctx.ui.notify(`${verb} failed: ${messageOf(error)}`, "error");
	}
}

async function runEnter(runtime: WorktreeRuntime, ctx: ExtensionContext, name: string | undefined): Promise<void> {
	if (await refuseInMode(ctx)) return;
	// The path on its own line: a command's answer is read without a tool result beside it,
	// and "which directory am I in now" is the question entering answers.
	await reportLifecycle(ctx, "Enter", async () => {
		const { state } = await enterWorktree(runtime, ctx, { name });
		return `${enteredWorktree(state)}\n${state.path}`;
	});
}

async function runExit(runtime: WorktreeRuntime, ctx: ExtensionContext): Promise<void> {
	if (await refuseInMode(ctx)) return;
	await reportLifecycle(ctx, "Exit", async () => (await exitWorktree(runtime, ctx, {})).output);
}

async function runPrune(runtime: WorktreeRuntime, ctx: ExtensionContext): Promise<void> {
	if (await refuseInMode(ctx)) return;
	ctx.ui.notify(await pruneWorktrees(runtime, ctx), "info");
}

/** The bare command: the list screen in a terminal, the status text elsewhere. */
async function showWorktrees(runtime: WorktreeRuntime, ctx: ExtensionContext): Promise<void> {
	const snapshot = await worktreeSnapshot(runtime, ctx);
	if (ctx.mode !== "tui") {
		ctx.ui.notify(formatWorktreeStatus(snapshot), "info");
		return;
	}
	// The screen closes before an enter or exit runs: both change the session
	// binding, and `exitWorktree` asks through `ctx.ui.select`, which cannot nest
	// inside a mounted screen. Prune runs in place, so its verb stays on the screen.
	const { WorktreeListComponent } = await import("./screen.ts");
	const { modeOf } = await import("@gavin-hu/pi-bytefly/lib/host/mode-state.ts");
	const action = await withRailsSuppressed(runtime.pi, () =>
		ctx.ui.custom<WorktreeAction | undefined>((tui, theme, _keybindings, done) => {
			return new WorktreeListComponent({
				snapshot,
				theme,
				requestRender: () => tui.requestRender(),
				onDone: (next) => done(next),
				reload: () => worktreeSnapshot(runtime, ctx),
				prune: () => pruneWorktrees(runtime, ctx),
				mode: modeOf(ctx.sessionManager.getBranch()),
				viewportRowsSource: () => dockSlot(tui.terminal?.rows),
			});
		}),
	);
	if (!action) return;
	if (action.kind === "exit") await runExit(runtime, ctx);
	else await runEnter(runtime, ctx, action.name);
}

export function registerCommands(pi: ExtensionAPI, runtime: WorktreeRuntime): void {
	pi.registerCommand("worktree", {
		description: "Manage git worktrees: the worktree screen, or enter, exit, and prune",
		getArgumentCompletions: (prefix) => {
			const text = prefix.trimStart();
			if (text.includes(" ")) return null;
			const items = SUBCOMMANDS.filter((item) => item.value.startsWith(text));
			return items.length > 0 ? items.map((item) => ({ ...item, value: `${item.value} ` })) : null;
		},
		handler: async (args, ctx) => {
			const [sub = "", ...rest] = args.trim().split(/\s+/).filter(Boolean);

			if (sub === "") {
				await showWorktrees(runtime, ctx);
				return;
			}
			// Only `enter` takes an argument. Anything else is a typo, and a typo that
			// is silently ignored is how a command does something the user did not ask for.
			const allowed = sub === "enter" ? 1 : 0;
			if (rest.length > allowed) {
				ctx.ui.notify(`Unexpected argument "${rest[allowed]}".\n${USAGE}`, "error");
				return;
			}

			switch (sub) {
				case "enter":
					await runEnter(runtime, ctx, rest[0]);
					return;
				case "exit":
					await runExit(runtime, ctx);
					return;
				case "prune":
					await runPrune(runtime, ctx);
					return;
				default:
					ctx.ui.notify(`Unknown worktree subcommand "${sub}".\n${USAGE}`, "error");
			}
		},
	});
}
