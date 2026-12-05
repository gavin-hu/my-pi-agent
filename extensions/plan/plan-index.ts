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
 * Enter hands the focused plan back to the caller, which opens it in the browser as a read-only
 * view; `d` asks before removing one, and `s`/`S` ask before sweeping this store or every store on
 * the machine. A lane is a view and never a selection: no key reaches past the focused plan.
 *
 * Every line is drawn from a role, and the keys are coloured by consequence: `Enter` is the primary
 * action, `d`, `s` and `S` are the keys that discard state, and navigation stays faint.
 *
 * Derived state only: the summaries are passed in, a reload replaces them, and a render reads them —
 * like the `/memory` picker.
 */

import { basename } from "node:path";
import type { Theme } from "@earendil-works/pi-coding-agent";
import {
	type Component,
	Key,
	matchesKey,
	type TuiMouseEvent,
	type TuiMouseEventResult,
	visibleWidth,
} from "@earendil-works/pi-tui";
import { formatSize, sanitizeLine, shortenPath } from "../../lib/kernel/core/text.ts";

import {
	formatRange,
	isCloseKey,
	isShiftTab,
	ListCursor,
	navigateList,
	scrollList,
} from "../../lib/surface/tui/cursor.ts";
import {
	frameRows,
	screenFrame,
	screenHint,
	type ScreenHint,
	type ViewportRowsSource,
} from "../../lib/surface/tui/frame.ts";
import { nextTab, type TabPlace, tabRow } from "../../lib/surface/tui/strip.ts";
import { clip } from "../../lib/surface/tui/fit.ts";
import { ConfirmState } from "../../lib/surface/tui/confirm.ts";
import { emptyState, listRow } from "../../lib/surface/tui/rows.ts";
import { paint } from "../../lib/surface/tui/tokens.ts";
import type { PlanState } from "./ledger.ts";
import type { PlanSummary } from "./plans.ts";
import type { SweepScope } from "./prune.ts";
import type { SweepAnswer } from "./store-actions.ts";
import { GLYPHS, SEPARATORS } from "../../lib/surface/tui/glyphs.ts";

/** Rows the screen shows when the terminal height is unknown. */
const DEFAULT_ROWS = 14;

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
	const where = sanitizeLine(shortenPath(dir));
	if (summaries.length === 0) return `No plans in ${where} yet. /plan <task> starts one.`;
	const lines: string[] = [];
	for (const state of LANES) {
		const rows = laneRows(summaries, state);
		lines.push(`  ${laneLabel(state)} (${rows.length})`);
		for (const summary of rows) {
			lines.push(
				`    ${sanitizeLine(basename(summary.path))} — ${sanitizeLine(summary.title)} — ${stepsText(summary)} — ${localTime(summary.modified)}`,
			);
		}
	}
	return [`Plans (${summaries.length}) — ${footprintText(summaries, now)} — ${where}`, ...lines].join("\n");
}

/** What a delete did, in the screen's terms: what to reload, or the sentence to show instead. */
export type PlanDeleteOutcome = { removed: number } | { refused: string };

/**
 * The four states a plan file can be in, in the order a reader asks for them: a signature nobody has
 * given, work in flight, history, and the files the store cannot act on at all.
 *
 * One list, walked by the strip, the notice and the empty lines, so a fifth state is one row here
 * rather than four edits and a forgotten one.
 */
export const LANES = ["unsigned", "approved", "closed", "unrecorded"] as const satisfies readonly PlanState[];

/** The lane's name, in the strip, the title rule and its empty line. */
const LANE_LABEL: Readonly<Record<PlanState, string>> = {
	unsigned: "Unsigned",
	approved: "Approved",
	closed: "Closed",
	unrecorded: "Unrecorded",
};

/** What a lane says when it holds no row: one line, because the strip already counted it as zero. */
const LANE_EMPTY: Readonly<Record<PlanState, string>> = {
	unsigned: "Nothing waits for a signature: every plan here is approved or closed.",
	approved: "Nothing is in flight: no plan here carries an approval.",
	closed: "No plan here is closed: nothing in this store has been read back and ended.",
	unrecorded: "Every file here is one the store can read a record from.",
};

