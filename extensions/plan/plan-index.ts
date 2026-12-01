/**
 * The `/plans` surface: the plan store as a notice, and as a docked list screen.
 *
 * A plan is a file, and the plans directory is its only index, so this module presents what
 * `PlanStore.index` walked: the file's stem (the handle every other word takes), the title,
 * how far its steps got, and its age, newest first. Enter hands the focused plan back to the
 * caller, which opens it in the browser as a read-only view; `d` asks before removing one, and
 * `s`/`S` ask before sweeping this store or every store on the machine.
 *
 * Every line is drawn from a role, and the keys are coloured by consequence: `Enter` is the
 * primary action, `d`, `s` and `S` are the keys that discard state, and navigation stays faint.
 *
 * Derived state only: the summaries are passed in, a reload replaces them, and a render reads
 * them — like the `/memory` picker.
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
import { shortenPath } from "../../lib/core/render.ts";
import { formatSize, sanitizeLine } from "../../lib/core/text.ts";
import { fitRows, formatRange, isCloseKey, ListCursor, navigateList, scrollList } from "../../lib/tui/cursor.ts";
import { detailBlockRows, dockListFrame, screenHint, type ViewportRowsSource } from "../../lib/tui/chrome.ts";
import { clip } from "../../lib/tui/columns.ts";
import { ConfirmState } from "../../lib/tui/confirm.ts";
import { emptyState, listRow } from "../../lib/tui/rows.ts";
import { titleRule } from "../../lib/tui/rules.ts";
import { paint } from "../../lib/tui/tokens.ts";
import type { PlanSummary } from "./plans.ts";
import type { SweepScope } from "./prune.ts";
import type { SweepAnswer } from "./store-actions.ts";
import { GLYPHS } from "../../lib/tui/glyphs.ts";

/** Rows the screen shows when the terminal height is unknown. */
const DEFAULT_ROWS = 14;
/**
 * Fixed rows around the list body: header, summary, blank, and the closing footer
 * (blank, hint, rule). The focused path adds `detailBlockRows` on top, and `fitRows`
 * adds one more when the range row appears.
 */
const CHROME = 6;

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
 * The non-TUI listing: one line per plan, newest first. The stem comes first, because that is
 * the handle `read` and `delete` take; then the title, the step progress and the modified time.
 * The header names the count, the store's footprint, and the directory once; `now` is
 * injectable so the age can be asserted.
 */
export function formatPlanIndex(summaries: readonly PlanSummary[], dir: string, now: number = Date.now()): string {
	const where = sanitizeLine(shortenPath(dir));
	if (summaries.length === 0) return `No plans in ${where} yet. /plan <task> starts one.`;
	const lines = summaries.map(
		(summary) =>
			`  ${sanitizeLine(basename(summary.path))} — ${sanitizeLine(summary.title)} — ${stepsText(summary)} — ${localTime(summary.modified)}`,
	);
	return [`Plans (${summaries.length}) — ${footprintText(summaries, now)} — ${where}`, ...lines].join("\n");
}

/** What a delete did, in the screen's terms: what to reload, or the sentence to show instead. */
export type PlanDeleteOutcome = { removed: number } | { refused: string };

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

/** Docked `/plans` screen: the plans directory, newest first. */
export class PlanIndexComponent implements Component {
	private readonly cursor: ListCursor;
	private readonly confirm = new ConfirmState();
	private summaries: readonly PlanSummary[];
	private notice: string | undefined;
	private componentFocused = false;

	constructor(private readonly options: PlanIndexOptions) {
		this.summaries = options.summaries;
		this.cursor = new ListCursor(() => options.requestRender());
		// A screen can take its first key before it is drawn; keep the cursor valid.
		this.cursor.sync(this.summaries.length);
	}

	/** Replace the rows after a reload, keeping the focused plan if it is still there. */
	private setSummaries(next: readonly PlanSummary[]): void {
		// The rows are newest first, so a plan written by another session moves every row below
		// it: the index under the cursor would then name a different plan, and Enter would open
		// the neighbour. The focus is the plan, so it is re-found by the path it showed.
		const focused = this.summaries[this.cursor.selected]?.relativePath;
		const at = focused === undefined ? -1 : next.findIndex((summary) => summary.relativePath === focused);
		this.summaries = next;
		this.cursor.sync(next.length);
		this.cursor.selected = at >= 0 ? at : Math.min(this.cursor.selected, Math.max(0, next.length - 1));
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

		if (navigateList(data, this.cursor, this.summaries.length)) {
			this.requestRender();
			return;
		}
		if (data === "r") {
			this.reload();
			return;
		}
		const focused = this.summaries[this.cursor.selected];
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

	/** Wheel scrolling moves the selection, matching the other list screens. */
	handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
		return scrollList(event, this.cursor, this.summaries.length);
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
			// The label takes the row: `splitRow` already reserves the trailing meta, and a fixed
			// cap cut a long title while half a wide terminal sat empty.
			label: sanitizeLine(summary.title),
			labelRole: selected ? "accent" : "label",
			trailing,
			trailingRole: "meta",
		});
	}

	private summaryLine(width: number): string {
		const { theme } = this.options;
		const count = this.summaries.length;
		const size = footprintText(this.summaries, (this.options.now ?? Date.now)());
		// No accented heading word: the title rule already says `Plans`, and a second one spent the
		// screen's accent on a word the reader has read.
		const head = paint(theme, "label", `${count} ${count === 1 ? "plan" : "plans"}`);
		const rest = paint(theme, "meta", ` · ${size}`);
		const where = paint(theme, "faint", ` · ${sanitizeLine(shortenPath(this.options.dir))}`);
		return clip(`  ${head}${rest}${where}`, width);
	}

	/**
	 * The focused plan's handle and the facts a reader acts on: its size, and nothing the board
	 * holds — a card records the plan, so the plan does not record the card.
	 */
	private detailLines(width: number): string[] {
		const focused = this.summaries[this.cursor.selected];
		if (!focused) return [];
		const { theme } = this.options;
		const stem = basename(focused.path);
		const facts = [formatSize(focused.bytes)];
		const name = paint(theme, "label", sanitizeLine(stem));
		const line = `  ${name}${paint(theme, "meta", ` · ${facts.join(" · ")}`)}`;
		return [visibleWidth(line) <= width ? line : clip(`  ${name}`, width)];
	}

	render(width: number): string[] {
		const { theme } = this.options;
		const w = Math.max(1, width);
		this.cursor.sync(this.summaries.length);
		const detail = this.detailLines(w);
		this.cursor.visible = fitRows(
			this.options.viewportRows,
			this.summaries.length,
			CHROME + detailBlockRows(detail),
			DEFAULT_ROWS,
		);

		const body: string[] = [];
		if (this.summaries.length === 0) {
			body.push(...emptyState(theme, w, { label: "No plans yet. /plan <task> starts one." }));
		} else {
			const { start, end } = this.cursor.window(this.summaries.length);
			for (let index = start; index < end; index++) {
				body.push(this.row(this.summaries[index], index === this.cursor.selected, w));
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
							`${GLYPHS.update}/${GLYPHS.hintDown}`,
							"g/G",
						]);

		return dockListFrame({
			theme,
			width: w,
			header: titleRule(theme, w, "Plans"),
			summary: this.summaryLine(w),
			body,
			range: this.cursor.clipped(this.summaries.length)
				? formatRange(theme, w, { ...this.cursor.window(this.summaries.length), total: this.summaries.length })
				: undefined,
			detail,
			hint,
		});
	}
}
