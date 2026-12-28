/**
 * The `/plans` surface: the plan store as a notice, and as a docked board.
 *
 * A plan is a file, and the plans directory is its only index, so this module presents what
 * `PlanStore.index` walked: the file's stem (the handle every other word takes), the title, how far
 * its steps got, and its age, newest first — one lane at a time. The lanes are the file's own state,
 * read by `stateOf` from the record a plan already carries: `Unsigned` (a person may sign it),
 * `Approved` (in flight), `Closed` (history) and `Unrecorded` (a file no approval can cover). The
 * strip on the summary row carries all four counts, so the lanes a reader is not looking at still
 * say how much they hold, and the title rule names the one on screen. `Tab` and `Shift+Tab` ring
 * them.
 *
 * Enter hands the focused plan back to the caller, which opens it read-only on the remembered surface
 * — terminal or browser page; `v` asks for that surface again, `d` asks before removing one, and
 * `s`/`S` ask before sweeping this store or every store on the machine. A lane is a view and never a
 * selection: no key reaches past the focused plan.
 *
 * Every line is drawn from a role, and the keys are coloured by consequence: `Enter` is the primary
 * action, `d`, `s` and `S` are the keys that discard state, and navigation stays faint.
 *
 * Derived state only: the summaries are passed in, a reload replaces them, and a render reads them —
 * like the `/memory` picker. The frame, the cursor, the strip and the confirm are
 * `DockListScreen`'s; this module owns the lanes, the rows and the verbs.
 */

