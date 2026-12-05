/**
 * The `/jobs` screen: a dismissible list with a focused detail pane and a log
 * view, drawn as a `DockListScreen`.
 *
 * It is stateless with respect to time: elapsed values are computed from
 * `Date.now()` at render, so the command can refresh the screen without
 * rebuilding the component. The frame, the navigation keys, the y/N
 * confirmation, the verb table's press, and the log pane come from the shared
 * `DockListScreen`, so this module owns only the job vocabulary: the rows, the
 * order they are drawn in, the focus block, the counts, and the hints.
 *
 * Two keys and no scopes. `Enter` reads a row and `x` ends it, and the list is
 * ordered by what needs a person (`byNeed`), so the order is the filter a scope
 * would otherwise be. Nothing here starts a job: that is `job start` on the
 * prompt line, and an act that makes a new object is not a screen's.
 *
 * Full-screen surfaces live under `view/` and load on first use: the `/jobs`
 * command imports this module behind its TUI branch, so registration never
 * pays for it. See `docs/extensions/job.md`.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { sanitizeUntrustedLine } from "../../../lib/kernel/core/text.ts";
import type { ScreenHint, ViewportRowsSource } from "../../../lib/surface/tui/frame.ts";
import { DockListScreen, type DetailContents } from "../../../lib/surface/tui/dock-screen.ts";
import { clip } from "../../../lib/surface/tui/fit.ts";
import { paint } from "../../../lib/surface/tui/tokens.ts";
import {
	byNeed,
	formatJobBlock,
	formatJobDetail,
	jobCounts,
	type JobCounts,
	jobRow,
	shortLabel,
	unreported,
} from "../format.ts";
import { GLYPHS } from "../../../lib/surface/tui/glyphs.ts";
import type { JobRecord } from "../types.ts";
import { verbHints } from "../../../lib/surface/tui/verbs.ts";
import { JOB_VERBS, type JobContext } from "./verbs.ts";

export interface JobListCallbacks {
	/** This session's id: a record with another id belongs to a peer session. */
	sessionId(): string;
	/** Current sanitized log lines for a job, or undefined when unknown. */
	logs(id: string): { lines: string[]; more?: boolean } | undefined;
	/** End the row: stop it, clear it, or take a held outcome over and clear it. */
	drop(job: JobRecord): Promise<string>;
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

	/** What the verb may reach: this session, and the door the row's ending goes through. */
	private verbContext(): JobContext {
		return {
			me: this.callbacks.sessionId(),
			drop: async (job) => {
				// The prompt can outlive the row, so what is dropped is the record as it stands now —
				// not the snapshot the question was drawn from.
				const fresh = this.jobs().find((candidate) => candidate.id === job.id);
				return fresh === undefined ? `${job.id} is gone.` : this.callbacks.drop(fresh);
			},
		};
	}

	/** The order is the filter: what needs a person is the first row. */
	protected rows(): readonly JobRecord[] {
		return byNeed(this.jobs(), this.callbacks.sessionId());
	}

	protected idOf(job: JobRecord): string {
		return job.id;
	}

	protected rowLine(job: JobRecord, width: number, selected: boolean): string {
		return jobRow(job, this.theme, width, {
			selected,
			foreign: this.isForeign(job),
			held: job.held,
			unreported: unreported(job, this.callbacks.sessionId()),
		});
	}

	protected detailBlock(job: JobRecord): string[] {
		// Three lines at most: every line here costs the list a row, and the rest is the pane's.
		return formatJobBlock(job, Date.now());
	}

	/** The counts in the order the list is in: what needs a person first, the total last. */
	protected summaryCells(rows: readonly JobRecord[]): string[] {
		const counts: JobCounts = jobCounts([...rows]);
		const me = this.callbacks.sessionId();
		const untold = rows.filter((job) => unreported(job, me)).length;
		const cells: string[] = [];
		if (untold > 0) cells.push(paint(this.theme, "bad", `${untold} unreported`));
		if (counts.failed > 0) cells.push(paint(this.theme, "bad", `${counts.failed} failed`));
		if (counts.running > 0) cells.push(paint(this.theme, "meta", `${counts.running} running`));
		const foreign = rows.filter((job) => this.isForeign(job)).length;
		if (foreign > 0) cells.push(paint(this.theme, "faint", `${foreign} peer`));
		cells.push(paint(this.theme, "meta", `${counts.total} job${counts.total === 1 ? "" : "s"}`));
		return cells;
	}

	protected listHints(_rows: readonly JobRecord[], focused?: JobRecord): ScreenHint[] {
		// The one verb's words, then the frame's: a row the verb would refuse prints no hint for it.
		return [
			"Esc close",
			`${GLYPHS.update}/${GLYPHS.hintDown} or j/k select`,
			{ text: "Enter logs", color: "accent" },
			...verbHints(JOB_VERBS, focused, this.verbContext()),
		];
	}

	protected detailHints(job: JobRecord | undefined): ScreenHint[] {
		return [
			"Esc back",
			`${GLYPHS.update}/${GLYPHS.hintDown} scroll`,
			"g/G ends",
			...verbHints(JOB_VERBS, job, this.verbContext()),
		];
	}

	protected detailFor(job: JobRecord): DetailContents {
		const result = this.callbacks.logs(job.id);
		const facts = formatJobDetail(job, Date.now(), this.callbacks.sessionId());
		return {
			title: `${job.id} ${shortLabel(job)}`,
			lines: result?.lines ?? [],
			more: result?.more ?? false,
			subtitle: job.logPath ? sanitizeUntrustedLine(job.logPath) : undefined,
			// The record's own facts, above the scroll box and re-derived per frame: this is what says
			// whether the job is alive, instead of a pane that claims to be following a dead child.
			facts: (width) => facts.map((fact) => paint(this.theme, "meta", fact)).map((line) => clip(line, width)),
		};
	}

	protected detailById(id: string): { lines: string[]; more?: boolean } | undefined {
		return this.callbacks.logs(id);
	}

	protected liveDetail(): boolean {
		return true;
	}

	protected handleVerb(key: string, job: JobRecord | undefined): void {
		this.pressVerb(JOB_VERBS, key, job, this.verbContext());
	}

	protected handleDetailVerb(key: string, job: JobRecord): boolean {
		return this.pressVerb(JOB_VERBS, key, job, this.verbContext());
	}
}
