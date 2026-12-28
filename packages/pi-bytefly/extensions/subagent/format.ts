/**
 * Pure formatting helpers shared by the transcript renderers.
 *
 * The usage line keeps tokens, turns, model, and context — the facts the child
 * reported — and never money: a price needs a currency and a tariff, which the
 * bytefly footer owns for the whole session. See `usageLine` / `totalUsageLine`.
 */

import { homedir } from "node:os";
import { type Container, stripTerminalSequences, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { Theme } from "@earendil-works/pi-coding-agent";
import {
	formatDuration,
	formatTokens,
	sanitizeLine,
	shortenPath,
	stripControlChars,
} from "@gavin-hu/pi-bytefly/lib/base/text.ts";

import { cells } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import { expandHint, GLYPH_SEQUENCES, GLYPHS, SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { LinesAtWidth, type WidthLine } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { paint, type TuiRole } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { USAGE_COUNTERS, zeroUsage } from "@gavin-hu/pi-bytefly/lib/host/usage.ts";
import { COLLAPSED_ERROR_MAX } from "./schema.ts";
import { isFailedResult } from "./stream.ts";
import type { RunRecord, UsageSource, UsageStats } from "./types.ts";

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

/** Sum usage across results, for a block's totals line. */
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
				shortenPath(sanitizeLine(String(a.file_path ?? a.path ?? "…")), homedir()),
				fit(5 + visibleWidth(range)),
			);
			return fg("meta", "read ") + fg("accent", rawPath) + (range ? fg("warn", range) : "");
		}
		case "write": {
			const lines = String(a.content ?? "").split("\n").length;
			const suffix = lines > 1 ? ` (${lines} lines)` : "";
			const rawPath = clipPath(
				shortenPath(sanitizeLine(String(a.file_path ?? a.path ?? "…")), homedir()),
				fit(6 + visibleWidth(suffix)),
			);
			return fg("meta", "write ") + fg("accent", rawPath) + (suffix ? fg("faint", suffix) : "");
		}
		case "edit":
			return (
				fg("meta", "edit ") +
				fg("accent", clipPath(shortenPath(sanitizeLine(String(a.file_path ?? a.path ?? "…")), homedir()), fit(12))) +
				fg("faint", " (diff)")
			);
		case "ls":
			return (
				fg("meta", "ls ") + fg("accent", clipPath(shortenPath(sanitizeLine(String(a.path ?? ".")), homedir()), fit(3)))
			);
		case "find": {
			const [patternRoom, pathRoom] = share(fit(9), 0.45);
			return (
				fg("meta", "find ") +
				fg("accent", clip(sanitizeLine(String(a.pattern ?? "*")), patternRoom)) +
				fg("faint", ` in ${clipPath(shortenPath(sanitizeLine(String(a.path ?? ".")), homedir()), pathRoom)}`)
			);
		}
		case "grep": {
			const [patternRoom, pathRoom] = share(fit(11), 0.45);
			return (
				fg("meta", "grep ") +
				fg("accent", `/${clip(sanitizeLine(String(a.pattern ?? "")), patternRoom)}/`) +
				fg("faint", ` in ${clipPath(shortenPath(sanitizeLine(String(a.path ?? ".")), homedir()), pathRoom)}`)
			);
		}
		default: {
			const name = sanitizeLine(toolName);
			const text = clip(JSON.stringify(a), fit(visibleWidth(name) + 1));
			return fg("accent", name) + fg("faint", ` ${text}`);
		}
	}
}

/**
 * How one run is drawn: its verdict, its row, its error, and the footer a block ends on.
 *
 * These live here rather than beside the renderer that used them first, because two renderers now
 * read them — a run's own block and the graph's step view — and a view may not import another
 * view. Nothing moved a character: `render.test.ts` and `tool-rows.test.ts` pin every string.
 */

/** A run's state, as the mark column reads it. */
export type ResultStatus = "running" | "aborted" | "failed" | "success";

/** The columns a task note keeps even when the row's other cells are wide. */
const NOTE_FLOOR = 12;

/** Design roles per status; the running glyph is time-based, so it is not a value here. */
const STATUS_ROLE: Record<ResultStatus, TuiRole> = {
	running: "warn",
	aborted: "warn",
	failed: "bad",
	success: "ok",
};

