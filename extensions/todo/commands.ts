/**
 * Slash commands for the todo extension.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { formatTodoList, progressSummary } from "./format.ts";
import type { TodoRuntime } from "./runtime.ts";

export function registerCommands(pi: ExtensionAPI, runtime: TodoRuntime): void {
	pi.registerCommand("todos", {
		description: "Show the current todo list",
		handler: async (_args, ctx) => {
			const todos = runtime.getTodos();
			if (ctx.mode !== "tui") {
				ctx.ui.notify(todos.length === 0 ? "No todos." : `${progressSummary(todos)}\n${formatTodoList(todos)}`, "info");
				return;
			}
			// The screen and its rails wrapper are the TUI's: the listing above and
			// registration load neither.
			const { withRailsSuppressed } = await import("@gavin-hu/pi-bytefly/lib/host/rails.ts");
			const { TodoListComponent } = await import("./view/todo-screen.ts");
			let unsubscribe: (() => void) | undefined;
			try {
				// The slot, resolved where the screen is mounted: the registration graph pays for nothing.
				const { dockSlot } = await import("@gavin-hu/pi-bytefly/lib/surface/tui/dock.ts");
				await withRailsSuppressed(pi, () =>
					ctx.ui.custom<void>((tui, theme, _keybindings, done) => {
						// Follow the list while the screen is open; the screen is disposed
						// when `done()` resolves `custom`, so unsubscribe afterwards.
						unsubscribe = runtime.onChange(() => tui.requestRender());
						return new TodoListComponent(
							() => runtime.getTodos(),
							theme,
							() => done(),
							() => tui.requestRender(),
							() => dockSlot(tui.terminal?.rows),
						);
					}),
				);
			} finally {
				unsubscribe?.();
			}
		},
	});
}
