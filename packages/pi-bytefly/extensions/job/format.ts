/**
 * Pure text/format helpers for the jobs extension.
 *
 * No host APIs and no theme logic beyond `Theme` colour helpers: these turn job
 * state and raw log bytes into short, terminal-safe strings for the status
 * chip, the `/jobs` screen, the transcript, and the model.
 *
 * Raw log output is untrusted: it can contain ANSI escapes, carriage-return
 * progress rewrites, and control characters. Every boundary that surfaces log
 * text goes through `sanitizeUntrustedLine`/`sanitizeUntrustedText` from
 * `lib/format.ts`, so a background process cannot restyle or corrupt the
 * terminal. The raw log file is never modified.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { boundedTail, formatDuration, sanitizeUntrustedLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { label } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import { GLYPHS, SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { statusRow, statusRowLines, paintCell, type StatusRow } from "@gavin-hu/pi-bytefly/lib/surface/tui/rows.ts";
import { paint, type TuiRole } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import type { JobDetails, JobRecord, JobStatus } from "./types.ts";

/** The last `count` entries of `lines`. */
export function tailLines(lines: string[], count: number): string[] {
	if (count <= 0) return [];
	return lines.slice(Math.max(0, lines.length - count));
}

/** Elapsed time for a job: running jobs measure to now, finished jobs to their end. */
export function elapsedMs(job: JobRecord, now: number): number {
	return (job.finishedAt ?? now) - job.startedAt;
}

/** The design role a job status is drawn in. */
export function statusRole(status: JobStatus): TuiRole {
	switch (status) {
		case "exited":
			return "ok";
		case "failed":
			return "bad";
		case "killed":
			return "meta";
		case "unknown":
			return "faint";
		default:
			return "accent";
	}
}

/** Width-1 glyph for a status, from the shared vocabulary. */
export function statusGlyphChar(status: JobStatus): string {
	switch (status) {
		case "exited":
			return GLYPHS.check;
		case "failed":
			return GLYPHS.jobsFailure;
		case "killed":
			return GLYPHS.killed;
		case "unknown":
			return GLYPHS.unknown;
		default:
			return GLYPHS.jobsRunning;
	}
}

/** Short status word for text output. */
function statusWord(job: JobRecord): string {
	if (job.status === "failed" && job.exitCode !== null) return `failed (exit ${job.exitCode})`;
	return job.status;
}

/** A job's label (falling back to its command) clipped to one safe display line. */
export function shortLabel(job: JobRecord): string {
	return label(job.label || job.command, { kind: "program" });
}

/** One line of a verdict, and the design role it is drawn in. */
export interface VerdictPart {
	text: string;
	role: TuiRole;
}

/** A job's verdict: the mark that judges, what it ended as, and the one word it is owed by. */
export interface Verdict {
	/** The one-column status mark, painted as the status judges it. */
	mark: VerdictPart;
	/** What a row's trailing cell draws: the clock while it runs, else the outcome, then the tag. */
	row: readonly VerdictPart[];
	/** What a pane's lead draws: what ended it and how long it took — or the clock and the pid — then the tag. */
	lead: readonly VerdictPart[];
}

/**
 * A job's verdict, built once for every surface that draws it.
 *
 * The mark judges, the outcome states, and the tag warns: three facts a single painted cell
 * could not keep apart, which is how a held job came to take its ink from its exit code. The
 * row and the pane read one build and differ only in what they have room for — a row has one
 * cell, a pane has a line.
 */
export function verdictOf(job: JobRecord, now = Date.now(), me?: string): Verdict {
	const running = job.status === "running";
	const clock: VerdictPart = { text: formatDuration(elapsedMs(job, now)), role: "meta" };
	const outcome: VerdictPart = { text: jobOutcome(job), role: job.status === "failed" ? "bad" : "faint" };
	const tag = jobTag(job, me);
	const owed = tag === undefined ? [] : [tag];
	const pid = job.pid ? [{ text: `pid ${job.pid}`, role: "faint" } as VerdictPart] : [];
	return {
		mark: { text: statusGlyphChar(job.status), role: statusRole(job.status) },
		row: running ? [clock, ...owed] : [outcome, ...owed],
		lead: running ? [...pid, clock, ...owed] : [outcome, { ...clock, role: "faint" }, ...owed],
	};
}