/** The lane's name, for the title rule and the empty state. */
export function laneLabel(state: PlanState): string {
	return LANE_LABEL[state];
}

/** The line a lane shows in place of its body. */
export function laneEmpty(state: PlanState): string {
	return LANE_EMPTY[state];
}

/** The plans in one lane, in the walk's order: the screen partitions, it never re-sorts. */
export function laneRows(summaries: readonly PlanSummary[], state: PlanState): PlanSummary[] {
	return summaries.filter((summary) => summary.state === state);
}

/**
 * The lane the board opens on: the first with a row, else `Unsigned` — the lane whose empty line says
 * how to start a plan, and the one a person can act on when there is one.
 */
export function firstLane(summaries: readonly PlanSummary[]): PlanState {
	return LANES.find((state) => summaries.some((summary) => summary.state === state)) ?? "unsigned";
}

/** The lane `delta` tabs away from `state`, the ring wrapping at both ends. */
export function nextLane(state: PlanState, delta: number): PlanState {
	return nextTab(LANES, state, delta);
}

/**
 * The strip's places: every lane with what it holds, in the order a reader asks for them.
 *
 * A count is what its lane lists, so a lane a reader is not on still answers. `Unrecorded` loses the
 * `warn` count it used to carry: a tab wears one ink, and the lane a file must be fixed from says so
 * in its name — the store's footprint rides the rule beside the lane's name instead.
 */
export function tabPlaces(summaries: readonly PlanSummary[]): TabPlace<PlanState>[] {
	return LANES.map((state) => ({
		key: state,
		label: LANE_LABEL[state],
		count: summaries.filter((summary) => summary.state === state).length,
	}));
}

export interface PlanIndexOptions {
	summaries: readonly PlanSummary[];
	/** Directory the plans live in, for the header. */
	dir: string;
	theme: Theme;
	/** Enter on the focused plan; the caller opens its view after the screen closes. */
	onSelect: (summary: PlanSummary) => void;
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
export class PlanIndexComponent implements Component {
	private readonly cursor: ListCursor;
	private readonly confirm = new ConfirmState();
	private summaries: readonly PlanSummary[];
	/** The lane on screen. Set once from the store the screen opens with; only `Tab` moves it. */
	private activeLane: PlanState;
	/** The plan each lane returns to, so a tab is a place kept rather than a list re-entered. */
	private readonly focusByLane = new Map<PlanState, string>();
	private notice: string | undefined;
	private componentFocused = false;

	constructor(private readonly options: PlanIndexOptions) {
		this.summaries = options.summaries;
		this.activeLane = firstLane(options.summaries);
		this.cursor = new ListCursor(() => options.requestRender());
		// A screen can take its first key before it is drawn; keep the cursor valid.
		this.cursor.sync(this.rows().length);
	}

	/** The lane on screen, and nothing of the other three: what a tab buys when one lane holds most rows. */
	private rows(): readonly PlanSummary[] {
		return laneRows(this.summaries, this.activeLane);
	}

	/** Replace the rows after a reload, keeping the focused plan if its lane still holds it. */
	private setSummaries(next: readonly PlanSummary[]): void {
		// The rows are newest first, so a plan written by another session moves every row below
		// it: the index under the cursor would then name a different plan, and Enter would open
		// the neighbour. The focus is the plan, so it is re-found by the path it showed.
		const focused = this.rows()[this.cursor.selected]?.relativePath;
		this.summaries = next;
		const rows = this.rows();
		const at = focused === undefined ? -1 : rows.findIndex((summary) => summary.relativePath === focused);
		this.cursor.sync(rows.length);
		this.cursor.selected = at >= 0 ? at : Math.min(this.cursor.selected, Math.max(0, rows.length - 1));
		this.requestRender();
	}

	private requestRender(): void {
		this.options.requestRender();
	}

