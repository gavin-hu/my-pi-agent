/**
 * The panel's three places, and the strip that names them.
 *
 * A person opens `/bytefly` to ask three things in this order — which extensions are on
 * (`Extensions`), which skills a session can reach (`Skills`), and what the sixteen
 * preferences are set to (`Settings`) — and the screen shows one of them at a time. The
 * strip rides the summary row the frame already spends, so a place costs no row of its
 * own: it is a cell list, fitted by the same drop the summary uses, so a narrow terminal
 * loses a whole place to `…` rather than clipping one in half.
 *
 * Drop keeps the leading run, so the place on screen can be the one whose cell went off
 * the edge. That is why the title rule carries the place's word as well
 * ({@link panelTitle}), the way `/sessions` settled it (#1353, #1359): the accent says
 * which tab is live, and the rule says it in words.
 *
 * A count is what its place lists, not what a filter left — narrowing one list must not
 * make another place read smaller than the rows it would draw — and the print listing
 * takes its word from here ({@link tabLabel}), so the text modes and the screen cannot
 * spell a place two ways.
 *
 * Value-only: each function takes the source it reads, so the screen owns the place and
 * nothing here remembers one.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { BODY_INDENT, cells } from "../../../lib/surface/tui/fit.ts";
import { SEPARATORS } from "../../../lib/surface/tui/glyphs.ts";
import type { EmptyState } from "../../../lib/surface/tui/rows.ts";
import { paint } from "../../../lib/surface/tui/tokens.ts";
import type { ViewSource } from "./tui/section-view.ts";
import type { PanelSection } from "./types.ts";

/** The places, in the order a reader asks for them. */
export const PANEL_TABS: readonly PanelSection[] = ["extensions", "skills", "settings"];

/** The screen's own name, which the title rule prefixes to the place. */
const PANEL_TITLE = "Bytefly";

/** The word the tab, the title rule, and the print listing share. */
const TAB_LABEL: Readonly<Record<PanelSection, string>> = {
	extensions: "Extensions",
	skills: "Skills",
	settings: "Settings",
};

/** What a place says when it holds no row. The strip already counted it as zero. */
const TAB_EMPTY: Readonly<Record<PanelSection, string>> = {
	extensions: "No extensions found.",
	skills: "No skills found.",
	settings: "No settings found.",
};

/**
 * The door a place's rows come from, said once under its empty line.
 *
 * Settings has none: the catalogue is the sixteen keys and cannot be empty, so its empty
 * line is reachable only through a filter, which names its own way out.
 */
const TAB_DOOR: Readonly<Record<PanelSection, string | undefined>> = {
	extensions: "Run pi config to add one and switch it on.",
	skills: "A skill is a directory holding a SKILL.md.",
	settings: undefined,
};

/** What a narrowed list says, for every place: the filter is the screen's, not a place's. */
const FILTERED: EmptyState = { label: "Nothing matches the filter.", hint: "Esc clears it." };

/** The tab's own word, for the strip, the title rule, and the print listing. */
export function tabLabel(tab: PanelSection): string {
	return TAB_LABEL[tab];
}

/** The title rule: the screen's name, then the place on screen, so the accent is not the only mark. */
export function panelTitle(tab: PanelSection): string {
	return `${PANEL_TITLE} · ${tabLabel(tab)}`;
}

/**
 * How many rows each place holds, before any filter.
 *
 * Reading it unfiltered is the point: a place's count must not shrink while another list
 * is being narrowed, or the strip would answer for the wrong place.
 */
export function tabCounts(source: ViewSource): Record<PanelSection, number> {
	return {
		extensions: source.items("extensions").length,
		skills: source.items("skills").length,
		settings: source.settings.views(source.scope).length,
	};
}

/** The tab `delta` away from `tab`, the ring wrapping at both ends. */
export function nextTab(tab: PanelSection, delta: number): PanelSection {
	const at = PANEL_TABS.indexOf(tab);
	const length = PANEL_TABS.length;
	return PANEL_TABS[(((at + delta) % length) + length) % length] ?? "extensions";
}

/** What an empty place shows: what is missing, and the door its rows come from. */
export function tabEmpty(tab: PanelSection, filtering: boolean): EmptyState {
	if (filtering) return FILTERED;
	const door = TAB_DOOR[tab];
	return door === undefined ? { label: TAB_EMPTY[tab] } : { label: TAB_EMPTY[tab], hint: door };
}

/**
 * The strip: every place with what it lists, the one on screen accented so the row reads
 * as a position rather than three labels.
 *
 * Fitted by the kit's drop mode, so a narrow terminal loses a whole place instead of half
 * a name — and the title rule is what still names the place once its cell has gone.
 */
export function tabStrip(
	theme: Theme,
	width: number,
	active: PanelSection,
	counts: Record<PanelSection, number>,
): string {
	const separator = paint(theme, "faint", SEPARATORS.item);
	const indent = " ".repeat(BODY_INDENT);
	const parts = PANEL_TABS.map((tab, index) => {
		const name = paint(theme, tab === active ? "accent" : "faint", tabLabel(tab));
		const count = paint(theme, "faint", ` ${counts[tab]}`);
		return `${index === 0 ? indent : ""}${name}${count}`;
	});
	return cells(parts, Math.max(1, width), { align: "drop", separator, overflow: paint(theme, "faint", "…") });
}
