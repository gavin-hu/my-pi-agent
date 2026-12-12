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
 * ({@link panelTitle}), the way `/mails` settled it (#1353, #1359): the accent says
 * which tab is live, and the rule says it in words.
 *
 * A count is what its place lists, not what a filter left — narrowing one list must not
 * make another place read smaller than the rows it would draw — and the print listing
 * takes its word from the table ({@link panelTitle}), so the text modes and the screen
 * cannot spell a place two ways.
 *
 * Value-only: each function takes the source it reads, so the screen owns the place and
 * nothing here remembers one. The vocabulary that reads the table is
 * `lib/surface/tui/strip.ts`'s.
 */

import type { EmptyState } from "@gavin-hu/pi-bytefly/lib/surface/tui/rows.ts";
import {
	type PlaceTable,
	placeEmpty,
	placeLabel,
	type TabPlace,
	tabPlaces,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/strip.ts";
import type { ViewSource } from "./tui/section-view.ts";
import type { PanelSection } from "./types.ts";

/** The places, in the order a reader asks for them, with the word the tab, the rule and the empty line share. */
export const PANEL_PLACES: PlaceTable<PanelSection> = {
	keys: ["extensions", "skills", "settings"],
	label: {
		extensions: "Extensions",
		skills: "Skills",
		settings: "Settings",
	},
	empty: {
		extensions: "No extensions found.",
		skills: "No skills found.",
		settings: "No settings found.",
	},
};

/** The places, in the order a reader asks for them: the table's ring, which `Tab` turns. */
export const PANEL_TABS = PANEL_PLACES.keys;

/** The screen's own name, which the title rule prefixes to the place. */
const PANEL_TITLE = "Bytefly";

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
	return placeLabel(PANEL_PLACES, tab);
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

/** What an empty place shows: what is missing, and the door its rows come from. */
export function tabEmpty(tab: PanelSection, filtering: boolean): EmptyState {
	if (filtering) return FILTERED;
	const door = TAB_DOOR[tab];
	const label = placeEmpty(PANEL_PLACES, tab);
	return door === undefined ? { label } : { label, hint: door };
}

/**
 * The strip's places: every place with what it lists, in the order a reader asks for them.
 *
 * The counts are deliberately unfiltered — a count is what its place lists, not what a filter left —
 * so narrowing one list cannot make another place read smaller than the rows it would draw. The ink
 * and the fit are the kit's, one place per cell.
 */
export function panelPlaces(counts: Record<PanelSection, number>): TabPlace<PanelSection>[] {
	return tabPlaces(PANEL_PLACES, (tab) => counts[tab]);
}
