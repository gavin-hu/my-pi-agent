/**
 * Non-TUI text for the unified panel.
 *
 * Every mode other than `tui` gets the same facts the screen shows, as plain
 * text: a headline with the scope and the counts, then the picker's grouped
 * listing with a verdict suffix on each row. The Settings listing uses the same
 * headline and groups with `Label: Value` rows. Nothing here touches the host, and
 * every string read from a settings file is sanitized before it is printed.
 *
 * A row has two enablement axes: the picker's settings (`◼`/`◻`) and this
 * session's environment, which its disable list can switch off. `rowBadge` is the
 * one place that decides how they read, so the screen, the text listing, and the
 * counts cannot contradict each other.
 */

import { sanitizeLine } from "../../../lib/kernel/core/text.ts";
import { GLYPHS } from "../../../lib/surface/tui/glyphs.ts";
import type { TuiRole } from "../../../lib/surface/tui/tokens.ts";
import type { SettingView } from "./settings.ts";
import type { PanelModel, PanelRow, PanelSection } from "./types.ts";

/** The settings scope the screen shows. */
export type PanelScope = "global" | "project";

/** One segment of the headline, with its design role for the TUI. */
export interface SummarySegment {
	text: string;
	color: TuiRole;
}

/** Row counts over a model. */
interface PanelCounts {
	rows: number;
	/** Rows switched off in settings (the picker's checkbox), not the env flag. */
	off: number;
}

/** How one row is counted in the headline, singular, plural, and abbreviated. */
export interface CountNoun {
	one: string;
	many: string;
	/** The form a narrow terminal uses. */
	compact: string;
}

/** Extensions are the default noun; Skills pass their own. */
export const EXTENSION_NOUN: CountNoun = { one: "extension", many: "extensions", compact: "ext" };

/** The Skills section's noun: `4 skills`, and the same word when narrowed. */
export const SKILL_NOUN: CountNoun = { one: "skill", many: "skills", compact: "skills" };

/** Options for the plain-text headline and listing. */
export interface PanelTextOptions {
	/** Abbreviate counts (`15 ext · 3 off`) for a narrow terminal. */
	compact?: boolean;
	/** What one row is called; extensions by default. */
	noun?: CountNoun;
	/** What the listing says when it has no rows. */
	emptyLabel?: string;
}

/** Options for the TUI headline, which can also name a narrowed extension. */
export interface SummaryOptions extends PanelTextOptions {
	/** Name the narrowed extension instead of counting the list. */
	filter?: string;
}

/**
 * Count the rows and how many are switched off. An extension that is off in
 * settings will not load, so it is a count of its own; nothing else is tallied
 * now that the doctor's reports are gone.
 */
export function panelCounts(model: PanelModel): PanelCounts {
	let off = 0;
	for (const row of model.rows) if (!row.item.enabled) off += 1;
	return { rows: model.rows.length, off };
}

/**
 * The headline segments, e.g. `Global · 15 extensions · 3 off · 1 missing`.
 * A narrowed model names the extension instead of counting.
 */
export function summarySegments(model: PanelModel, scope: PanelScope, options: SummaryOptions = {}): SummarySegment[] {
	const counts = panelCounts(model);
	const forms = options.noun ?? EXTENSION_NOUN;
	const segments: SummarySegment[] = [{ text: scope === "global" ? "Global" : "Project", color: "accent" }];
	if (options.filter !== undefined) {
		segments.push({ text: `${options.filter} only`, color: "meta" });
	} else {
		const noun = options.compact ? forms.compact : counts.rows === 1 ? forms.one : forms.many;
		segments.push({ text: `${counts.rows} ${noun}`, color: "meta" });
		if (counts.off > 0) segments.push({ text: `${counts.off} off`, color: "meta" });
	}
	return segments;
}

/** The sections left to right, as the bar reads them. */
export const SECTION_ORDER: readonly PanelSection[] = ["extensions", "skills", "settings"];

/** One section's name in the bar. */
const SECTION_LABELS: Record<PanelSection, string> = {
	extensions: "Extensions",
	skills: "Skills",
	settings: "Settings",
};

/** One section's name, as the tab row prints it. */
export function sectionLabel(section: PanelSection): string {
	return SECTION_LABELS[section];
}

/**
 * The header's attention line: how many rows are switched off, then how many
 * changes a reload would apply. `all clear` is said out loud rather than left
 * blank, so the header never reads as "nothing loaded".
 */
