/**
 * Slash commands for the jobs extension.
 *
 * One `/jobs` command opens an interactive list (select, view logs, kill,
 * clear) in the TUI, and prints a text summary everywhere else.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { formatCompletion, formatJobList } from "./format.ts";
import type { ClaimResult, JobsRuntime } from "./types.ts";

/** How often the open log pane re-reads the log file. */
const LOG_POLL_MS = 500;

/** The screen kit's shape, named once: the entry defers the module, so this is a type read of it. */
type ScreenSession = typeof import("@gavin-hu/pi-bytefly/lib/surface/tui/screen-session.ts");

/**
 * The dock screen kit, the entry's one deferral of it.
 *
 * `/jobs` and `/watchers` mount different screens through the same kit, and a second `import()`
 * of it in `watch/commands.ts` would name one module twice for no second load — the registry
 * caches a dynamic import, so both halves share this promise rather than a memo.
 */
export function loadScreenSession(): Promise<ScreenSession> {
	return import("@gavin-hu/pi-bytefly/lib/surface/tui/screen-session.ts");
}

/** The sentence a claim's answer reads as, for the command and the screen that both ask. */
function claimLine(id: string, result: ClaimResult): { text: string; severity: "info" | "warning" } {
	if (result.job !== undefined) return { text: `Claimed ${formatCompletion(result.job)}.`, severity: "info" };
	return { text: result.refused ?? `could not claim ${id}.`, severity: "warning" };
}

export function registerCommands(pi: ExtensionAPI, runtime: JobsRuntime): void {
	pi.registerCommand("jobs", {
		description: "Show and manage background jobs",
		getArgumentCompletions: (prefix) => {
			const [word = "", id, ...rest] = prefix.trimStart().split(/\s+/);
			if (rest.length > 0) return null;
			if (id === undefined) {
				if (!"claim".startsWith(word.toLowerCase())) return null;
				return [{ value: "claim ", label: "claim <id> — take a held job" }];
			}
			if (word.toLowerCase() !== "claim") return null;
			const jobs = runtime
				.list()
				.filter((job) => job.id.startsWith(id))
				.map((job) => ({ value: job.id, label: `${job.id} ${job.label}` }));
			return jobs.length > 0 ? jobs : null;
		},
		handler: async (args, ctx) => {
			// The session's registry load is started, not awaited, so the first read waits for it:
			// a `/jobs` typed right after a reload would otherwise list an unprimed cache.
			await runtime.ready();
			const [word, id] = args.trim().split(/\s+/);
			if (word === "claim") {
				if (id === undefined || id === "") {
					ctx.ui.notify("Usage: /jobs claim <id>", "warning");
					return;
				}
				// The daemon decides: a session still holding its lease is refused, and its sentence is
				// the answer rather than a second copy of the rule here.
				const line = claimLine(id, await runtime.claim(id));
				ctx.ui.notify(line.text, line.severity);
				return;
			}
			if (ctx.mode !== "tui") {
				ctx.ui.notify(formatJobList(runtime.list(), Date.now(), runtime.sessionId), "info");
				return;
			}

			// The screen and the dock it mounts are the TUI's, not the listener's: the text
			// listing above and registration load neither.
			const { withPolledScreen } = await loadScreenSession();
			const { JobListComponent } = await import("./view/jobs-screen.ts");
			// The screen draws synchronously from this tail cache; the poll fills it from the client.
			const tails = new Map<string, { lines: string[]; more?: boolean }>();
			await withPolledScreen(
				pi,
				ctx,
				(screen) =>
					new JobListComponent(
						() => runtime.list(),
						screen.theme,
						{
							sessionId: () => runtime.sessionId,
							logs: (id) => tails.get(id) ?? { lines: [], more: false },
							drop: async (job) => {
								// One door and three tenses: the row's state decides which write it is, and the
								// screen's prompt has already named the act and what it costs.
								if (job.held) {
									const claimed = await runtime.claim(job.id);
									if (claimed.job === undefined) {
										screen.requestRender();
										return claimed.refused ?? `could not claim ${job.id}.`;
									}
								}
								if (job.status === "running") {
									await runtime.kill(job.id);
									screen.requestRender();
									return `Stopped ${job.id}.`;
								}
								const cleared = await runtime.clear(job.id, false);
								screen.requestRender();
								return cleared.cleared > 0 ? `Dropped ${job.id}.` : (cleared.refused ?? `${job.id} was gone.`);
							},
						},
						screen.close,
						screen.requestRender,
						screen.viewportRows,
					),
				{
					pollMs: LOG_POLL_MS,
					// Only the open log pane is polled; the client's pushes repaint the list. The
					// pane opens on an empty cache, so the first tick fills it.
					poll: (component, handles) => {
						const id = component.currentLogId();
						if (!id) return;
						void runtime
							.logs(id, 200)
							.then((result) => {
								if (result === undefined) return;
								tails.set(id, { lines: result.lines, more: result.more });
								component.refreshLogs(id);
								handles.requestRender();
							})
							.catch(() => undefined);
					},
				},
			);
		},
	});
}
