/**
 * The docked list screen's doubles: a row fixture, the three screens a suite drives it through, and
 * one render call.
 *
 * A capability fixture rather than three copies, which is what `test/README.md` asks for and what
 * made the split possible: `interaction.test.ts` could not become three files under the bar with
 * 260 lines of class travelling beside each of them (#1248).
 *
 * Value-only: no module state, and every field a suite reads is on the instance it built.
 */

import { fakeTheme } from "../fakes.ts";
import { DockListScreen, type DetailContents, type DetailSource } from "../../../lib/surface/tui/dock-screen.ts";
import type { ScreenHint } from "../../../lib/surface/tui/frame.ts";

export interface DockRow {
	id: string;
	label: string;
	active: boolean;
}

export function sampleRows(): DockRow[] {
	return [
		{ id: "r1", label: "first", active: true },
		{ id: "r2", label: "second", active: false },
	];
}

export class StubScreen extends DockListScreen<DockRow> {
	readonly verbs: string[] = [];
	private closed = false;
	private readonly detail: Record<string, string[]> = { r1: ["line one", "line two"], r2: ["other"] };

	constructor(
		private rows_: DockRow[],
		viewportRowsSource?: number,
	) {
		super({
			theme: fakeTheme,
			title: "Stub",
			detailTitle: "Stub Detail",
			emptyList: "Nothing here.",
			emptyDetail: "No lines yet.",
			requestRender: () => {},
			onClose: () => {
				this.closed = true;
			},
			viewportRowsSource,
		});
	}

	get didClose(): boolean {
		return this.closed;
	}

	/** Replace the rows, as a live source does under the cursor. */
	setRows(rows: DockRow[]): void {
		this.rows_ = rows;
	}

	/** Ask the base for a confirmation, as a real screen's verb does. */
	askToDelete(accept: () => void): void {
		this.confirm("Delete r1? y/N", accept);
	}

	/** Show one line of feedback, as a no-op verb does. */
	show(text: string): void {
		this.notify(text);
	}

	protected rows(): readonly DockRow[] {
		return this.rows_;
	}

	protected idOf(row: DockRow): string {
		return row.id;
	}

	protected rowLine(row: DockRow, width: number, selected: boolean): string {
		const marker = selected ? ">" : " ";
		return `${marker} ${row.label}`.slice(0, Math.max(1, width));
	}

	protected detailBlock(row: DockRow): string[] {
		return [`detail of ${row.id}`];
	}

	protected summaryCells(rows: readonly DockRow[]): string[] {
		return [`${rows.length} rows`, `${rows.filter((row) => row.active).length} active`];
	}

	protected listHints(): ScreenHint[] {
		return ["Esc close", "j/k select", "d delete"];
	}

	protected detailHints(): ScreenHint[] {
		return ["Esc back", "j/k scroll"];
	}

	protected detailFor(row: DockRow): DetailContents {
		return { title: `${row.id} ${row.label}`, lines: this.detail[row.id] ?? [] };
	}

	protected detailById(id: string): DetailSource | undefined {
		const lines = this.detail[id];
		return lines ? { lines } : undefined;
	}

	protected handleVerb(key: string, focused: DockRow | undefined): void {
		this.verbs.push(`${key}:${focused?.id ?? "none"}`);
	}
}

/**
 * Exercises the optional members a screen with more than a fixed body needs:
 * width-aware facts, a pane that re-reads its source, a verb inside the pane,
 * and hints that see the rows and the open row.
 */
export class FeatureScreen extends DockListScreen<DockRow> {
	readonly verbs: string[] = [];
	readonly hintRows: number[] = [];
	readonly hintDetail: (string | undefined)[] = [];
	lines: Record<string, string[]> = { r1: ["first read"], r2: ["other"] };
	facts: string[] = [];

	constructor(
		private rows_: DockRow[],
		viewportRowsSource?: number,
	) {
		super({
			theme: fakeTheme,
			title: "Feature",
			detailTitle: "Feature Detail",
			emptyList: "Nothing here.",
			emptyDetail: "No lines yet.",
			requestRender: () => {},
			onClose: () => {},
			viewportRowsSource,
		});
	}

