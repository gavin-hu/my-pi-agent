/**
 * The watch half of the `job` entry: tail a file or command output and alert on matches.
 *
 * Registers the `watch` tool and `/watchers` command. Watchers read a file or a
 * command's merged output, match each new line against a regular expression,
 * and alert the user; matching lines are reported to the model — and shown as a
 * bytefly notice — at the next turn, or wake a turn as soon as the agent is idle
 * when the watcher opted into `wake`, including right after a running turn
 * settles. Watchers are session-only and stopped on shutdown.
 *
 * A line source like a job, so it loads with `extensions/job/index.ts` and not on
 * its own: one entry, one registration, two verbs. The switch is still its own —
 * `isExtensionEnabled("watch")` reads the same name it always did, so
 * `PI_DISABLED_EXTENSIONS=watch` and `doctor` keep working across the move.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { WATCH_MATCH_CHANNEL, type WatchMatchEvent } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { type PendingBurst } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { registerPendingChannel } from "@gavin-hu/pi-bytefly/lib/host/pending-source.ts";
import { registerCommands } from "./commands.ts";
import { label } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import { createWatchRuntime, type WatchRuntime } from "./runtime.ts";
import { registerTools } from "./tools.ts";
import type { PendingMatch } from "./types.ts";

/** At most this many match rows are carried; the model reads the count alone. */
const MAX_CONTEXT_MATCHES = 20;

/** The command that expands a match, on the count line and on a failure's line alike. */
const WATCH_EXPAND = "`watch matches <id>`";

/**
 * The pending matches as one burst. A watched line is never a body: the count names
 * the watcher and `watch matches <id>` is one call away, so the text never has to
 * carry a log line — which is the one thing here that can be arbitrarily long.
 */
export function watchBurst(matches: PendingMatch[], wakeOf: (match: PendingMatch) => boolean): PendingBurst {
	const count = matches.length;
	return {
		source: "watch",
		count,
		headline: `${count} watched line${count === 1 ? "" : "s"} matched`,
		expand: WATCH_EXPAND,
		ids: matches.map((match) => String(match.seq)),
		rows: matches.slice(0, MAX_CONTEXT_MATCHES).map((match) => ({
			label: `${match.watcherId} ${label(match.label, { kind: "program" })}`,
			detail: sanitizeLine(match.line),
			severity: "warn",
		})),
		wake: matches.some((match) => wakeOf(match)),
		at: Math.min(...matches.map((match) => match.at)),
	};
}

export interface WatchDeps {
	/** Overridable runtime, so tests can drive matches without a real tail. */
	runtime?: WatchRuntime;
}

export function registerWatch(pi: ExtensionAPI, deps: WatchDeps = {}): void {
	if (!isExtensionEnabled("watch")) return;
	const runtime = deps.runtime ?? createWatchRuntime();

	/**
	 * A wake means the user is away from the terminal, so the alert also leaves the
	 * process. bytefly's notify capability owns delivery; this publishes the fact and
	 * never learns how it is sent. The newest match is the one an alert is about,
	 * while the count covers the whole burst.
	 */
	const announce = (matches: PendingMatch[]): void => {
		const newest = matches[matches.length - 1];
		if (newest === undefined) return;
		try {
			const event: WatchMatchEvent = {
				count: matches.length,
				watcherId: newest.watcherId,
				label: newest.label,
				line: newest.line,
			};
			pi.events.emit(WATCH_MATCH_CHANNEL, event);
		} catch {
			// A throwing listener must not cost the wake that already happened.
		}
	};

	registerTools(pi, runtime);
	registerCommands(pi, runtime);

	// Every pending match, not just the waking one: a non-wake match is not silently
	// dropped. `wake` on the burst is the opt-in, and the settle says whether the
	// turn it raised actually happened.
	registerPendingChannel(pi, {
		source: "watch",
		expand: WATCH_EXPAND,
		runtime,
		pending: () => {
			const matches = runtime.pendingMatches();
			if (matches.length === 0) return undefined;
			return watchBurst(matches, (match) => runtime.get(match.watcherId)?.wake === true);
		},
		settle: (ids, woke) => {
			const reported = runtime.pendingMatches().filter((match) => ids.includes(String(match.seq)));
			if (woke) announce(reported);
			runtime.markReported(reported);
		},
		// Armed after the drain's listeners, so a match that fires during the reload
		// nudges a channel that answers.
		onSessionStart: (_ctx, trigger) => {
			runtime.onMatch = () => trigger.nudge();
		},
		onSessionShutdown: () => {
			runtime.onMatch = undefined;
		},
	});
}
