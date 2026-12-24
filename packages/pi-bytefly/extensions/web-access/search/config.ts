/**
 * Configuration for the `web_search` half of web-access.
 *
 * The top-level `config.ts` reads the `web-access` section of `bytefly.json`
 * and hands the `search` object here; this module only validates and clamps it.
 * Everything is clamped so a typo cannot produce a nonsensical request.
 */

import { clampInteger, cleanString } from "@gavin-hu/pi-bytefly/lib/base/value.ts";

export interface WebSearchConfig {
	/** Default number of results (1–MAX_RESULTS). */
	maxResults: number;
	/** Per-request timeout in milliseconds. */
	timeoutMs: number;
	/** Maximum response size in bytes. */
	maxBytes: number;
	/** Minimum spacing between requests in milliseconds. */
	minIntervalMs: number;
	/** Character budget for the model-facing text. */
	maxOutputChars: number;
	/** User-Agent sent with requests. */
	userAgent: string;
}

/** Hard cap on results, mirroring the tool parameter maximum. */
export const MAX_RESULTS = 20;

export const DEFAULT_SEARCH_CONFIG: WebSearchConfig = {
	maxResults: 8,
	timeoutMs: 15_000,
	maxBytes: 5_000_000,
	minIntervalMs: 500,
	maxOutputChars: 12_000,
	userAgent: "my-pi-agent/0.1 (+https://github.com/gavin-hu/my-pi-agent)",
};

/** Validate and clamp a raw config object over the defaults. */
export function normalizeSearchConfig(
	raw: Record<string, unknown> | undefined,
	base: WebSearchConfig = DEFAULT_SEARCH_CONFIG,
): WebSearchConfig {
	if (!raw) return base;

	return {
		maxResults: clampInteger(raw.maxResults, base.maxResults, 1, MAX_RESULTS),
		timeoutMs: clampInteger(raw.timeoutMs, base.timeoutMs, 1_000, 120_000),
		maxBytes: clampInteger(raw.maxBytes, base.maxBytes, 1_024, 50_000_000),
		minIntervalMs: clampInteger(raw.minIntervalMs, base.minIntervalMs, 0, 60_000),
		maxOutputChars: clampInteger(raw.maxOutputChars, base.maxOutputChars, 1_000, 100_000),
		userAgent: cleanString(raw.userAgent, base.userAgent),
	};
}