/** Static glyphs for terminal states, from the shared narrow-glyph vocabulary. */
const STATUS_GLYPH: Record<Exclude<ResultStatus, "running">, string> = {
	aborted: GLYPHS.stopped,
	failed: GLYPHS.jobsFailure,
	success: GLYPHS.check,
};

/** Braille frames are narrow and uncoloured, so the running row never shifts; the
 * sequence is the vocabulary's, because a hand-typed copy of ten frames drifts. */
const SPINNER_FRAMES = GLYPH_SEQUENCES.spinner.frames;

/** The glyph for a status; the running glyph advances on the 1s repaint clock. */
function statusGlyph(status: ResultStatus, now: number): string {
	return status === "running" ? SPINNER_FRAMES[Math.floor(now / 1000) % SPINNER_FRAMES.length] : STATUS_GLYPH[status];
}

/** Classify a result. `isPartial` marks a still-streaming single result. */
export function resultStatus(result: RunRecord, isPartial = false): ResultStatus {
	if (isPartial || result.exitCode === -1) return "running";
	if (result.stopReason === "aborted") return "aborted";
	if (isFailedResult(result)) return "failed";
	return "success";
}

/** The verdict glyph in its status role: the one mark a row that owns a process may wear. */
export function statusIcon(status: ResultStatus, theme: Theme, now: number): string {
	return paint(theme, STATUS_ROLE[status], statusGlyph(status, now));
}

/** The message a failed/aborted result should show, falling back to stderr. */
function errorDetail(result: RunRecord, status: ResultStatus, max?: number): string | undefined {
	if (status !== "failed" && status !== "aborted") return undefined;
	const raw = result.errorMessage ?? result.stderrExcerpt;
	const detail = raw.trim() || (status === "failed" ? `Subprocess exited with code ${result.exitCode}.` : "");
	if (!detail) return undefined;
	return max === undefined ? stripControlChars(detail).trim() : clip(sanitizeLine(detail), max);
}

/** A "Error: ..." / "Aborted: ..." block, or undefined when clean. */
export function renderError(result: RunRecord, status: ResultStatus, theme: Theme, max?: number): string | undefined {
	const detail = errorDetail(result, status, max);
	if (!detail) return undefined;
	const label = status === "aborted" ? "Aborted" : "Error";
	return paint(theme, status === "aborted" ? "warn" : "bad", `${label}: ${detail}`);
}

/** Whether the collapsed error/stderr text is truncated, so expanding shows more. */
export function hasClippedError(result: RunRecord, status: ResultStatus): boolean {
	const full = errorDetail(result, status);
	if (!full) return false;
	const clean = sanitizeLine(full);
	return clip(clean, COLLAPSED_ERROR_MAX) !== clean;
}

/** Elapsed time, unless no start time was recorded or the run has not finished. */
function durationSuffix(result: RunRecord, status: ResultStatus, now: number): string {
	if (!result.startedAt) return "";
	const end = result.finishedAt ?? (status === "running" ? now : undefined);
	if (end === undefined) return "";
	return ` ${formatDuration(end - result.startedAt)}`;
}

/**
 * One task's row: the verdict first, then what identifies it, then what it was asked.
 *
 * The note is the only cell without a bound of its own, so it takes what the row has
 * left. A row built to `ROW_BUDGET` cannot wrap, and a row that does not wrap cannot
 * move the mark off its first line — which is the whole reason the mark is first.
 *
 * `index` is a number for a list and a dotted string (`4.11`) for a fan-out's children: a step
 * number always indexes the step list, so a child never takes a step's place.
 */
