/**
 * What the sections show, derived from the session's sources: the counts on the
 * tabs, the one body height they share, the attention in the header, the filter
 * chips, and the merged model the rows are drawn from.
 *
 * One module because these are one question asked five ways — "what is on this
 * screen, and what does it add up to" — and because the component should be left
 * with the state it mutates and the keys it reads, not the arithmetic over it.
 *
 * Pure: the source is handed in, no host is touched, and nothing is cached.
 */

import { isFiltering, rowMatches, type PanelFilter } from "../filter.ts";
import { attentionSegments, panelCounts, type SummarySegment } from "../format.ts";
import { buildPanelModel, buildSkillModel, groupedEntryCount, markPending } from "../join.ts";
import type { PendingWrite } from "../../picker/pending.ts";
import type { ResourceItem, ResourceKind, WriteScope } from "../../picker/types.ts";
import type { SettingsSurface } from "../settings-runtime.ts";
import type { PanelModel, PanelRow, PanelSection, SkillInfo } from "../types.ts";
import { settingEntries } from "./entries.ts";

/** Everything the screen derives its content from. */
export interface ViewSource {
	/** The write scope the settings rows are read in. */
	scope: WriteScope;
	/** The resolved resources of one kind. */
	items(kind: ResourceKind): readonly ResourceItem[];
	/** The settings surface, for its rows. */
	settings: SettingsSurface;
	/** The agent directory the resource groups are labelled from. */
	agentDir: string;
	/** What the reader narrowed the rows to. */
	filter: PanelFilter;
	/** The extension the command narrowed to, if it named one. */
	commandFilter?: string;
	/** The writes waiting for a reload, so a row can say it is one of them. */
	pending: readonly PendingWrite[];
}

/**
 * The merged model for a list section. `filtered` off skips the reader's filter,
 * which is what the header's attention counts need: narrowing the list must not
 * hide a problem.
 */
export function modelFor(
	source: ViewSource,
	kind: ResourceKind,
	skills: () => ReadonlyMap<string, SkillInfo>,
	filtered = true,
): PanelModel {
	const where = filtered && isFiltering(source.filter) ? (row: PanelRow) => rowMatches(row, source.filter) : undefined;
	const model =
		kind === "skills"
			? buildSkillModel({ items: source.items("skills"), index: skills(), agentDir: source.agentDir, where })
			: buildPanelModel({
					items: source.items("extensions"),
					agentDir: source.agentDir,
					filter: source.commandFilter,
					where,
				});
	return markPending(model, source.pending);
}

/**
 * The section sizes the tabs print: the resources each section holds. They count
 * what the section has, not what a filter left, so a tab does not shrink while
 * another section is being narrowed.
 */
export function sectionCounts(source: ViewSource): Record<PanelSection, number> {
	return {
		extensions: source.items("extensions").length,
		skills: source.items("skills").length,
		settings: source.settings.views(source.scope).length,
	};
}

/**
 * The tallest section's entry count, group headings included. All three sections
 * pad their body to it, which is what keeps the dock from resizing when the tabs
 * change. Counted through `groupedEntryCount`, so measuring Skills never reads a
 * `SKILL.md`.
 *
 * Settings counts the scope row too: it is a body row like any other, so a body
 * sized from the catalogue alone would scroll a list that fits.
 */
export function tallestBody(source: ViewSource): number {
	const lists = (["extensions", "skills"] as const).map((kind) =>
		groupedEntryCount(source.items(kind), source.agentDir, kind),
	);
	const settings = settingEntries(source.settings.views(source.scope)).length + 1;
	return Math.max(1, ...lists, settings);
}

/** The header's attention, over every extension rather than the filter. */
export function attentionFor(source: ViewSource): SummarySegment[] {
	return attentionSegments(panelCounts(modelFor(source, "extensions", () => new Map(), false)), source.pending.length);
}

/** The line a section shows in place of its body. */
export function emptyLabelFor(filter: PanelFilter, section: PanelSection): string {
	if (isFiltering(filter)) return "Nothing matches the filter.";
	if (section === "skills") return "No skills found.";
	if (section === "settings") return "No settings found.";
	return "No extensions found.";
}