/**
 * The one word a row is owed by, if any: `held` outranks `peer`, which outranks `unreported`.
 *
 * Its role is the difference between the two kinds of word: a loss warns, and ownership is a
 * fact, so a peer's row is not painted as a problem it is nobody's to fix.
 */
function jobTag(job: JobRecord, me?: string): VerdictPart | undefined {
	if (job.held) return { text: "held", role: "warn" };
	if (me !== undefined && job.sessionId !== me) return { text: "peer", role: "meta" };
	return unreported(job, me) ? { text: "unreported", role: "warn" } : undefined;
}

/** One row for the `/jobs` screen and its transcript mirror: selection marker, status
 *  glyph, id, label, and a right-aligned cell that states what the row is — the elapsed
 *  clock while it runs, the outcome once it settled, and the word it is owed by, each in
 *  its own role. `statusRow` owns the clipping and alignment. */
function jobRowOf(job: JobRecord, options: Pick<StatusRow, "selected" | "marker"> & { me?: string }): StatusRow {
	const verdict = verdictOf(job, Date.now(), options.me);
	return {
		selected: options.selected,
		marker: options.marker,
		glyph: verdict.mark.text,
		glyphRole: verdict.mark.role,
		label: `${job.id}  ${shortLabel(job)}`,
		labelRole: options.selected ? "accent" : "label",
		trailing: verdict.row,
		// A job is named by its command, which a narrow terminal can outrun: the row folds its label
		// under its own column rather than losing the end of the word that says what it is.
		fold: "wrap",
	};
}

export function jobRow(
	job: JobRecord,
	theme: Theme,
	width: number,
	options: Pick<StatusRow, "selected" | "marker"> & { me?: string } = {},
): string {
	return statusRow(theme, width, jobRowOf(job, options));
}

/** The same row, priced: the list screen draws this so a long label costs the height it takes. */
export function jobRowLines(
	job: JobRecord,
	theme: Theme,
	width: number,
	options: Pick<StatusRow, "selected" | "marker"> & { me?: string } = {},
): string[] {
	return statusRowLines(theme, width, jobRowOf(job, options));
}

/** One-line job summary shared by the model output and the `/jobs` screen. */
function jobSummary(job: JobRecord, now: number, ownSessionId?: string): string {
	const parts = [`${job.id}`, statusWord(job), formatDuration(elapsedMs(job, now))];
	if (job.status === "running" && job.pid) parts.push(`pid ${job.pid}`);
	parts.push(shortLabel(job));
	// A peer session's job is shown but belongs to it: name the owner so the
	// `clear` refusal reads as intent rather than a bug.
	if (ownSessionId !== undefined && job.sessionId !== ownSessionId) parts.push("(another session)");
	if (job.held) parts.push("(held)");
	return parts.join("  ");
}

/** Model-facing list of jobs, or a note when there are none. */
export function formatJobList(jobs: JobRecord[], now = Date.now(), ownSessionId?: string): string {
	if (jobs.length === 0) return "No jobs.";
	const lines = jobs.map((job) => `  ${jobSummary(job, now, ownSessionId)}`);
	return `Jobs (${jobs.length}):\n${lines.join("\n")}`;
}

/** Model-facing detail for one job, including its last output line. */
export function formatJobStatus(job: JobRecord, now = Date.now(), ownSessionId?: string): string {
	const lines = [
		`${job.id}: ${statusWord(job)}`,
		`command: ${sanitizeUntrustedLine(job.command)}`,
		`cwd: ${sanitizeUntrustedLine(job.cwd)}`,
		`elapsed: ${formatDuration(elapsedMs(job, now))}`,
	];
	if (job.pid) lines.push(`pid: ${job.pid}`);
	if (job.logPath) lines.push(`log: ${sanitizeUntrustedLine(job.logPath)}`);
	if (ownSessionId !== undefined && job.sessionId !== ownSessionId) lines.push("session: another session");
	if (job.held) lines.push("held: its session is gone; `/jobs claim <id>` takes it");
	if (job.lastLine) lines.push(`last: ${job.lastLine}`);
	return lines.join("\n");
}

