/**
 * Who is on the team, joined with what they hold — the Agents column's data.
 *
 * The snapshot carries two records that only make sense together: the bus's sessions
 * (`view.teammates`) and the rollup's owners (`view.round.owners`). Joining them is the
 * one rule the column needs, and it is here rather than in the painter so a test can ask
 * it directly: the lead pinned first in every state, then the living, the dead, the aged
 * and the unrecorded, each by label.
 *
 * Two decisions worth naming:
 *
 * - **The lead is pinned above the sort**, including when it is `quiet`, `gone`, or has
 *   no record at all. A lead with no bus record still holds the gates, so a column that
 *   let a working peer outrank it would point the reader away from the one row that
 *   answers.
 * - **A label is a name a session asked for.** A plain object inherits `constructor` and
 *   `__proto__`, so an owner labelled one reads as a hit that was never written; every map
 *   here is null-prototype.
 *
 * A label the bus has no record of, holding nothing, is not a row at all: it is history, and this
 * column is about who is here. The one rule the fragment still needs — `labelKey` — is the
 * terminal's, spliced in: the fragment has no import graph, so every body it calls has to be handed
 * over, and the maps it keys by label use this module's key rather than a fourth spelling.
 */

import { fillSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";
import { browserSource } from "./browser-source.ts";

export function rosterJs(rules: { sameWord: string; labelKey: string; unreadable: string }): string {
	return fillSource(rosterTemplate, [
		["__UNREADABLE__", rules.unreadable],
		["__SAME_LABEL__", rules.sameWord],
		["__LABEL_KEY__", rules.labelKey],
	]);
}

const rosterTemplate = browserSource("roster.js");
