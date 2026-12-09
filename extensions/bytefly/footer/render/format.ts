/**
 * Pure formatting helpers for the status bar.
 *
 * These never touch the terminal; they turn numbers into the short strings the bar shows.
 * Styling happens in `lines.ts`; a path's ladder is `lib/base/text.ts`'s `formatCwd`, because
 * the footer and the rail above the editor draw the same directory in the same three forms.
 */

import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import { stripTerminalSequences, truncateToWidth } from "@earendil-works/pi-tui";
import { gaugeRole } from "../../../../lib/surface/tui/gauge.ts";
import type { TuiRole } from "../../../../lib/surface/tui/tokens.ts";
import { CONFIG } from "../config.ts";
import { CURRENCY_SYMBOLS, DEFAULT_CURRENCY } from "../price/config.ts";
import type { Currency } from "../price/types.ts";

/** Theme tokens for the reasoning-effort indicator. */
export type ThinkingColor =
	| "thinkingOff"
	| "thinkingMinimal"
	| "thinkingLow"
	| "thinkingMedium"
	| "thinkingHigh"
	| "thinkingXhigh"
	| "thinkingMax";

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

const THINKING_TOKENS: Record<ThinkingLevel, ThinkingColor> = {
	off: "thinkingOff",
	minimal: "thinkingMinimal",
	low: "thinkingLow",
	medium: "thinkingMedium",
	high: "thinkingHigh",
	xhigh: "thinkingXhigh",
	max: "thinkingMax",
};

/** Truncate to `max` display columns, counting wide characters correctly. */
export function truncateLabel(label: string, max: number): string {
	return stripTerminalSequences(truncateToWidth(label, max, "…"));
}

/** Theme token for a reasoning-effort level. Mirrors Pi's own mapping; the
 *  `thinkingOff` fallback only guards against an unknown runtime value. */
export function thinkingColor(level: ThinkingLevel): ThinkingColor {
	return THINKING_TOKENS[level] ?? "thinkingOff";
}
