/**
 * Non-TUI text for the settings center.
 *
 * Every mode other than `tui` gets the same facts the screen shows, as plain text:
 * a headline with the scope and the count, then one `Label: Value` row per setting,
 * in screen order. Nothing here touches the host, and every string read from a
 * settings file is sanitized before it is printed.
 */

import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { TuiRole } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import type { SettingView } from "../settings/catalogue.ts";

/** The settings scope the screen shows. */
export type PanelScope = "global" | "project";

/** One segment of the header's attention, with its design role for the TUI. */
export interface SummarySegment {
	text: string;
	color: TuiRole;
}

/**
 * The Settings headline for non-TUI modes, e.g. `bytefly: Settings · Project · 14 settings`.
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