import { homedir } from "node:os";
import { basename } from "node:path";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { clipText, formatSize, sanitizeLine, shortenPath } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { DetailContents } from "@gavin-hu/pi-bytefly/lib/surface/tui/dock-screen.ts";
import { DockListScreen } from "@gavin-hu/pi-bytefly/lib/surface/tui/dock-screen.ts";
import type { ScreenHint, ViewportRowsSource } from "@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts";
import { listRow, type EmptyState } from "@gavin-hu/pi-bytefly/lib/surface/tui/rows.ts";
import {
	placeEmpty,
	placeLabel,
	type PlaceTable,
	stepPlace,
	TAB_HINT,
	type TabPlace,
	tabPlaces,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/strip.ts";
import { GLYPHS, SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import type { PlanState } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import type { ReviewSurface } from "./render/dialog.ts";
import type { PlanSummary } from "./plans.ts";
import type { SweepScope } from "./prune.ts";
import type { PlanDeleteOutcome, SweepAnswer } from "./store-actions.ts";

export type { PlanDeleteOutcome } from "./store-actions.ts";

/**
 * How long ago a plan was modified: `today`, `3d ago`, `2mo ago`, `1y ago`.
 * Coarse on purpose — a list row compares plans, it does not time them.
 */
export function relativeAge(modifiedMs: number, nowMs: number): string {
	const days = Math.floor(Math.max(0, nowMs - modifiedMs) / 86_400_000);
	if (days < 1) return "today";
	if (days < 30) return `${days}d ago`;
	const months = Math.floor(days / 30);
	if (months < 12) return `${months}mo ago`;
	return `${Math.floor(days / 365)}y ago`;
}

/** `3/7 steps`, `2/2 steps`, or `steps unknown` for a file the store would not have written. */
function stepsText(summary: PlanSummary): string {
	if (!summary.steps) return "steps unknown";
	return `${summary.steps.done}/${summary.steps.total} steps`;
}

/**
 * Where a plan got to, as one row states it.
 *
 * A closed plan's step count is history rather than progress, so the close leads beside it: the merge
 * that landed the work and the claims it left unproven, which is the one durable answer this record
 * has for the run.
 */
function rowFacts(summary: PlanSummary): string {
	const steps = stepsText(summary);
	const close = summary.close;
	if (close === undefined) return steps;
	const merge = close.merge === undefined ? "" : ` ${close.merge.slice(0, 7)}`;
	if (close.unproven === 0) return `${steps} · closed${merge} · every check proven`;
	const named = close.unprovenClaims ?? [];
	const head = named[0];
	const first =
		head === undefined
			? ""
			: ` — "${clipText(sanitizeLine(head), 64)}"${named.length > 1 ? ` (+${named.length - 1} more)` : ""}`;
	return `${steps} · closed${merge} · ${close.unproven}/${close.checks} unproven${first}`;
}

/** Local `YYYY-MM-DD HH:mm`, matching the stamp the file name carries. */
function localTime(ms: number): string {
	const date = new Date(ms);
	const pad = (value: number): string => String(value).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * The store's own footprint for one repository: the bytes its plans hold, and the
 * oldest of them. Derived from the summary the directory walk already produced, so
 * reporting a size never becomes a second index that can disagree with the files.
 */
function footprint(summaries: readonly PlanSummary[]): { bytes: number; oldest: number } {
	let bytes = 0;
	let oldest = summaries[0]?.modified ?? 0;
	for (const summary of summaries) {
		bytes += summary.bytes;
		oldest = Math.min(oldest, summary.modified);
	}
	return { bytes, oldest };
}

/**
 * `2.4 kB — oldest 2d ago`, the store's footprint as the header and the screen say it.
 *
 * An empty store has no oldest plan: the age is a fact about a file, so reporting the epoch
 * would date the store to 1970 and read as "oldest 56y ago".
 */
function footprintText(summaries: readonly PlanSummary[], nowMs: number): string {
	const { bytes, oldest } = footprint(summaries);
	const size = formatSize(bytes);
	return summaries.length === 0 ? size : `${size} — oldest ${relativeAge(oldest, nowMs)}`;
}

/**
 * The non-TUI listing: a head per lane with its count, then that lane's plans newest first. The stem
 * comes first, because that is the handle `read` and `delete` take; then the title, the step progress
 * and the modified time. The header names the count, the store's footprint, and the directory once;
 * `now` is injectable so the age can be asserted.
 */
export function formatPlanIndex(summaries: readonly PlanSummary[], dir: string, now: number = Date.now()): string {
	const where = sanitizeLine(shortenPath(dir, homedir()));
	if (summaries.length === 0) return `No plans in ${where} yet. /plan <task> starts one.`;
	const lines: string[] = [];
	for (const state of LANES) {
		const rows = laneRows(summaries, state);
		lines.push(`  ${placeLabel(PLAN_PLACES, state)} (${rows.length})`);
		for (const summary of rows) {
			lines.push(
				`    ${sanitizeLine(basename(summary.path))} — ${sanitizeLine(summary.title)} — ${rowFacts(summary)} — ${localTime(summary.modified)}`,
			);
		}
	}
	return [`Plans (${summaries.length}) — ${footprintText(summaries, now)} — ${where}`, ...lines].join("\n");
}

/** What a delete did, in the screen's terms: what to reload, or the sentence to show instead. */

/**
 * The four states a plan file can be in, in the order a reader asks for them: a signature nobody has
 * given, work in flight, history, and the files the store cannot act on at all.
 *
 * One table, walked by the strip, the notice and the empty lines, so a fifth state is one row here
 * rather than four edits and a forgotten one. The vocabulary that reads it is `strip.ts`'s.
 */
export const PLAN_PLACES: PlaceTable<PlanState> = {
	keys: ["unsigned", "approved", "closed", "unrecorded"],
	label: {
		unsigned: "Unsigned",
		approved: "Approved",
		closed: "Closed",
		unrecorded: "Unrecorded",
	},
	empty: {
		unsigned: "Nothing waits for a signature: every plan here is approved or closed.",
		approved: "Nothing is in flight: no plan here carries an approval.",
		closed: "No plan here is closed: nothing in this store has been read back and ended.",
		unrecorded: "Every file here is one the store can read a record from.",
	},
};

/** The lanes, in the order a reader asks for them: the table's ring, which `Tab` turns. */
export const LANES = PLAN_PLACES.keys;

/** The plans in one lane, in the walk's order: the screen partitions, it never re-sorts. */
export function laneRows(summaries: readonly PlanSummary[], state: PlanState): PlanSummary[] {
	return summaries.filter((summary) => summary.state === state);
}

/**
 * The lane the board opens on: the first with a row, else `Unsigned` — the lane whose empty line says
 * how to start a plan, and the one a person can act on when there is one.
 */
export function firstLane(summaries: readonly PlanSummary[]): PlanState {
	return LANES.find((state) => laneRows(summaries, state).length > 0) ?? "unsigned";
}

/**
 * The strip's places: every lane with what it holds, in the order a reader asks for them.
 *
 * A count is what its lane lists, so a lane a reader is not on still answers. `Unrecorded` loses the
 * `warn` count it used to carry: a tab wears one ink, and the lane a file must be fixed from says so
 * in its name — the store's footprint rides the rule beside the lane's name instead.
 */
export function lanePlaces(summaries: readonly PlanSummary[]): TabPlace<PlanState>[] {
	return tabPlaces(PLAN_PLACES, (state) => laneRows(summaries, state).length);
}

export interface PlanIndexOptions {
	summaries: readonly PlanSummary[];
	/** Directory the plans live in, for the header. */
	dir: string;
	theme: Theme;
	/**
	 * The lane to open on: the one a read was opened from, so coming back is coming back rather than
	 * landing wherever {@link firstLane} points. Absent, the screen opens on the first lane with a row.
	 */
	lane?: PlanState;
	/** The row to leave the cursor on, by `relativePath`. A lane that does not hold it falls back. */
	startAt?: string;
	/** Enter on the focused plan; the caller opens its view after the screen closes. */
	onSelect: (summary: PlanSummary) => void;
	/** `v`: the caller asks for the view surface again after the screen closes. */
	onChooseView?: () => void;
	/** The remembered view surface this session, for the hint row. */
	viewSurface?: ReviewSurface;
	onClose: () => void;
	/** `r`: re-read the directory. Resolves with the new rows. */
	reload: () => Promise<readonly PlanSummary[]>;
	requestRender: () => void;
	viewportRows?: ViewportRowsSource;
	/** `d`: asked before it runs, and answered with what the store did. */
	onDelete?: (summary: PlanSummary) => Promise<PlanDeleteOutcome>;
	/**
	 * `s` and `S`: the store's sweep, asked the way its own question asks it. Absent, the keys do
	 * nothing — a screen with no sweep behind it must not claim a question nobody can answer.
	 */
	onSweep?: (scope: SweepScope) => Promise<SweepAnswer>;
	/** Clock for the relative ages; defaults to the wall clock. */
	now?: () => number;
}

/** Docked `/plans` board: one lane of the plans directory at a time, newest first. */
export class PlanIndexComponent extends DockListScreen<PlanSummary> {
	private summaries: readonly PlanSummary[];
	/** The lane on screen. Set once from the store the screen opens with; only `Tab` moves it. */
	private activeLane: PlanState;

	constructor(private readonly plan: PlanIndexOptions) {
		super({
			theme: plan.theme,
			title: "Plans",
			detailTitle: "Plan",
			emptyList: "No plans yet. /plan <task> starts one.",
			emptyDetail: "Nothing recorded for this plan.",
			requestRender: plan.requestRender,
			onClose: plan.onClose,
			viewportRowsSource: plan.viewportRows,
		});
		this.summaries = plan.summaries;
		this.activeLane = plan.lane ?? firstLane(plan.summaries);
		// The first render's `anchorHeld` clamps an id this lane does not hold onto that lane's first
		// row, so a plan deleted while it was open lands on a row rather than on none.
		this.cursor.id = plan.startAt;
	}

	/** The lane on screen, and nothing of the other three: what a tab buys when one lane holds most rows. */
	protected rows(): readonly PlanSummary[] {
		return laneRows(this.summaries, this.activeLane);
	}

	protected idOf(row: PlanSummary): string {
		return row.relativePath;
	}

	protected rowLine(row: PlanSummary, width: number, selected: boolean): string {
		const now = (this.plan.now ?? Date.now)();
		return listRow(this.plan.theme, width, {
			selected,
			// The label takes the row: `cells` already reserves the trailing meta, and a fixed
			// cap cut a long title while half a wide terminal sat empty.
			label: sanitizeLine(row.title),
			labelRole: selected ? "accent" : "label",
			trailing: `${rowFacts(row)} · ${relativeAge(row.modified, now)}`,
			trailingRole: "meta",
		});
	}

	/**
	 * What a row cannot say: the stem a reader types for another verb, its size, and — for a file the
	 * store cannot approve — the line that says why, because opening it is the only way to fix it.
	 */
	protected detailBlock(row: PlanSummary): readonly (string | ScreenHint)[] {
		const head = `${basename(row.path)} · ${formatSize(row.bytes)}`;
		if (!row.record) return [head];
		return [head, { text: `line ${row.record.line}: ${row.record.message}`, color: "warn" }];
	}

	/** The strip is the lanes: four counts, and the one on screen wearing the accent. */
	protected strip(): { places: readonly TabPlace<string>[]; active: string } {
		return { places: lanePlaces(this.summaries), active: this.activeLane };
	}

	/** The rule names the screen and the lane, so where you are is never carried by the accent alone. */
	protected headerLabel(): string {
		return `Plans${SEPARATORS.item}${placeLabel(PLAN_PLACES, this.activeLane)}`;
	}

	/**
	 * The lane's footprint, at the rule's right edge.
	 *
	 * The rows are the lane's and not the store's because the rule names the lane: a figure here is
	 * read as the size of what sits under it, so it has to move when `Tab` does. An empty lane sums
	 * to zero and prints `0 B` rather than vanishing — a run that comes and goes by tab is the
	 * inconsistency this replaced.
	 *
	 * The store's own total is the notice's fact, on the one line that names the store and its
	 * directory ({@link footprintText}), so no line carries two scopes.
	 */
	protected attention(): ScreenHint[] {
		const bytes = this.rows().reduce((total, summary) => total + summary.bytes, 0);
		return [{ text: formatSize(bytes), color: "meta" }];
	}

	/** A lane with no row says what its absence means; an empty store says how to start one. */
	protected emptyLabel(): string | EmptyState {
		return this.summaries.length === 0 ? super.emptyLabel() : placeEmpty(PLAN_PLACES, this.activeLane);
	}

	protected listHints(): ScreenHint[] {
		return [
			"Esc close",
			{ text: "Enter read", color: "accent" },
			...(this.plan.onChooseView === undefined
				? []
				: [{ text: `v view: ${this.plan.viewSurface ?? "terminal"}`, color: "accent" as const }]),
			// The keys that discard state, and only those: a warning, per the design system's rule
			// that a key's colour means its consequence.
			{ text: "d delete", color: "warn" },
			{ text: "s sweep", color: "warn" },
			{ text: "S all stores", color: "warn" },
			"r reload",
			TAB_HINT,
			`${GLYPHS.update}/${GLYPHS.hintDown}`,
			"g/G",
		];
	}

	/** There is no pane here: `Enter` hands the plan back, so this row is never drawn. */
	protected detailHints(): ScreenHint[] {
		return this.listHints();
	}

	protected detailFor(row: PlanSummary): DetailContents {
		return { title: basename(row.path), lines: [] };
	}

	/** `Enter`: the plan leaves the screen, and the caller opens it once the input focus is free. */
	protected onEnter(row: PlanSummary): boolean {
		this.plan.onSelect(row);
		return true;
	}

	/** Ring the lanes; the base files the row being left and restores the one it lands on. */
	protected onTab(delta: number): boolean {
		this.filePlace();
		this.activeLane = stepPlace(PLAN_PLACES, this.activeLane, delta);
		this.restorePlace();
		this.resort();
		return true;
	}

	/** `r` re-reads, `d` asks before removing one, `s`/`S` ask before sweeping: one verb per blast radius. */
	protected handleVerb(key: string, row: PlanSummary | undefined): void {
		if (key === "r") {
			this.reload();
			return;
		}
		if (key === "v") {
			this.plan.onChooseView?.();
			return;
		}
		if (key === "d") {
			const remove = this.plan.onDelete;
			if (row === undefined || remove === undefined) return;
			this.confirm(`Delete ${basename(row.path)}? y/N`, () => void this.remove(row, remove));
			return;
		}
		// `s` is this store and `S` every store: capital-means-wider, the board page's own convention
		// for two keys whose difference is the blast radius.
		if (key === "s" || key === "S") this.sweep(key === "s" ? "store" : "machine");
	}

	/** Replace the rows after a reload; the cursor is anchored by path, so it lands on its own plan. */
	private setSummaries(next: readonly PlanSummary[]): void {
		this.summaries = next;
		this.resort();
	}

	private reload(): void {
		void this.plan
			.reload()
			.then((next) => {
				this.setSummaries(next);
				if (next.length === 0) this.notify("No plans yet.");
			})
			.catch((error: unknown) => {
				this.notify(
					`Could not read the plans directory: ${error instanceof Error ? error.message : String(error)}`,
					"warn",
				);
			});
	}

	/**
	 * Hand the focused plan to the command's own delete, then say where it landed: a refusal stays
	 * in the notice row, and a removal reloads the store so the row cannot open a file that is gone.
	 */
	private async remove(
		focused: PlanSummary,
		remove: (summary: PlanSummary) => Promise<PlanDeleteOutcome>,
	): Promise<void> {
		const outcome = await remove(focused);
		if ("refused" in outcome) {
			// A refusal is a warning, not a quiet note: the key did nothing and the row still stands.
			this.notify(outcome.refused, "warn");
			return;
		}
		this.reload();
	}

	/**
	 * Ask the store's sweep, then put what it answered where the reader already looks: a question
	 * in the hint row, its report in the notice row — and the rows re-read after a removal, so a
	 * swept plan cannot be opened from a list that still draws it.
	 */
	private sweep(scope: SweepScope): void {
		const ask = this.plan.onSweep;
		if (!ask) return;
		void ask(scope)
			.then((answer) => {
				if ("report" in answer) {
					this.notify(answer.report, "warn");
					return;
				}
				this.confirm(
					answer.question,
					() =>
						void answer.run().then(async (report) => {
							this.setSummaries(await this.plan.reload());
							this.notify(report, "warn");
						}),
				);
			})
			.catch((error: unknown) => {
				this.notify(`Could not sweep the store: ${error instanceof Error ? error.message : String(error)}`, "warn");
			});
	}
}
