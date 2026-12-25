/**
 * job — manage long-running background shell commands.
 *
 * Registers the `job` tool and its `/jobs` command. A job runs as a detached shell
 * process with its output streamed to a log file; it reports what it owes at the
 * next turn through `pending` and shows a chip.
 *
 * Load with:  pi --extension ./extensions/job
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { JOB_FINISHED_CHANNEL, type JobFinishedEvent } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { type PendingBurst } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { registerPendingChannel } from "@gavin-hu/pi-bytefly/lib/host/pending-source.ts";
import { ensureDeferredToolSearch } from "@gavin-hu/pi-bytefly/lib/host/tool-search.ts";
import { registerCommands } from "./commands.ts";
import { createJobsClient } from "./daemon.ts";
import { formatCompletion, jobOutcome, shortLabel } from "./format.ts";
import { registerTools } from "./tools.ts";
import type { JobRecord, JobsRuntime } from "./types.ts";

/** The command that expands a finished job, on the count line and on a failure's line alike. */
const JOB_EXPAND = "`job logs <id>`";

/** One severity per job, which is what the drawer's glyph and the rail read. */
function severityOf(job: JobRecord): "bad" | "ok" | "warn" {
	return job.status === "failed" ? "bad" : job.status === "exited" ? "ok" : "warn";
}

/**
 * The pending completions as one burst: a count for the model, a row per job, and
 * the whole line only for a job that asked to wake the agent — the one case where
 * the text decides what happens next.
 */
export function jobBurst(jobs: JobRecord[]): PendingBurst {
	const count = jobs.length;
	const waking = jobs.filter((job) => job.wake);
	return {
		source: "job",
		count,
		headline: `${count} background job${count === 1 ? "" : "s"} finished`,
		expand: JOB_EXPAND,
		ids: jobs.map((job) => job.id),
		rows: jobs.map((job) => ({
			label: `${job.id} ${shortLabel(job)}`,
			detail: jobOutcome(job),
			severity: severityOf(job),
		})),
		...(waking.length === 0 ? {} : { bodies: waking.map((job) => formatCompletion(job)) }),
		wake: waking.length > 0,
		at: Math.min(...jobs.map((job) => job.finishedAt ?? job.startedAt)),
	};
}

/** Trim a finished record to the fields the event bus carries. */
function toFinishedEvent(job: JobRecord): JobFinishedEvent {
	return {
		id: job.id,
		label: job.label,
		status: job.status === "running" ? "unknown" : job.status,
		exitCode: job.exitCode,
		signal: job.signal,
	};
}

export interface JobsDeps {
	/** Overridable runtime, so tests can drive events without spawning. */
	runtime?: JobsRuntime;
}

export default function jobs(pi: ExtensionAPI, deps: JobsDeps = {}): void {
	if (!isExtensionEnabled("job")) return;
	const runtime = deps.runtime ?? createJobsClient({ pi });

	registerTools(pi, runtime);
	registerCommands(pi, runtime);
	pi.on("session_start", () => ensureDeferredToolSearch(pi));

	// Every pending completion, not just the waking one: a job that finished earlier
	// is not silently marked seen and dropped. `wake` on the burst is the opt-in, so
	// one `wake` job in the group raises the turn for the whole group.
	registerPendingChannel(pi, {
		source: "job",
		expand: JOB_EXPAND,
		runtime,
		pending: () => {
			const jobs = runtime.pendingCompletions();
			return jobs.length === 0 ? undefined : jobBurst(jobs);
		},
		settle: (ids) => runtime.markReported([...ids]),
		// Armed after the drain's listeners, so a completion replays into a channel
		// that answers rather than into one that is still being wired.
		onSessionStart: (_ctx, trigger) => {
			runtime.onFinish = () => trigger.nudge();
			// Notify-listening extensions follow completions on the shared bus; the
			// runtime only knows the callback, never the channel.
			runtime.onComplete = (job) => {
				try {
					pi.events.emit(JOB_FINISHED_CHANNEL, toFinishedEvent(job));
				} catch {
					// The event bus is optional.
				}
			};
		},
		onSessionShutdown: () => {
			runtime.onFinish = undefined;
			runtime.onComplete = undefined;
		},
	});
}