export function attentionSegments(counts: PanelCounts, pending: number): SummarySegment[] {
	const segments: SummarySegment[] = [];
	// One fact per side: what the catalogue holds, then what waits to be applied.
	if (counts.off > 0) segments.push({ text: `${counts.off} off`, color: "faint" });
	else segments.push({ text: "all clear", color: "ok" });
	if (pending > 0) segments.push({ text: `${pending} pending`, color: "warn" });
	return segments;
}

/**
 * The Settings headline for non-TUI modes, e.g. `bytefly: Settings · Project · 17 settings`.
 * Text modes name the scope the values were read in, so a print run cannot disagree
 * with the screen a session opens.
 */
export function formatSettingsHeadline(scope: PanelScope, count: number): string {
	return `bytefly: Settings · ${scope === "global" ? "Global" : "Project"} · ${count} settings`;
}

/** The Settings listing for non-TUI modes, one row per line, in screen order. */
export function formatSettingsListing(scope: PanelScope, views: readonly SettingView[]): string {
	const lines = [formatSettingsHeadline(scope, views.length)];
	for (const view of views) lines.push(`  ${sanitizeLine(view.label)}: ${sanitizeLine(view.valueLabel)}`);
	return lines.join("\n");
}

/** The headline as one plain line, e.g. `bytefly: Global · 15 extensions · 1 missing`. */
export function formatHeadline(model: PanelModel, scope: PanelScope, options: PanelTextOptions = {}): string {
	return `bytefly: ${summarySegments(model, scope, options)
		.map((segment) => segment.text)
		.join(" · ")}`;
}

/** A row's glyph and verdict, drawn from its enablement and health axes. */
interface RowBadge {
	/** The status glyph, or `undefined` when the row has nothing to say. */
	glyph?: string;
	/** The role the glyph is painted in. */
	role: TuiRole;
	/** The right-hand word, or `undefined` when the row has no verdict. */
	text?: string;
}

/**
 * The row's badge. Settings is the enablement axis the checkbox already shows,
 * so an off row gets one verdict (`off`) and no health word: the box and the word
 * carry enablement, and the glyph column spends nothing on saying it a third time.
 * A skill's own file supplies its verdict: `not loaded` when Pi refused it,
 * `hidden` when it is reachable only through `/skill:<name>`. The glyph marks what
 * needs attention — a warning — so a row with nothing to report carries no glyph at
 * all, and the column reads as one shape instead of a checkmark that comes and goes.
 */
export function rowBadge(row: PanelRow): RowBadge {
	if (!row.item.enabled) return { role: "faint", text: "off" };
	// A skill's verdict comes from its own file: a file Pi refused is a warning,
	// and one hidden from the model still loads by name.
	if (row.skill?.problem !== undefined) return { glyph: GLYPHS.warn, role: "warn", text: "not loaded" };
	if (row.skill?.modelHidden === true) return { role: "faint", text: "hidden" };
	return { role: "faint" };
}

/**
 * The verdict a row prints: its own word, and `· pending` when a write is waiting.
 *
 * The verdict column measures this rather than `rowBadge(row).text`, so the suffix is
 * part of the measurement instead of something added after it — which is what keeps a
 * column of verdicts lined up once one row has changed.
 */
export function verdictText(row: PanelRow): string {
	const text = rowBadge(row).text;
	if (row.pending !== true) return text ?? "";
	return text === undefined ? "pending" : `${text} · pending`;
}

/** One listing row: `[x] label — summary`, with the suffix only when the row has one. */
export function formatRow(row: PanelRow): string {
	const badge = rowBadge(row);
	const glyph = badge.glyph ? `${badge.glyph} ` : "";
	const verdict = verdictText(row);
	const summary = verdict === "" ? "" : ` — ${verdict}`;
	const checkbox = row.item.enabled ? "[x]" : "[ ]";
	return `  ${checkbox} ${glyph}${row.label}${summary}`;
}

/** The grouped text listing, headline first, for RPC/JSON/print modes. */
export function formatListing(model: PanelModel, scope: PanelScope, options: PanelTextOptions = {}): string {
	const lines = [formatHeadline(model, scope, options)];
	if (model.rows.length === 0) {
		lines.push("", options.emptyLabel ?? "No extensions found.");
		return lines.join("\n");
	}
	for (const group of model.groups) {
		lines.push("", `${group.label} (${group.count})`);
		for (const row of model.rows) {
			if (row.group === group.key) lines.push(formatRow(row));
		}
	}
	return lines.join("\n");
}
