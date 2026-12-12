/**
 * Pure formatting helpers shared by the transcript renderers.
 *
 * The usage line keeps tokens, turns, model, and context — the facts the child
 * reported — and never money: a price needs a currency and a tariff, which the
 * bytefly footer owns for the whole session. See `usageLine` / `totalUsageLine`.
 */

import { stripTerminalSequences, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { formatTokens, sanitizeLine, shortenPath } from "@gavin-hu/pi-bytefly/lib/base/text.ts";

import { SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paint, type TuiRole } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { USAGE_COUNTERS, zeroUsage } from "@gavin-hu/pi-bytefly/lib/host/usage.ts";
import type { UsageSource, UsageStats } from "./types.ts";

/** `2 turns` / `1 turn`, or "" when no turn was counted. */
function turnPart(turns: number | undefined): string {
	if (!turns) return "";
	return `${turns} turn${turns > 1 ? "s" : ""}`;
}

/** A prefix and a compact count, or "" when the counter is zero. */
function tokenPart(prefix: string, count: number | undefined): string {
	return count ? `${prefix}${formatTokens(count)}` : "";
}

/** `ctx 18.2k`, or "" when no context was reported. */
function contextPart(tokens: number | undefined): string {
	const count = tokens ?? 0;
	return count > 0 ? `ctx ${formatTokens(count)}` : "";
}

/**
 * The usage row, in words: the model the child ran, then the turns and the counters it reported.
 *
 * The model leads because the row is dropped from its end when the columns run out (`cells`, in the
 * footer), and the model is the one fact here that no other row of the block carries — a counter is a
 * ratio of an already-named run. So the cache counters give way first, and the block never draws a
 * trail of dots in place of the name it ran.
 *
 * The letters and arrows this used to print (`↑ ↓ R W ctx:`) made a row of jargon out of the one
 * line a reader scans, and two of those marks mean something else in the vocabulary — `↑` is the
 * update mark, `↓` the hint mark. A word costs what the separator already spends and needs no gloss.
 */
export function formatUsageStats(usage: Partial<UsageStats>, model?: string): string {
	return [
		model === undefined ? "" : sanitizeLine(model),
		turnPart(usage.turns),
		tokenPart("in ", usage.input),
		tokenPart("out ", usage.output),
		tokenPart("cached ", usage.cacheRead),
		tokenPart("written ", usage.cacheWrite),
		contextPart(usage.contextTokens),
	]
		.filter(Boolean)
		.join(SEPARATORS.item);
}

/** Sum usage across results, for the chain/parallel totals line. */
export function aggregateUsage(results: readonly { usage: UsageStats }[]): Partial<UsageStats> {
	const counters = zeroUsage();
	let turns = 0;
	for (const { usage } of results) {
		for (const counter of USAGE_COUNTERS) counters[counter] += usage[counter];
		turns += usage.turns;
	}
	return { ...counters, turns };
}

/** "2 tool errors", "1 tool error", or "" when the run hit none. */
function toolErrorsLabel(count: number | undefined): string {
	if (!count) return "";
	return `${count} tool error${count > 1 ? "s" : ""}`;
}

/**
 * The one model every result ran, or undefined when they differ.
 *
 * A total may name a model only when the name is true of all of it: a batch whose
 * tasks pinned different models gets no label rather than one task's.
 */
function sharedModel(sources: readonly UsageSource[]): string | undefined {
	const models = new Set(sources.map((source) => source.model).filter((model): model is string => Boolean(model)));
	return models.size === 1 ? [...models][0] : undefined;
}

/** One result's usage row, with its tool-error count when it hit any. */
export function usageLine(source: UsageSource): string {
	return [formatUsageStats(source.usage, source.model), toolErrorsLabel(source.toolErrors)]
		.filter(Boolean)
		.join(SEPARATORS.item);
}

/**
 * The `Total:` line for a multi run: summed counters, the shared model when there
 * is one, and summed tool errors. A total carries no `ctx:` — every child has its
 * own context window, so a sum of them would mean nothing.
 */
export function totalUsageLine(sources: readonly UsageSource[]): string {
	const usage = formatUsageStats(aggregateUsage(sources), sharedModel(sources));
	const errors = sources.reduce((sum, source) => sum + (source.toolErrors ?? 0), 0);
	const line = [usage, toolErrorsLabel(errors)].filter(Boolean).join(SEPARATORS.item);
	return line ? `Total: ${line}` : "";
}

/** Display-width-aware truncation with a trailing ellipsis (keeps wide chars/surrogates intact). */
export function clip(value: string, max: number): string {
	// `truncateToWidth` emits ANSI resets; strip them since we colorize afterwards.
	return visibleWidth(value) > max ? stripTerminalSequences(truncateToWidth(value, max, "…")) : value;
}

const PATH_ELLIPSIS = "…/";

/** Clip a path, keeping its basename so the file stays identifiable. */
export function clipPath(value: string, max: number): string {
	if (visibleWidth(value) <= max) return value;
	const separator = Math.max(value.lastIndexOf("/"), value.lastIndexOf("\\"));
	const base = separator >= 0 ? value.slice(separator + 1) : value;
	const headWidth = max - visibleWidth(base) - visibleWidth(PATH_ELLIPSIS);
	if (headWidth <= 0) return clip(value, max);
	const head = stripTerminalSequences(truncateToWidth(value.slice(0, separator + 1), headWidth, ""));
	return `${head}${PATH_ELLIPSIS}${base}`;
}

/** The columns one cell keeps when a row is too narrow to give it its share; never zero. */
const MIN_CELL = 8;

/** Split a row's remaining columns between two cells: the second keeps `weight`, the first the rest. */
function share(room: number, weight: number): [number, number] {
	const second = Math.max(MIN_CELL, Math.floor(room * weight));
	return [Math.max(MIN_CELL, room - second), second];
}

/**
 * A compact, built-in-tool-style one-liner for a subagent tool call, fitted to `columns`.
 *
 * The row is built before the terminal's width is known, so the budget comes from the caller: the
 * block passes what its own width leaves. A constant here was the reason a `grep` row stopped
 * twenty columns short of a wide block and then overflowed a narrow one.
 *
 * Where a row carries two cells — a pattern and a path — they share the columns left after both
 * prefixes, the second taking the larger share, and `clipPath` keeps the path's basename: a path
 * that still names its file is worth more than a longer pattern.
 */
export function formatToolCall(toolName: string, args: Record<string, unknown>, theme: Theme, columns: number): string {
	const fg = (role: TuiRole, text: string) => paint(theme, role, text);
	// Defensive: a malformed tool-call part can carry a null/undefined `arguments`.
	const a = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
	const room = Math.max(MIN_CELL, Math.floor(columns));
	/** What one cell keeps, once the prefixes before it have their columns. */
	const fit = (spent: number) => Math.max(MIN_CELL, room - spent);

	switch (toolName) {
		case "bash":
			return fg("meta", "$ ") + fg("toolOutput", clip(sanitizeLine(String(a.command ?? "…")), fit(2)));
		case "read": {
			// Model-authored arguments: a string offset is not a line number, and rendering
			// `start + limit - 1` on a string concatenates it into a range that never existed.
			const offset = typeof a.offset === "number" ? a.offset : undefined;
			const limit = typeof a.limit === "number" ? a.limit : undefined;
			const start = offset ?? 1;
			const range =
				offset !== undefined || limit !== undefined
					? `:${start}${limit !== undefined ? `-${start + limit - 1}` : ""}`
					: "";
			const rawPath = clipPath(
				shortenPath(sanitizeLine(String(a.file_path ?? a.path ?? "…"))),
				fit(5 + visibleWidth(range)),
			);
			return fg("meta", "read ") + fg("accent", rawPath) + (range ? fg("warn", range) : "");
		}
		case "write": {
			const lines = String(a.content ?? "").split("\n").length;
			const suffix = lines > 1 ? ` (${lines} lines)` : "";
			const rawPath = clipPath(
				shortenPath(sanitizeLine(String(a.file_path ?? a.path ?? "…"))),
				fit(6 + visibleWidth(suffix)),
			);
			return fg("meta", "write ") + fg("accent", rawPath) + (suffix ? fg("faint", suffix) : "");
		}
		case "edit":
			return (
				fg("meta", "edit ") +
				fg("accent", clipPath(shortenPath(sanitizeLine(String(a.file_path ?? a.path ?? "…"))), fit(12))) +
				fg("faint", " (diff)")
			);
		case "ls":
			return fg("meta", "ls ") + fg("accent", clipPath(shortenPath(sanitizeLine(String(a.path ?? "."))), fit(3)));
		case "find": {
			const [patternRoom, pathRoom] = share(fit(9), 0.45);
			return (
				fg("meta", "find ") +
				fg("accent", clip(sanitizeLine(String(a.pattern ?? "*")), patternRoom)) +
				fg("faint", ` in ${clipPath(shortenPath(sanitizeLine(String(a.path ?? "."))), pathRoom)}`)
			);
		}
		case "grep": {
			const [patternRoom, pathRoom] = share(fit(11), 0.45);
			return (
				fg("meta", "grep ") +
				fg("accent", `/${clip(sanitizeLine(String(a.pattern ?? "")), patternRoom)}/`) +
				fg("faint", ` in ${clipPath(shortenPath(sanitizeLine(String(a.path ?? "."))), pathRoom)}`)
			);
		}
		default: {
			const name = sanitizeLine(toolName);
			const text = clip(JSON.stringify(a), fit(visibleWidth(name) + 1));
			return fg("accent", name) + fg("faint", ` ${text}`);
		}
	}
}
