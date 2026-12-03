/**
 * The `/jobs` screen: a dismissible list with a focused detail pane and a log
 * view, drawn as a `DockListScreen`.
 *
 * It is stateless with respect to time: elapsed values are computed from
 * `Date.now()` at render, so the command can refresh the screen without
 * rebuilding the component. The frame, the navigation keys, the y/N
 * confirmation, and the log pane come from the shared `DockListScreen`, so this
 * module owns only the job vocabulary: the rows, the focus block, the counts,
 * the hints, and what the verbs do.
 *
 * Full-screen surfaces live under `view/` and load on first use: the `/jobs`
 * command imports this module behind its TUI branch, so registration never
 * pays for it. See `docs/extensions/job.md`.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { sanitizeUntrustedLine } from "../../../lib/core/text.ts";
import type { ScreenHint, ViewportRowsSource } from "../../../lib/tui/frame.ts";
import { DockListScreen, type DetailContents } from "../../../lib/tui/dock-screen.ts";
import { paint } from "../../../lib/tui/tokens.ts";
import { compareJobs, formatJobDetail, jobCounts, type JobCounts, jobRow, shortLabel } from "../format.ts";
import type { JobRecord } from "../types.ts";
import { GLYPHS } from "../../../lib/tui/glyphs.ts";

export interface JobListCallbacks {
	/** This session's id: a record with another id belongs to a peer session. */
	sessionId(): string;
	/** Current sanitized log lines for a job, or undefined when unknown. */
	logs(id: string): { lines: string[]; more?: boolean } | undefined;
	kill(id: string): void;
	/** Take a held job's outcome; the daemon refuses one whose session is still here. */
	claim(id: string): void;
	clear(): void;
}

/** Dismissible `/jobs` screen: a selectable list with a focus pane and log view. */
export class JobListComponent extends DockListScreen<JobRecord> {
	constructor(
		private readonly jobs: () => JobRecord[],
		theme: Theme,
		private readonly callbacks: JobListCallbacks,
		onClose: () => void,
		requestRender: () => void,
		viewportRowsSource?: ViewportRowsSource,
	) {
		super({
			theme,
			title: "Jobs",
			detailTitle: "Job Logs",
			emptyList: "No background jobs.",
			emptyDetail: "No output yet.",
			requestRender,
			onClose,
			viewportRowsSource,
		});
	}

	/** Replace the log pane contents (called by the command's poll loop). */
	setLogs(title: string, lines: string[], meta: { more?: boolean; logPath?: string } = {}): void {
		// The poll fires every 500ms; `LinePane.update` skips the repaint when
		// nothing changed so an idle log pane does not redraw (and fight the
		// user's scroll) constantly.
		this.setDetail({ title, lines, more: meta.more, subtitle: meta.logPath });
	}

	/** The job whose log pane is open, or undefined in list mode. */
	currentLogId(): string | undefined {
		return this.currentDetailId();
	}

	/** Re-read the open log pane from the runtime. */
	refreshLogs(id: string): void {
		this.refreshDetail(id);
	}

	/** Whether another session owns this job, so the screen leaves it alone. */
	private isForeign(job: JobRecord): boolean {
		return job.sessionId !== this.callbacks.sessionId();
	}

	protected rows(): readonly JobRecord[] {
		return [...this.jobs()].sort(compareJobs);
	}

	protected idOf(job: JobRecord): string {
		return job.id;
	}

	protected rowLine(job: JobRecord, width: number, selected: boolean): string {
		return jobRow(job, this.theme, width, { selected, foreign: this.isForeign(job), held: job.held });
	}

	protected detailBlock(job: JobRecord): string[] {
		return formatJobDetail(job, Date.now(), this.callbacks.sessionId());
	}

	protected summaryCells(rows: readonly JobRecord[]): string[] {
		const counts: JobCounts = jobCounts([...rows]);
		const cells = [paint(this.theme, "meta", `${counts.total} job${counts.total === 1 ? "" : "s"}`)];
		if (counts.running > 0) cells.push(paint(this.theme, "meta", `${counts.running} running`));
		if (counts.failed > 0) cells.push(paint(this.theme, "bad", `${counts.failed} failed`));
		const foreign = rows.filter((job) => this.isForeign(job)).length;
		if (foreign > 0) cells.push(paint(this.theme, "faint", `${foreign} peer`));
		const held = rows.filter((job) => job.held).length;
		if (held > 0) cells.push(paint(this.theme, "faint", `${held} held`));
		return cells;
	}

	protected listHints(): ScreenHint[] {
		return [
			"Esc close",
			`${GLYPHS.update}/${GLYPHS.hintDown} or j/k select`,
			{ text: "Enter or l logs", color: "accent" },
			{ text: "a claim held", color: "accent" },
			{ text: "d or K kill", color: "warn" },
			{ text: "x clear finished", color: "warn" },
			"PgUp/PgDn",
		];
	}

	protected detailHints(): ScreenHint[] {
		return ["Esc back", `${GLYPHS.update}/${GLYPHS.hintDown} scroll`, "g/G ends", "PgUp/PgDn"];
	}

	protected detailFor(job: JobRecord): DetailContents {
		const result = this.callbacks.logs(job.id);
		return {
			title: `${job.id} ${shortLabel(job)}`,
			lines: result?.lines ?? [],
			more: result?.more ?? false,
			subtitle: job.logPath ? sanitizeUntrustedLine(job.logPath) : undefined,
		};
	}

	protected detailById(id: string): { lines: string[]; more?: boolean } | undefined {
		return this.callbacks.logs(id);
	}

	protected handleVerb(key: string, job: JobRecord | undefined): void {
		if (key === "a") {
			if (!job) return;
			if (!job.held) {
				// A live owner is told its own outcome, and a running job has none yet: both mean the
				// key has nothing to do, so it says which rather than going quiet.
				this.notify(`${job.id} is not held; nothing to claim.`);
				return;
			}
			this.confirm(`Claim ${job.id} (${shortLabel(job)})? y/N`, () => this.callbacks.claim(job.id));
			return;
		}
		if (key === "d" || key === "K") {
			if (!job) return;
			if (this.isForeign(job)) {
				// Another session's job is shown here, not managed from here.
				this.notify(`${job.id} is another session's job; not killed.`);
			} else if (job.status === "running") {
				this.confirm(`Kill ${job.id} (${shortLabel(job)})? y/N`, () => this.callbacks.kill(job.id));
			} else {
				// A finished job has nothing to kill; say so instead of a silent no-op.
				this.notify(`${job.id} already ${job.status}; nothing to kill.`);
			}
			return;
		}
		if (key !== "x") return;
		// Only this session's finished jobs are ours to clear, so the prompt and the
		// result agree.
		const finished = this.rows().filter((row) => !this.isForeign(row) && row.status !== "running");
		if (finished.length === 0) {
			this.notify("No finished jobs to clear.");
			return;
		}
		const unreported = finished.filter((row) => !row.seen).length;
		const note =
			unreported > 0 ? ` ${unreported} unreported result${unreported === 1 ? "" : "s"} will be discarded.` : "";
		this.confirm(`Clear ${finished.length} finished job${finished.length === 1 ? "" : "s"}?${note} y/N`, () =>
			this.callbacks.clear(),
		);
	}
}
