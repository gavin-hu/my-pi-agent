/**
 * Pure formatting helpers for the status bar.
 *
 * These never touch the terminal; they turn numbers into the short strings the bar shows.
 * Styling happens in `segments.ts`; a path's ladder is `lib/base/path.ts`'s `placeForms`, because one
 * anchor rule now serves every surface that names a directory.
 */

import { stripTerminalSequences, truncateToWidth } from "@earendil-works/pi-tui";
import { gaugeRole } from "@gavin-hu/pi-bytefly/lib/surface/tui/gauge.ts";
import type { TuiRole } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { CONFIG } from "../config.ts";
import { CURRENCY_SYMBOLS, DEFAULT_CURRENCY } from "../price/config.ts";
import type { Currency } from "../price/types.ts";

/**
 * A cost in the configured currency, at its configured precision.
 *
 * A positive amount below one minor unit never renders as zero — it shows
 * `¥<0.01` — so a small cost is never reported as free.
 */
export function formatCost(cost: number, currency: Currency = DEFAULT_CURRENCY): string {
	const { decimals } = currency;
	const symbol = CURRENCY_SYMBOLS[currency.code];
	if (!Number.isFinite(cost) || cost <= 0) return `${symbol}${(0).toFixed(decimals)}`;
	const minimum = 10 ** -decimals;
	if (cost < minimum) return `${symbol}<${minimum.toFixed(decimals)}`;
	return `${symbol}${cost.toFixed(decimals)}`;
}

/** Rounded percentage, or `?` when the value is unknown. */
export function formatPercent(percent: number | null): string {
	return percent === null ? "?" : `${Math.round(percent)}%`;
}

/** The design role a context percentage is drawn in. Neutral until it crosses a threshold. */
export function contextRole(percent: number | null): TuiRole {
	return gaugeRole(percent, CONFIG.thresholds);
}

/** Truncate to `max` display columns, counting wide characters correctly. */
export function truncateLabel(label: string, max: number): string {
	return stripTerminalSequences(truncateToWidth(label, max, "…"));
}
