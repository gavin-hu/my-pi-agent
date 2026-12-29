/**
 * Built-in list, command and file outcomes for the tool-block call line.
 *
 * One adapter owns every host text rule the frame reads: `grep`/`find`/`ls` counts
 * from their output (with the host's empty-result spellings), a shell's exit status
 * from its error text, and a shell's truncation/full-output warning from its typed
 * `details`. `details` is read first wherever the host records the fact there; text
 * parsing stays here so no renderer re-derives a host grammar.
 *
 * Value-only: pure over its arguments plus `paint`, so the block recomputes the
 * suffix on every render (a theme change or repaint never double-appends).
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import {
	formatDuration,
	formatSize,
	plural,
	sanitizeLine,
	stripControlChars,
} from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import { asNumber } from "@gavin-hu/pi-bytefly/lib/base/value.ts";
import { SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paint, type TuiRole } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { policyFor } from "./policy.ts";

/** A tool result as the renderer receives it: text or image blocks and optional details. */
export type ResultContent = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

export interface ResultLike {
	content: ResultContent[];
	details: unknown;
}

/** One trailing cell of a call line: its text and the design role it spends. */
export interface OutcomePart {
	text: string;
	role: TuiRole;
}

/** What a list result's call line names beside the call itself. */
export interface ListSummary {
	/** The hits or entries the result returned, ignoring host notices and context rows. */
	count: number;
	/** What one item is called on the call line. */
	noun: string;
}

/** How one list tool counts its returned rows in the host's result text. */
interface ListResultRule {
	count(output: string, listLines: readonly string[]): number;
}

const LIST_RESULT_RULES: Readonly<Record<string, ListResultRule>> = {
	grep: {
		count: (output, lines) => (output === "No matches found" ? 0 : lines.filter((line) => /:\d+: /.test(line)).length),
	},
	find: { count: (output, lines) => (output === "No files found matching pattern" ? 0 : lines.length) },
	ls: { count: (output, lines) => (output === "(empty directory)" ? 0 : lines.length) },
};

/** The count and noun a settled grep/find/ls result puts on its call line. */
export function listSummary(
	toolName: string,
	result: { content: readonly { type: string; text?: string }[] },
): ListSummary | undefined {
	if (!policyFor(toolName).compacted) return undefined;
	const rule = Object.hasOwn(LIST_RESULT_RULES, toolName) ? LIST_RESULT_RULES[toolName] : undefined;
	if (rule === undefined) return undefined;
	const output = plainResultText(result).trim();
	if (output === "") return undefined;
	const lines = output.split("\n");
	// The host appends its notices to the text after a blank line: `[... limit ...]`.
	const blank = lines.findIndex((line) => line.trim() === "");
	const listLines = blank === -1 ? lines : lines.slice(0, blank);
	return { count: rule.count(output, listLines), noun: policyFor(toolName).listNoun ?? "entry" };
}

/** What a settled (or running) shell call's call line names beside the command. */
export interface ShellOutcome {
	/** The exit code, when it is known: 0 on success, parsed from an error's status line. */
	exit?: number;
	/** Whether the call ended in error. */
	failed: boolean;
	/** Milliseconds the call took, when the host recorded a duration. */
	durationMs?: number;
	/** The host's truncation and full-output warnings, already as one-line sentences. */
	warnings: readonly string[];
}

/** What a settled, successful write call wrote. */
export interface WriteOutcome {
	/** Lines the content holds, trailing blank lines trimmed the way the host preview counts. */
	lines: number;
	/** UTF-8 bytes of the content. */
	bytes: number;
}

/** The host `bash`/`powershell` details fields the call line reads. */
interface ShellDetails {
	truncation?: {
		truncated?: unknown;
		truncatedBy?: unknown;
		outputLines?: unknown;
		totalLines?: unknown;
		maxBytes?: unknown;
	};
	fullOutputPath?: unknown;
	fullOutputError?: unknown;
}

/** The host's own default byte cap, used only when a truncation record omits it. */
const HOST_DEFAULT_MAX_BYTES = 50 * 1024;

/** The plain text of a result's text blocks, in order. */
function resultText(result: ResultLike): string {
	return result.content
		.filter((block) => block.type === "text")
		.map((block) => block.text ?? "")
		.join("\n");
}

/** The sanitized plain text used for parsing host outcome facts. */
function plainResultText(result: { content: readonly { type: string; text?: string }[] }): string {
	return result.content
		.filter((block) => block.type === "text")
		.map((block) => stripControlChars(stripTerminalSequences(block.text ?? "")).replace(/\r/g, ""))
		.join("\n");
}

/** A `details` object read as the shell's warning fields. */
function shellDetails(details: unknown): ShellDetails {
	return typeof details === "object" && details !== null ? (details as ShellDetails) : {};
}

