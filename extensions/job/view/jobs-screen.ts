/**
 * The `/jobs` screen: a tabbed board of lanes over one store, with a focused detail pane and a
 * log view, drawn as a `DockListScreen`.
 *
 * It is stateless with respect to time: elapsed values are computed from `Date.now()` at render,
 * so the command can refresh the screen without rebuilding the component. The frame, the
 * navigation keys, the `Tab` ring, the y/N confirmation, the verb table's press, and the log pane
 * come from the shared `DockListScreen`, so this module owns only the job vocabulary: the rows,
 * the lanes, the strip, the focus block, the counts, and the hints.
 *
 * The lanes are `view/lanes.ts`'s and are `/plans`' shapes: one list of four, disjoint and
 * exhaustive, so the strip's counts sum to the store and every count names the rows it holds. An
 * outcome nobody was told about comes first because it is the one thing the agent cannot recover
 * once the row is dropped; the last lane is another session's, which this screen will refuse to
 * end. Two keys and no modes: `Enter` reads a row, `x` ends it, and `Tab` rings the lanes.
 * Nothing here starts a job: that is `job start` on the prompt line, and an act that makes a new
 * object is not a screen's.
 *
 * Full-screen surfaces live under `view/` and load on first use: the `/jobs` command imports this
 * module behind its TUI branch, so registration never pays for it. See `docs/extensions/job.md`.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { sanitizeUntrustedLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { type ScreenHint, type ViewportRowsSource } from "@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts";
import type { EmptyState } from "@gavin-hu/pi-bytefly/lib/surface/tui/rows.ts";
import { DockListScreen, type DetailContents } from "@gavin-hu/pi-bytefly/lib/surface/tui/dock-screen.ts";
import { GLYPHS, SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paintCell } from "@gavin-hu/pi-bytefly/lib/surface/tui/rows.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { byNeed, formatJobBlock, formatJobDetail, jobRowLines, shortLabel, verdictOf } from "../format.ts";
import type { JobRecord } from "../types.ts";
import { verbHints } from "@gavin-hu/pi-bytefly/lib/surface/tui/verbs.ts";
import { JOB_VERBS, type JobContext } from "./verbs.ts";
import { JOB_PLACES, firstLane, type JobLane, lanePlaces, laneRows } from "./lanes.ts";
import {
	placeEmpty,
	placeLabel,
	stepPlace,
	TAB_HINT,
	type TabPlace,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/strip.ts";

export interface JobListCallbacks {
	/** This session's id: a record with another id belongs to a peer session. */
	sessionId(): string;
	/** Current sanitized log lines for a job, or undefined when unknown. */
	logs(id: string): { lines: string[]; more?: boolean } | undefined;
	/** End the row: stop it, clear it, or take a held outcome over and clear it. */
	drop(job: JobRecord): Promise<string>;
}

/** Dismissible `/jobs` board: a lane of selectable rows, a focus pane and a log view. */
export class JobListComponent extends DockListScreen<JobRecord> {
	/** The lane on screen. Set once from the store the screen opens with; only `Tab` moves it. */
	private activeLane: JobLane;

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
		this.activeLane = firstLane(this.jobs(), this.callbacks.sessionId());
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

	/** One lane of the ranked list: the rank still orders the rows inside their lane. */
	protected rows(): readonly JobRecord[] {
		const me = this.callbacks.sessionId();
		return laneRows(byNeed(this.jobs(), me), this.activeLane, me);
	}

	protected idOf(job: JobRecord): string {
		return job.id;
	}

	protected rowLine(job: JobRecord, width: number, selected: boolean): string | readonly string[] {
		return jobRowLines(job, this.theme, width, { selected, me: this.callbacks.sessionId() });
	}

	protected detailBlock(job: JobRecord): string[] {
		// Three lines at most: every line here costs the list a row, and the rest is the pane's.
		return formatJobBlock(job);
	}

	/**
	 * The strip: one place per lane, whatever its count.
	 *
	 * It is drawn even on an empty store — four zeroes are the map of what `Tab` reaches, where a
	 * missing strip advertised a key that still worked. The lane is also what the rule above it names,
	 * so an empty board still says which lane it is showing.
	 */
	protected strip(): { places: readonly TabPlace<string>[]; active: string } {
		return { places: lanePlaces(this.jobs(), this.callbacks.sessionId()), active: this.activeLane };
	}

	/** The rule names the lane, so the tab row reads as a position rather than four labels. */
	protected headerLabel(): string {
		return `${super.headerLabel()}${SEPARATORS.item}${placeLabel(JOB_PLACES, this.activeLane)}`;
	}

	/** A lane with no row says what its absence means; an empty store says how to start one. */
	protected emptyLabel(): string | EmptyState {
		return this.jobs().length === 0 ? super.emptyLabel() : placeEmpty(JOB_PLACES, this.activeLane);
	}

	protected listHints(_rows: readonly JobRecord[], focused?: JobRecord): ScreenHint[] {
		// The one verb's words come before the `Enter` hint: a hint row that cannot fit drops its last
		// cell without marking the loss, so the act this screen exists for must not be that cell.
		return [
			"Esc close",
			`${GLYPHS.update}/${GLYPHS.hintDown} or j/k select`,
			...verbHints(JOB_VERBS, focused, this.verbContext()),
			{ text: "Enter logs", color: "accent" },
			TAB_HINT,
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
		const me = this.callbacks.sessionId();
		// The verdict leads: this is the one place a person asked to look at *this* job, so its
		// outcome — not its path — is the first thing the pane says, in the ink it is judged by.
		const verdict = verdictOf(job, Date.now(), me);
		const facts = formatJobDetail(job, me);
		return {
			title: `${job.id} ${shortLabel(job)}`,
			lines: result?.lines ?? [],
			more: result?.more ?? false,
			subtitle: job.logPath ? sanitizeUntrustedLine(job.logPath) : undefined,
			// The record's own facts, above the scroll box and re-derived per frame: this is what says
			// whether the job is alive, instead of a pane that claims to be following a dead child.
			facts: () => [
				paint(this.theme, verdict.mark.role, verdict.mark.text) + " " + paintCell(this.theme, verdict.lead),
				...facts.map((fact) => paint(this.theme, "meta", fact)),
			],
		};
	}

	protected detailById(id: string): { lines: string[]; more?: boolean } | undefined {
		return this.callbacks.logs(id);
	}

	protected liveDetail(): boolean {
		return true;
	}

	/** Ring the lanes; the base re-clamps the cursor, which lands on the new lane's first row. */
	protected onTab(delta: number): boolean {
		this.filePlace();
		this.activeLane = stepPlace(JOB_PLACES, this.activeLane, delta);
		this.restorePlace();
		this.resort();
		return true;
	}

	protected handleVerb(key: string, job: JobRecord | undefined): void {
		this.pressVerb(JOB_VERBS, key, job, this.verbContext());
	}

	protected handleDetailVerb(key: string, job: JobRecord): boolean {
		return this.pressVerb(JOB_VERBS, key, job, this.verbContext());
	}
}
