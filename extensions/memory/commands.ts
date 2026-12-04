/**
 * The `/memory` command: one door, no arguments.
 *
 * It opens the picker in the TUI and prints the listing everywhere else, and every act on a
 * note or a store belongs to that screen — so a typed argument is refused rather than
 * silently ignored. The listing is recall's own view: the notes in the order recall emits
 * them, then a tail naming what recall would not carry.
 */

import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { formatListing, injectionPlan } from "./format.ts";
import type { MemoryRuntime } from "./runtime.ts";

/** How often the open picker re-checks the stores for an external edit. */
const PICKER_POLL_MS = 1000;

/** What a typed argument answers: this command has no subcommands, so it takes no arguments. */
const NO_ARGUMENTS = "`/memory` takes no arguments — open it and use the picker for anything else.";

function notify(ctx: ExtensionCommandContext, message: string, kind: "info" | "warning" = "info"): void {
	ctx.ui.notify(message, kind);
}

/** The listing outside the TUI: the warning every other read would swallow, then the notes. */
function printListing(runtime: MemoryRuntime, ctx: ExtensionCommandContext): void {
	// `entries()` refreshes first but keeps what it learned to itself, so a store that failed
	// to re-read — or a line now over the cap — has no other surface to say so on.
	const result = runtime.refresh();
	if (result.warning) notify(ctx, `Memory: ${result.warning}`, "warning");
	const config = runtime.config();
	const entries = runtime.entries();
	const now = runtime.now();
	notify(
		ctx,
		formatListing(entries, {
			now,
			inject: config.inject,
			trusted: runtime.trusted(),
			plan: injectionPlan(entries, { maxBytes: config.maxInjectBytes, now }),
		}),
	);
}

/** Bare `/memory` in the TUI: the picker, which owns every act on a note or a store. */
async function openPicker(pi: ExtensionAPI, runtime: MemoryRuntime, ctx: ExtensionCommandContext): Promise<void> {
	// The dock screen and its poll loop are the TUI's: the listing above and registration load neither.
	const { withPolledScreen } = await import("../../lib/tui/screen-session.ts");
	const { MemoryPickerComponent } = await import("./view/memory-picker.ts");
	await withPolledScreen(
		pi,
		ctx,
		(screen) =>
			new MemoryPickerComponent(
				screen.tui,
				screen.theme,
				{
					entries: () => runtime.entries(),
					trusted: () => runtime.trusted(),
					refresh: () => runtime.refresh().changed.length > 0,
					now: () => runtime.now(),
					add: (scope, text) => runtime.add(scope, { text }),
					update: async (scope, from, to) => (await runtime.update(scope, from, { to })) !== undefined,
					forget: (scope, entry) => runtime.forget(scope, entry),
					merge: async (scope, first, second, merged) =>
						(await runtime.merge(scope, first, second, merged)) !== undefined,
					move: (from, to, text) => runtime.move(from, to, text),
				},
				screen.close,
				screen.requestRender,
				screen.viewportRows,
			),
		{
			pollMs: PICKER_POLL_MS,
			// Pick up an external edit while the screen is open, repainting only on a change.
			poll: (_component, handles) => {
				if (runtime.refresh().changed.length > 0) handles.requestRender();
			},
		},
	);
}

export function registerCommands(pi: ExtensionAPI, runtime: MemoryRuntime): void {
	pi.registerCommand("memory", {
		description: "Show what this session remembers between sessions, and manage it in the picker",
		handler: async (args, ctx) => {
			// The listing reads the store, so the session's load lands first: a command can be
			// typed before the first turn, and an unloaded store would answer "nothing stored".
			await runtime.ready();
			if (args.trim() !== "") {
				notify(ctx, NO_ARGUMENTS, "warning");
				return;
			}
			if (ctx.mode !== "tui") {
				printListing(runtime, ctx);
				return;
			}
			await openPicker(pi, runtime, ctx);
		},
	});
}
