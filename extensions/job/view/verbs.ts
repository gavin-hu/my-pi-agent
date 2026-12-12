/**
 * The `/jobs` screen's one verb: what a row offers, what it asks, and what it says when it will not
 * touch the row at all.
 *
 * A job screen has one destructive act with three tenses — stop a running job, clear a settled one,
 * and take a held outcome over before clearing it — so the key is one and the row's state is the
 * sentence. That is why there is no claim key: dropping a row nobody owns without taking its outcome
 * first is the one loss the prompt exists to prevent, and claiming *without* dropping is
 * `job claim <id>` on the prompt line, where an act that does not end a row belongs.
 *
 * The table is [`lib/surface/tui/verbs.ts`](../../../packages/pi-bytefly/lib/surface/tui/verbs.ts)'s, so the footer's hint and the press
 * are one decision: a row this verb would refuse is a row with no hint.
 */

import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { Verb } from "@gavin-hu/pi-bytefly/lib/surface/tui/verbs.ts";
import { jobOutcome, shortLabel, unreported } from "../format.ts";
import type { JobRecord } from "../types.ts";

/** What the screen's verb may reach: this session's id, and the one door it presses. */
export interface JobContext {
	/** This session's id: a record with another id belongs to a peer session. */
	readonly me: string;
	/** End the row: stop it, clear it, or take a held outcome over and clear it. */
	drop(job: JobRecord): Promise<string>;
}

/** Whether this session owns the row. */
function mine(job: JobRecord, ctx: JobContext): boolean {
	return job.sessionId === ctx.me;
}

/**
 * Whether the key may end this row at all: this session's own, running or settled, or a held row
 * nobody owns. A peer's live job is its own — that session will be told when it ends, and until then
 * only `job kill` from a person who means it should touch the process.
 */
function droppable(job: JobRecord | undefined, ctx: JobContext): boolean {
	return job !== undefined && (job.held || mine(job, ctx));
}

/**
 * The question the row earns: one per tense, and the loss is always named.
 *
 * Each fits the footer's one line at 70 columns, because a question clipped mid-word is a prompt
 * nobody can answer: the loss is said in the fewest words that still say it.
 */
function question(job: JobRecord, ctx: JobContext): string {
	const label = sanitizeLine(shortLabel(job));
	if (job.status === "running") return `Stop ${job.id} (${label})? y/N`;
	if (job.held) return `Take and drop ${job.id}? Its outcome was never reported. y/N`;
	if (unreported(job, ctx.me)) return `Clear ${job.id}? Its outcome was never reported, so it is lost. y/N`;
	return `Clear ${job.id} (${sanitizeLine(jobOutcome(job))})? y/N`;
}

/**
 * `x`: end what is under the cursor.
 *
 * Hinted as `stop` while the job runs and `drop` once it settled, because the two are different
 * promises over the same sentence — this row goes away — and the prompt is where the difference is
 * said rather than implied.
 */
const drop: Verb<JobRecord, JobContext> = {
	key: "x",
	hint(job, ctx) {
		if (job === undefined || !droppable(job, ctx)) return undefined;
		return job.status === "running" ? "stop" : "drop";
	},
	press(job, ctx) {
		if (job === undefined) return { kind: "none" };
		if (!droppable(job, ctx)) {
			// A peer's row is that session's to end: while it runs it will be told, and once it
			// settled the outcome is addressed to it. Either way a person who means it has `job kill`
			// and `job clear` on the prompt line.
			return {
				kind: "say",
				text:
					job.status === "running"
						? `${job.id} is another session's; it is told when it ends.`
						: `${job.id} is another session's; its outcome is addressed to it.`,
			};
		}
		return { kind: "ask", prompt: question(job, ctx), run: () => ctx.drop(job) };
	},
};

/** The screen's verbs, in the order the footer shows them. */
export const JOB_VERBS: readonly Verb<JobRecord, JobContext>[] = [drop];
