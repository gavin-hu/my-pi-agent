/**
 * Slash commands for the watch extension.
 *
 * A bare `/watchers` opens an interactive list (select, view matches, stop, clear)
 * in the TUI and prints a text summary everywhere else. `/watchers list`,
 * `/watchers matches <id>`, `/watchers logs <id>`, `/watchers stop <id>`, and
 * `/watchers clear [all]` work in every mode without opening a screen.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { loadScreenSession } from "../commands.ts";
import { formatWatchList, shortLabel } from "./format.ts";
import type { WatchRuntime } from "./runtime.ts";

/** How often the open screen re-reads live state. */
const REFRESH_MS = 500;

const SUBCOMMANDS = [
	{ value: "list", label: "list" },
	{ value: "matches", label: "matches <id>" },
	{ value: "logs", label: "logs <id>" },
	{ value: "stop", label: "stop <id>" },
	{ value: "clear", label: "clear [all]" },
];

export function registerCommands(pi: ExtensionAPI, runtime: WatchRuntime): void {
	pi.registerCommand("watchers", {
		description: "Show and manage watchers",
		getArgumentCompletions: (prefix) => {
			const [action = "", argument, ...rest] = prefix.trimStart().split(/\s+/);
			if (rest.length > 0) return null;
			if (argument === undefined) {
				const items = SUBCOMMANDS.filter((item) => item.value.startsWith(action));
				return items.length > 0 ? items.map((item) => ({ ...item, value: `${item.value} ` })) : null;
			}
			if (action === "matches" || action === "logs" || action === "stop") {
				const items = runtime
					.list()
					.filter((watch) => watch.id.startsWith(argument))
					.map((watch) => ({ value: watch.id, label: `${watch.id} ${shortLabel(watch)}` }));
				return items.length > 0 ? items : null;
			}
			return null;
		},
		handler: async (args, ctx) => {
			const parts = args.trim().split(/\s+/).filter(Boolean);
			const sub = parts[0] ?? "";
			const id = parts[1];

			if (sub === "matches" || sub === "logs") {
				if (!id) {
					ctx.ui.notify(`/watchers ${sub} <id>`, "warning");
					return;
				}
				const result = sub === "matches" ? runtime.matches(id) : runtime.logs(id);
				if (!result) {
					ctx.ui.notify(`no watcher "${id}".`, "error");
					return;
				}
				ctx.ui.notify(result.lines.length > 0 ? result.lines.join("\n") : `no ${sub} yet.`, "info");
				return;
			}

			if (sub === "stop") {
				if (!id) {
					ctx.ui.notify("/watchers stop <id>", "warning");
					return;
				}
				const stopped = runtime.stop(id);
				ctx.ui.notify(stopped ? `Stopped ${id}.` : `${id} was not running.`, "info");
				return;
			}

			if (sub === "clear") {
				const result = runtime.clear(undefined, parts[1] === "all");
				if (result.refused) {
					ctx.ui.notify(result.refused, "warning");
					return;
				}
				ctx.ui.notify(result.cleared > 0 ? `Cleared ${result.cleared}.` : "Nothing to clear.", "info");
				return;
			}

			if (sub === "list") {
				ctx.ui.notify(formatWatchList(runtime.list()), "info");
				return;
			}

			if (ctx.mode !== "tui") {
				ctx.ui.notify(formatWatchList(runtime.list()), "info");
				return;
			}

			// The dock screen and its poll loop are the TUI's: the listing above and
			// registration load neither. The kit itself is the job half's one deferral of it.
			const { withPolledScreen } = await loadScreenSession();
			const { WatchListComponent } = await import("./view/watch-screen.ts");
			await withPolledScreen(
				pi,
				ctx,
				(screen) =>
					new WatchListComponent(
						() => runtime.list(),
						screen.theme,
						{
							lines: (watchId) => runtime.matches(watchId, 500),
							drop: async (watch) => {
								// One key, two writes: stop it while it runs, drop it once it stopped.
								if (watch.status === "running") {
									runtime.stop(watch.id);
									screen.requestRender();
									return `Stopped ${watch.id}.`;
								}
								const result = runtime.clear(watch.id, false);
								screen.requestRender();
								return result.cleared > 0 ? `Dropped ${watch.id}.` : `${watch.id} was gone.`;
							},
						},
						screen.close,
						screen.requestRender,
						screen.viewportRows,
					),
				{
					pollMs: REFRESH_MS,
					// The runtime's own clock owns file polling; this only refreshes what
					// the screen shows, so opening it cannot change the poll cadence.
					poll: (component, handles) => {
						const open = component.currentLineId();
						if (open) component.refreshLines(open);
						handles.requestRender();
					},
				},
			);
		},
	});
}