	private reload(): void {
		void this.options
			.reload()
			.then((next) => {
				this.setSummaries(next);
				this.notice = next.length === 0 ? "No plans yet." : undefined;
			})
			.catch((error: unknown) => {
				this.notice = `Could not read the plans directory: ${error instanceof Error ? error.message : String(error)}`;
				this.requestRender();
			});
	}

	handleInput(data: string): void {
		// A pending question owns the keyboard, so `Esc` cancels the delete rather than the screen,
		// and no navigation key slips past it.
		if (this.confirm.pending) {
			if (this.confirm.resolve(data) !== undefined) this.requestRender();
			return;
		}
		if (isCloseKey(data) || data === "q") {
			this.options.onClose();
			return;
		}
		if (this.notice !== undefined) this.notice = undefined;

		const delta = matchesKey(data, Key.tab) ? 1 : isShiftTab(data) ? -1 : 0;
		if (delta !== 0) {
			this.switchLane(delta);
			return;
		}
		if (navigateList(data, this.cursor, this.rows().length)) {
			this.requestRender();
			return;
		}
		if (data === "r") {
			this.reload();
			return;
		}
		const focused = this.rows()[this.cursor.selected];
		if (data === "d") {
			const remove = this.options.onDelete;
			if (!focused || !remove) return;
			this.confirm.ask(`Delete ${basename(focused.path)}? y/N`, () => void this.remove(focused, remove));
			this.requestRender();
			return;
		}
		// `s` is this store and `S` every store: capital-means-wider, the board page's own convention
		// for two keys whose difference is the blast radius.
		if (data === "s" || data === "S") {
			this.sweep(data === "s" ? "store" : "machine");
			return;
		}
		if (matchesKey(data, Key.enter) && focused) this.options.onSelect(focused);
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
			this.notice = outcome.refused;
			this.requestRender();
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
		const ask = this.options.onSweep;
		if (!ask) return;
		void ask(scope)
			.then((answer) => {
				if ("report" in answer) {
					this.notice = answer.report;
					this.requestRender();
					return;
				}
				this.confirm.ask(
					answer.question,
					() =>
						void answer.run().then(async (report) => {
							this.setSummaries(await this.options.reload());
							this.notice = report;
							this.requestRender();
						}),
				);
				this.requestRender();
			})
			.catch((error: unknown) => {
				this.notice = `Could not sweep the store: ${error instanceof Error ? error.message : String(error)}`;
				this.requestRender();
			});
	}

	/**
	 * Move to the next or previous lane, keeping each one's place: the cursor is one index, so the lane
	 * being left files the plan under it before the new one restores its own.
	 */
	private switchLane(delta: number): void {
		const focused = this.rows()[this.cursor.selected];
		if (focused) this.focusByLane.set(this.activeLane, focused.relativePath);
		this.activeLane = nextLane(this.activeLane, delta);
		const rows = this.rows();
		const remembered = this.focusByLane.get(this.activeLane);
		const at = remembered === undefined ? -1 : rows.findIndex((row) => row.relativePath === remembered);
		this.cursor.sync(rows.length);
		this.cursor.selected = at >= 0 ? at : 0;
		this.requestRender();
	}

	/** Wheel scrolling moves the selection, matching the other list screens. */
	handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
		return scrollList(event, this.cursor, this.rows().length);
	}

	/** Rows are built per render from the current theme and summaries; nothing is memoized. */
	invalidate(): void {}

	get focused(): boolean {
		return this.componentFocused;
	}

	set focused(value: boolean) {
		this.componentFocused = value;
	}

	private row(summary: PlanSummary, selected: boolean, width: number): string {
		const now = (this.options.now ?? Date.now)();
		const trailing = `${stepsText(summary)} · ${relativeAge(summary.modified, now)}`;
		return listRow(this.options.theme, width, {
			selected,
			// The label takes the row: `cells` already reserves the trailing meta, and a fixed
			// cap cut a long title while half a wide terminal sat empty.
			label: sanitizeLine(summary.title),
			labelRole: selected ? "accent" : "label",
			trailing,
			trailingRole: "meta",
		});
	}

