/**
 * job — manage long-running background shell commands.
 *
 * Registers the `job` tool and `/jobs` command. Jobs run as detached shell
 * processes with their output streamed to log files; the status chip shows
 * running and unreported-failure counts, and finished jobs are reported to the
 * model — and shown as a bytefly notice — at the next turn, or by triggering one
 * turn for a `wake` job as soon as the agent is idle, including right after a
 * running turn settles.
 *
 * Load with:  pi --extension ./extensions/job
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "../../lib/host/env.ts";
import { JOB_FINISHED_CHANNEL, type JobFinishedEvent } from "../../lib/host/events.ts";
import { type PendingBurst } from "../../lib/host/events.ts";
import { registerPendingChannel } from "../../lib/host/pending-source.ts";
import { registerCommands } from "./commands.ts";
import { createJobsClient } from "./daemon.ts";
import { formatCompletion, jobOutcome, shortLabel } from "./format.ts";
import { registerTools } from "./tools.ts";
import type { JobRecord, JobsRuntime } from "./types.ts";

/** One severity per job, which is what the drawer's glyph and the rail read. */
function severityOf(job: JobRecord): "bad" | "ok" | "warn" {
	return job.status === "failed" ? "bad" : job.status === "exited" ? "ok" : "warn";
}

/**
 * The pending completions as one burst: a count for the model, a row per job, and
 * the whole line only for a job that asked to wake the agent — the one case where
 * the text decides what happens next.
 */
function jobBurst(jobs: JobRecord[]): PendingBurst {
	const count = jobs.length;
	const waking = jobs.filter((job) => job.wake);
	return {
		source: "job",
		count,
		headline: `${count} background job${count === 1 ? "" : "s"} finished`,
		expand: "`job logs <id>`",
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

	// Every pending completion, not just the waking one: a job that finished earlier
	// is not silently marked seen and dropped. `wake` on the burst is the opt-in, so
	// one `wake` job in the group raises the turn for the whole group.
	registerPendingChannel(pi, {
		source: "job",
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