/** Model-facing render of a sanitized log tail, stating the trim window when the daemon kept one. */
export function formatLogs(
	job: JobRecord,
	lines: string[],
	maxChars: number,
	window = 0,
): { text: string; truncated: boolean } {
	const trim =
		window > 0 ? `\n… the daemon keeps ${window} bytes of a trimmed log: output written while it trimmed is lost.` : "";
	if (lines.length === 0) {
		return { text: `${job.id}: no output yet${job.logPath ? ` (log: ${job.logPath})` : ""}.${trim}`, truncated: false };
	}
	const { text: body, truncated } = boundedTail(lines, maxChars);
	const suffix = truncated ? `\n… truncated; full log: ${job.logPath}` : "";
	return { text: `${job.id} (${statusWord(job)}) output:\n${body}${suffix}${trim}`, truncated };
}

/** One-line summary of a completed job, for context injection and wake messages. */
export function formatCompletion(job: JobRecord, now = Date.now()): string {
	const tail = job.lastLine ? ` — ${job.lastLine}` : "";
	return `${job.id} ${statusWord(job)} after ${formatDuration(elapsedMs(job, now))} (${shortLabel(job)})${tail}`;
}

/**
 * What a `wait` that stopped early says, without punctuation: the one sentence both the
 * model-facing result and the transcript badge add. A capped wait names the block it asked
 * for beside the one it used, so neither number has to be looked up.
 */
export function waitState(details: Pick<JobDetails, "timedOut" | "cancelled" | "capped">): string {
	if (details.cancelled) return "wait cancelled; the job is still running";
	if (!details.timedOut) return "";
	const cap = details.capped;
	return cap ? `still running; asked ${cap.askedMs} ms, capped at ${cap.usedMs} ms` : "still running after the timeout";
}

/** Transcript call text for the `job` tool; the renderer owns the streaming marker. */
export function formatCallText(action: string, args: Record<string, unknown>): string {
	const target = typeof args.id === "string" && args.id ? sanitizeUntrustedLine(args.id) : undefined;
	switch (action) {
		case "start": {
			const command = typeof args.command === "string" ? sanitizeUntrustedLine(args.command.trim()) : "";
			// The command goes over whole: the call line is fitted to the terminal it is drawn at, and a
			// preview clipped here would spend a fixed budget the reader never chose — and lose the
			// tail, which is where a pipe or a flag usually is.
			return command ? `start${SEPARATORS.arrow}${command}` : "start";
		}
		case "kill":
			return `kill ${target ?? ""}`.trim();
		case "send": {
			if (!target) return "send";
			const input = typeof args.input === "string" ? sanitizeUntrustedLine(args.input) : "";
			const parts = [input, args.eof === true ? "EOF" : ""].filter(Boolean).join(" + ");
			return parts ? `send ${target}${SEPARATORS.arrow}${parts}` : `send ${target}`;
		}
		case "logs":
		case "status":
		case "wait":
			return `${action} ${target ?? ""}`.trim();
		case "clear":
			return args.all ? "clear all" : `clear ${target ?? "finished"}`.trim();
		default:
			return action;
	}
}

/** The comparator for a list nobody asked about: the same ranks, newest first inside one. */
export const compareJobs = (a: JobRecord, b: JobRecord, ownSessionId?: string): number =>
	attentionRank(a, ownSessionId) - attentionRank(b, ownSessionId) || b.startedAt - a.startedAt;

/**
 * A settled job whose outcome this session was never told about.
 *
 * Distinct from {@link pendingFailures}, which is the chip's count and takes failures only: this is
 * any outcome nobody here has seen, and it is what the row's `unreported` tag, the list's first rank
 * and the pane's warning all read. A held job counts whoever reads it, because its owner is gone and
 * nobody was told; a peer's live job does not, because that session was.
 */
export function unreported(job: JobRecord, ownSessionId?: string): boolean {
	if (job.status === "running" || job.seen) return false;
	return job.held || ownSessionId === undefined || job.sessionId === ownSessionId;
}

/**
 * How much a row wants a person, lowest first — the order the list is drawn in.
 *
 * The order is the filter: a screen that ranks by need does not need a scope to hide what a person
 * cannot act on, because what they can act on is the top of the list.
 */