	setRows(rows: DockRow[]): void {
		this.rows_ = rows;
	}

	protected rows(): readonly DockRow[] {
		return this.rows_;
	}

	protected idOf(row: DockRow): string {
		return row.id;
	}

	protected rowLine(row: DockRow, width: number): string {
		return ` ${row.label}`.slice(0, Math.max(1, width));
	}

	protected detailBlock(): string[] {
		return [];
	}

	protected summaryCells(rows: readonly DockRow[]): string[] {
		return [`${rows.length} rows`];
	}

	protected listHints(rows: readonly DockRow[]): ScreenHint[] {
		this.hintRows.push(rows.length);
		return [`${rows.length} rows to pick`];
	}

	protected detailHints(row: DockRow | undefined): ScreenHint[] {
		this.hintDetail.push(row?.id);
		return ["Esc back"];
	}

	protected detailFor(row: DockRow): DetailContents {
		return {
			title: row.id,
			lines: this.lines[row.id] ?? [],
			facts: (width) => this.facts.map((fact) => fact.slice(0, width)),
		};
	}

	/** The source is the row itself, so a removed row is gone here too. */
	protected detailById(id: string): DetailSource | undefined {
		const row = this.rows().find((entry) => entry.id === id);
		return row ? { lines: this.lines[id] ?? [] } : undefined;
	}

	protected liveDetail(): boolean {
		return true;
	}

	protected handleDetailVerb(key: string, row: DockRow): boolean {
		this.verbs.push(`${key}:${row.id}`);
		if (key === "x") {
			this.confirm(`Stop ${row.id}? y/N`, () => this.verbs.push(`stop:${row.id}`));
			return true;
		}
		return key === "c";
	}

	protected handleVerb(): void {}
}

/**
 * A screen whose list is one of several scopes and whose pane is prose: it
 * exercises the header and empty-line hooks plus `DetailContents.text`/`tail`.
 */
export class ProseScreen extends DockListScreen<DockRow> {
	private rows_: DockRow[];

	constructor(rows: DockRow[]) {
		super({
			theme: fakeTheme,
			title: "Sessions",
			detailTitle: "Detail",
			emptyList: "Nothing here.",
			emptyDetail: "No lines yet.",
			requestRender: () => {},
			onClose: () => {},
		});
		this.rows_ = rows;
	}

	setRows(rows: DockRow[]): void {
		this.rows_ = rows;
	}

	protected headerLabel(): string {
		return "Inbox";
	}

	protected emptyLabel(): string {
		return "No unread mail.";
	}

	protected rows(): readonly DockRow[] {
		return this.rows_;
	}

	protected idOf(row: DockRow): string {
		return row.id;
	}

	protected rowLine(row: DockRow, width: number): string {
		return ` ${row.label}`.slice(0, Math.max(1, width));
	}

	protected detailBlock(): string[] {
		return [];
	}

	protected summaryCells(rows: readonly DockRow[]): string[] {
		return [`${rows.length} rows`];
	}

	protected listHints(): ScreenHint[] {
		return ["Esc close"];
	}

	protected detailHints(): ScreenHint[] {
		return ["Esc back"];
	}

	protected detailFor(row: DockRow): DetailContents {
		if (row.id !== "r1") return { title: row.id, lines: ["plain line"] };
		return {
			title: "integrator · event",
			subtitle: "2m ago",
			tail: false,
			text: Array.from({ length: 12 }, () => "contract v2").join(" "),
		};
	}

	protected detailById(id: string): DetailSource | undefined {
		const row = this.rows().find((entry) => entry.id === id);
		if (!row) return undefined;
		return row.id === "r1" ? { lines: [] } : { lines: ["plain line"] };
	}

	protected liveDetail(): boolean {
		return true;
	}

	protected handleVerb(): void {}
}

export function renderFrame(screen: { render(width: number): string[] }, width = 60): string[] {
	return screen.render(width);
}