/** A finite, non-negative duration, or `undefined`. */
function durationOf(value: number | undefined): number | undefined {
	return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/**
 * The host's appended exit-status line, split from the output before the body is
 * drawn: `\n\nCommand exited with code N` when there was output, or the status
 * alone when there was none.
 */
function splitStatusLine(text: string): { code?: number; rest: string } {
	const only = /^Command exited with code (\d+)\s*$/.exec(text);
	if (only?.[1] !== undefined) return { code: Number(only[1]), rest: "" };
	const appended = /\n\nCommand exited with code (\d+)\s*$/.exec(text);
	if (appended?.[1] !== undefined) return { code: Number(appended[1]), rest: text.slice(0, appended.index) };
	return { rest: text };
}

/**
 * The host's warning sentences, from the same details the host renderer turns
 * into its `[...]` warning row: full-output location first, then truncation.
 */
function shellWarnings(details: ShellDetails): string[] {
	const warnings: string[] = [];
	const path = details.fullOutputPath;
	const saveError = details.fullOutputError;
	if (typeof path === "string" && path !== "") warnings.push(`Full output: ${sanitizeLine(path)}`);
	else if (typeof saveError === "string" && saveError !== "")
		warnings.push(`Could not save the full output: ${sanitizeLine(saveError)}`);
	const truncation = details.truncation;
	if (truncation?.truncated === true) {
		const outputLines = asNumber(truncation.outputLines) ?? 0;
		if (truncation.truncatedBy === "lines") {
			warnings.push(`Truncated: showing ${outputLines} of ${asNumber(truncation.totalLines) ?? outputLines} lines`);
		} else {
			const maxBytes = asNumber(truncation.maxBytes) ?? HOST_DEFAULT_MAX_BYTES;
			warnings.push(`Truncated: ${outputLines} lines shown (${formatSize(maxBytes)} limit)`);
		}
	}
	return warnings;
}

/** The shell call's call-line outcome: exit status and duration once settled, warnings whenever reported. */
export function shellOutcome(
	result: ResultLike,
	status: { isPartial: boolean; isError: boolean; durationMs?: number },
): ShellOutcome {
	const details = shellDetails(result.details);
	const warnings = shellWarnings(details);
	if (status.isPartial) return { failed: false, warnings };
	const durationMs = durationOf(status.durationMs);
	if (!status.isError) {
		return { exit: 0, failed: false, ...(durationMs === undefined ? {} : { durationMs }), warnings };
	}
	const { code } = splitStatusLine(plainResultText(result));
	return {
		...(code === undefined ? {} : { exit: code }),
		failed: true,
		...(durationMs === undefined ? {} : { durationMs }),
		warnings,
	};
}

/** A shell outcome as the call line's ordered cells: exit, duration, warning. */
export function shellOutcomeParts(outcome: ShellOutcome): OutcomePart[] {
	const parts: OutcomePart[] = [];
	if (outcome.exit !== undefined) {
		const bad = outcome.failed || outcome.exit !== 0;
		parts.push({ text: `exit ${outcome.exit}`, role: bad ? "bad" : "meta" });
	} else if (outcome.failed) {
		parts.push({ text: "failed", role: "bad" });
	}
	if (outcome.durationMs !== undefined) parts.push({ text: formatDuration(outcome.durationMs), role: "meta" });
	if (outcome.warnings.length > 0) parts.push({ text: `[${outcome.warnings.join(". ")}]`, role: "warn" });
	return parts;
}

/**
 * The shell result the host renderer should draw: the artifact only.
 *
 * On a settled result the appended exit-status line and the inline truncation
 * footer leave the content, and the warning fields leave `details`, so the host
 * cannot draw the warning row, the footer, or the timer row below the output;
 * the call line carries those facts instead. Partial output is kept as it runs,
 * with only the warning fields cleared so no warning row appears under it.
 */
export function shellResultForBase(result: ResultLike, isPartial: boolean): ResultLike {
	const details = shellDetails(result.details);
	const sourceDetails =
		typeof result.details === "object" && result.details !== null
			? { ...(result.details as Record<string, unknown>) }
			: {};
	delete sourceDetails.truncation;
	delete sourceDetails.fullOutputPath;
	delete sourceDetails.fullOutputError;
	const cleanDetails = Object.keys(sourceDetails).length > 0 ? sourceDetails : undefined;

	let text = resultText(result);
	if (!isPartial) {
		text = splitStatusLine(text).rest;
		text = stripInlineFooter(text, details);
	}
	const rest = result.content.filter((block) => block.type !== "text");
	const content: ResultContent[] = [...(text === "" ? [] : [{ type: "text" as const, text }]), ...rest];
	return { content, details: cleanDetails };
}

/** The host's rule for its inline truncation footer in the output text. */
function stripInlineFooter(text: string, details: ShellDetails): string {
	const truncation = details.truncation;
	const marker =
		typeof details.fullOutputPath === "string" && details.fullOutputPath !== ""
			? details.fullOutputPath
			: typeof details.fullOutputError === "string" && details.fullOutputError !== ""
				? details.fullOutputError
				: undefined;
	if (truncation?.truncated !== true || marker === undefined) return text;
	const trimmed = text.trim();
	if (!trimmed.endsWith("]")) return text;
	const footerStart = trimmed.lastIndexOf("\n\n[");
	if (footerStart === -1 || !trimmed.slice(footerStart).includes(marker)) return text;
	return trimmed.slice(0, footerStart).trimEnd();
}

/** A write call's success summary from its arguments, or `undefined` while running or failed. */
export function writeOutcome(
	args: unknown,
	status: { isPartial: boolean; isError: boolean },
): WriteOutcome | undefined {
	if (status.isPartial || status.isError) return undefined;
	const content = (args as { content?: unknown } | undefined)?.content;
	if (typeof content !== "string") return undefined;
	const lines = content.split("\n");
	let end = lines.length;
	while (end > 0 && lines[end - 1] === "") end--;
	return { lines: end, bytes: new TextEncoder().encode(content).length };
}

/** A write outcome as the call line's cells: lines, then bytes. */
export function writeOutcomeParts(outcome: WriteOutcome | undefined): OutcomePart[] {
	if (outcome === undefined) return [];
	return [
		{ text: plural(outcome.lines, "line"), role: "meta" },
		{ text: formatSize(outcome.bytes), role: "meta" },
	];
}

/** Join outcome parts into a call-line suffix, each cell after one ` · ` separator. */
export function outcomeSuffix(theme: Theme, parts: readonly OutcomePart[]): string {
	return parts
		.filter((part) => part.text !== "")
		.map((part) => `${paint(theme, "meta", SEPARATORS.item)}${paint(theme, part.role, part.text)}`)
		.join("");
}