export function attentionRank(job: JobRecord, ownSessionId?: string): number {
	if (unreported(job, ownSessionId)) return 0;
	if (job.status === "failed") return 1;
	if (job.status === "running") return 2;
	return job.status === "killed" ? 3 : 4;
}

/** The jobs a person should see first, newest first inside a rank. */
export function byNeed(jobs: Iterable<JobRecord>, ownSessionId?: string): JobRecord[] {
	return [...jobs].sort(
		(a, b) => attentionRank(a, ownSessionId) - attentionRank(b, ownSessionId) || b.startedAt - a.startedAt,
	);
}

/**
 * Finished failures this session has not been told about. A peer's failures are its own to report, so
 * passing the reader's id is what keeps the chip a count of the work in this pane.
 */
export function pendingFailures(jobs: Iterable<JobRecord>, ownSessionId?: string): JobRecord[] {
	return [...jobs].filter(
		(job) => !job.seen && job.status === "failed" && (ownSessionId === undefined || job.sessionId === ownSessionId),
	);
}

/** Short outcome word for a job: pid while running, else exit code or signal. */
export function jobOutcome(job: JobRecord): string {
	switch (job.status) {
		case "running":
			return job.pid !== null ? `pid ${job.pid}` : "running";
		case "exited":
			return `exit ${job.exitCode ?? 0}`;
		case "failed":
			return job.exitCode !== null ? `exit ${job.exitCode}` : "failed";
		case "killed":
			return job.signal ?? "killed";
		default:
			return "—";
	}
}

/** One-line outcome for a single job, themed for the transcript result. */
export function formatJobOutcomeLine(job: JobRecord, theme: Theme, now = Date.now(), me?: string): string {
	const verdict = verdictOf(job, now, me);
	return (
		paint(theme, verdict.mark.role, verdict.mark.text) +
		" " +
		paint(theme, "accent", job.id) +
		" " +
		paint(theme, "meta", shortLabel(job)) +
		paint(theme, "faint", SEPARATORS.item) +
		paintCell(theme, verdict.lead)
	);
}

/** The two lines every surface prints first: what the job runs, and where. */
function jobHeader(job: JobRecord): string[] {
	return [sanitizeUntrustedLine(`command: ${job.command}`), sanitizeUntrustedLine(`cwd: ${job.cwd}`)];
}

/**
 * The list's footnote under the focused row: what it runs, where, and the last line it wrote.
 *
 * Three lines at most, because every line here costs the list a row — the record's other facts
 * (its owner, its flags, and what dropping an untold outcome costs) are the pane's, where a person
 * has opened the job to read them. The outcome is not here: the focused row above already states
 * it in its own cell, and a line that restates the row above it is noise.
 */
export function formatJobBlock(job: JobRecord): string[] {
	const lines = jobHeader(job);
	const last = sanitizeUntrustedLine(job.lastLine);
	if (last !== "") lines.push(`last: ${last}`);
	return lines;
}

/** Unstyled, sanitized detail lines for the `/jobs` focus pane: the block's, then everything else. */
export function formatJobDetail(job: JobRecord, ownSessionId?: string): string[] {
	const lines = jobHeader(job);
	if (ownSessionId !== undefined && job.sessionId !== ownSessionId) lines.push("owner: another session");
	// The word itself is the verdict's tag, so these two lines carry only what a tag cannot: who may
	// take a job nobody owns, and what dropping an outcome nobody was told costs.
	if (job.held) lines.push("held: its session is gone, so any session may take it");
	// The flags a caller chose are facts about how the job runs, and the warning after them is what
	// dropping it costs — the same thing the key's question says in one line.
	const flags = [job.stdin ? "stdin" : undefined, job.wake ? "wake" : undefined, job.detached ? "detached" : undefined]
		.filter((flag): flag is string => flag !== undefined)
		.join(" \u00b7 ");
	if (flags !== "") lines.push(`flags: ${flags}`);
	if (unreported(job, ownSessionId)) {
		lines.push("unreported: no turn was told, so dropping it discards it");
	}
	const last = sanitizeUntrustedLine(job.lastLine);
	if (last !== "") lines.push(`last: ${last}`);
	return lines;
}
