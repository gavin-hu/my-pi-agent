/**
 * What the screen shows, derived from the session's sources: the body height it
 * shares, the attention in the header, and the source shape they read.
 *
 * One module because these are one question — "what is on this screen, and what
 * does it add up to" — and because the component should be left with the state it
 * mutates and the keys it reads, not the arithmetic over it.
 *
 * Pure: the source is handed in, no host is touched, and nothing is cached.
 */

import type { PendingWrite } from "../../settings/pending.ts";
import type { SettingsSurface } from "../../settings/runtime.ts";
import type { WriteScope } from "../../settings/store.ts";
import type { SummarySegment } from "../format.ts";
import type { PanelFilter } from "../filter.ts";
import { settingEntries, settingPairs } from "./entries.ts";

/** Everything the screen derives its content from. */
export interface ViewSource {
	/** The active write layer the screen edits in. */
	scope: WriteScope;
	/** The settings surface, for its rows. */
	settings: SettingsSurface;
	/** What the reader narrowed the rows to. */
	filter: PanelFilter;
	/** The writes waiting for a reload, so a row can say it is one of them. */
	pending: readonly PendingWrite[];
}

/**
 * The Settings body's entry count, group headings included, unfiltered. The body
 * pads to it, so filtering does not resize the dock.
 */
export function tallestBody(source: ViewSource): number {
	const pairs = settingPairs(source.settings.views("global"), source.settings.views("project"));
	return Math.max(1, settingEntries(pairs).length);
}

/** The header's attention: how many changes a reload would apply, and nothing else. */
export function attentionFor(source: ViewSource): SummarySegment[] {
	const pending = source.pending.length;
	return pending > 0 ? [{ text: `${pending} pending`, color: "warn" }] : [];
}