	/**
	 * The strip: the four lanes and their counts, fitted by the kit.
	 *
	 * The store's footprint used to ride here as a fifth cell, so `Plans` read as five tabs where the
	 * last one was a size. It is not a place: it goes on the rule with the lane's name.
	 */
	private summaryLine(width: number): string | undefined {
		return tabRow(this.options.theme, width, tabPlaces(this.summaries), this.activeLane);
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
	private attention(rows: readonly PlanSummary[]): ScreenHint[] {
		const bytes = rows.reduce((total, summary) => total + summary.bytes, 0);
		return [{ text: formatSize(bytes), color: "meta" }];
	}

	/**
	 * The focused plan's handle and the facts a reader acts on: its size, and nothing the board
	 * holds — a card records the plan, so the plan does not record the card. A file the store cannot
	 * approve adds the line that says why, because opening it is the only way to fix it otherwise.
	 */
	private detailLines(width: number): string[] {
		const focused = this.rows()[this.cursor.selected];
		if (!focused) return [];
		const { theme } = this.options;
		const stem = basename(focused.path);
		const facts = [formatSize(focused.bytes)];
		const name = paint(theme, "label", sanitizeLine(stem));
		const line = `  ${name}${paint(theme, "meta", ` · ${facts.join(" · ")}`)}`;
		const head = visibleWidth(line) <= width ? line : clip(`  ${name}`, width);
		if (!focused.record) return [head];
		const why = `line ${focused.record.line}: ${focused.record.message}`;
		return [head, clip(`  ${paint(theme, "warn", sanitizeLine(why))}`, width)];
	}

	render(width: number): string[] {
		const { theme } = this.options;
		const w = Math.max(1, width);
		const rows = this.rows();
		this.cursor.sync(rows.length);
		const detail = this.detailLines(w);
		// A place strip is the map of what `Tab` reaches, so it is drawn on an empty store too: four
		// zeroes say the same four lanes a full store does, and the rule above names the lane.
		this.cursor.visible = frameRows(
			{ summary: true, detail: detail.length },
			this.options.viewportRows,
			rows.length,
			DEFAULT_ROWS,
		);

		const body: string[] = [];
		if (rows.length === 0) {
			const label = this.summaries.length === 0 ? "No plans yet. /plan <task> starts one." : laneEmpty(this.activeLane);
			body.push(...emptyState(theme, w, { label }));
		} else {
			const { start, end } = this.cursor.window(rows.length);
			for (let index = start; index < end; index++) {
				body.push(this.row(rows[index], index === this.cursor.selected, w));
			}
		}

		const pending = this.confirm.pending;
		const hint =
			this.notice !== undefined
				? clip(`  ${paint(theme, "warn", this.notice)}`, w)
				: pending !== undefined
					? clip(`  ${paint(theme, "warn", pending.prompt)}`, w)
					: screenHint(theme, w, [
							"Esc close",
							{ text: "Enter read", color: "accent" },
							// The keys that discard state, and only those: a warning, per the design system's
							// rule that a key's colour means its consequence.
							{ text: "d delete", color: "warn" },
							{ text: "s sweep", color: "warn" },
							{ text: "S all stores", color: "warn" },
							"r reload",
							"Tab section",
							`${GLYPHS.update}/${GLYPHS.hintDown}`,
							"g/G",
						]);

		return screenFrame({
			theme,
			width: w,
			// The rule names the screen and the lane, so where you are is never carried by the accent
			// alone, and the lane's own footprint sits at its right edge where a narrow row loses it whole.
			title: `Plans${SEPARATORS.item}${laneLabel(this.activeLane)}`,
			attention: this.attention(rows),
			summary: this.summaryLine(w),
			body,
			range: this.cursor.clipped(rows.length)
				? formatRange(theme, w, { ...this.cursor.window(rows.length), total: rows.length })
				: undefined,
			detail,
			hint,
		}).lines;
	}
}