export function taskRow(
	result: RunRecord,
	theme: Theme,
	now: number,
	width: number,
	index?: number | string,
	isPartial = false,
): string {
	const status = resultStatus(result, isPartial);
	const source = result.agentSource;
	const duration = durationSuffix(result, status, now).trim();
	const cwd = result.cwd ? `in ${sanitizeLine(shortenPath(result.cwd, homedir()))}` : "";
	// One faint tail: when and where, so the note — what the run was asked — keeps their columns.
	const tail = [duration, cwd].filter(Boolean).join(SEPARATORS.item);
	const tailText = tail ? `${SEPARATORS.item}${tail}` : "";
	let row = statusIcon(status, theme, now);
	let spent = 1;
	if (index !== undefined) {
		const number = typeof index === "string" ? index : `${index}.`;
		row += ` ${paint(theme, "meta", number)}`;
		spent += visibleWidth(number) + 1;
	}
	const agent = sanitizeLine(result.agent);
	row += ` ${paint(theme, "label", theme.bold(agent))}`;
	spent += visibleWidth(agent) + 1;
	if (source && source !== "builtin" && source !== "unknown") {
		const tag = `[${sanitizeLine(source)}]`;
		row += ` ${paint(theme, "faint", tag)}`;
		spent += visibleWidth(tag) + 1;
	}
	const room = Math.max(NOTE_FLOOR, width - spent - visibleWidth(tailText) - visibleWidth(SEPARATORS.item));
	const note = clip(sanitizeLine(stripControlChars(result.taskTemplate ?? result.task)), room);
	if (note) row += paint(theme, "label", `${SEPARATORS.item}${note}`);
	if (tailText) row += paint(theme, "faint", tailText);
	return row;
}

/** One faint footnote row: the block opens no blank row for it, since nothing separates a footnote from the row above. */
export function addFaintRow(container: Container, theme: Theme, text: string): void {
	container.addChild(rowBody(paint(theme, "faint", text)));
}

/** A prose row that keeps the role its text already carries: an error stays bad/warn, never faint. */
export function addProseRow(container: Container, text: string): void {
	container.addChild(builtBody(() => [proseLine(text)]));
}

/** The columns a fact needs before it is worth printing at all. */
const FACT_FLOOR = 8;

/**
 * The block's last row: the affordance, when there is more behind the key, then the metrics — the
 * key leads because a narrow clip takes the tail, and the key is the route to what was withheld.
 * Both collapsed views end through here, so the two cannot swap places again, and they share a row
 * because a block does not spend one on a key it can print on another.
 */
export function collapsedFooter(theme: Theme, metrics: string, hinted: boolean, width: number): WidthLine[] {
	const hint = hinted ? expandHint(theme) : "";
	// One row, always: the hint is the block's last line, so the metrics give way to it rather
	// than the two wrapping apart and splitting the affordance across two rows.
	const room = width - (hint ? visibleWidth(hint) + visibleWidth(SEPARATORS.item) : 0);
	const parts: string[] = [];
	if (hint) parts.push(hint);
	// A fact is dropped whole or kept whole: a row cut inside one reads as a bug rather than as a row
	// that had no room. The model is the only fact here that is a name rather than a count, so it is
	// the one a narrow footer spends first — half a slug (`anthropic…`) is a name nobody can use. It
	// goes only when it would leave no room to print a count beside it, so a wide block keeps it.
	if (metrics && room > 0) {
		const facts = metrics.split(SEPARATORS.item);
		const keepsModel = visibleWidth(facts[0] ?? "") + visibleWidth(SEPARATORS.item) + FACT_FLOOR <= room;
		const kept = cells(keepsModel ? facts : facts.slice(1), room, { align: "drop", separator: SEPARATORS.item });
		if (kept) parts.push(paint(theme, "faint", kept));
	}
	return parts.length === 0 ? [] : [rowLine(parts.join(SEPARATORS.item))];
}

/**
 * A row and a paragraph, as the kit's `WidthLine` renders them: a row clips at the width and marks
 * the cut, a paragraph wraps. The block spends its columns in `LinesAtWidth` (the memoized one),
 * so a width-dependence is a builder and never a constant.
 */
export function rowLine(text: string): WidthLine {
	return { text };
}

/** Prose: the words keep, and the line takes another row. */
export function proseLine(text: string): WidthLine {
	return { text, fold: "wrap" };
}

/** A one-line body: a row that is cut at the width it is drawn at, never wrapped. */
export function rowBody(text: string): LinesAtWidth {
	return new LinesAtWidth([rowLine(text)]);
}

/** A body only the width can write: built per width, memoized by the kit. */
export function builtBody(build: (width: number) => readonly WidthLine[]): LinesAtWidth {
	return LinesAtWidth.building(build);
}
