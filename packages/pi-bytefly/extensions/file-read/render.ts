/**
 * Transcript rendering for the `read_doc` tool.
 *
 * Theme-aware formatting only: the tool definitions in `tool.ts` wire these to
 * `renderCall` / `renderResult`. The call line carries the path (body colour,
 * `~`-shortened, with an absolute path OSC-8 linked when the terminal supports it); the result line
 * leads with the format and the exact character range, so the path is never
 * repeated. The expanded view appends the full sanitized extracted text. Every
 * field is sanitized before a theme colour is applied.
 */

import { homedir } from "node:os";
import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { getCapabilities, hyperlink } from "@earendil-works/pi-tui";
import { displayPath, formatTokens, sanitizeLine, stripControlChars } from "@gavin-hu/pi-bytefly/lib/base/text.ts";

import { expandHint, SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import {
	rejectionLine,
	streamingCallText,
	textRows,
	toolCallTitle,
	type WidthLine,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { summarizeRead } from "./paging.ts";
import type { ReadArgs, ReadResult } from "./schema.ts";

/** Render the argument path: body colour, spelled short, with an absolute path OSC-8 linked when supported. */
export function renderReadPath(rawPath: string | undefined, theme: Theme, cwd: string, argsComplete = true): string {
	if (!argsComplete && (rawPath === undefined || (typeof rawPath === "string" && rawPath.trim() === ""))) return "";
	if (typeof rawPath !== "string") return paint(theme, "bad", "[invalid arg]");
	const value = sanitizeLine(rawPath);
	if (!value) return paint(theme, "toolOutput", "…");
	const styled = paint(theme, "label", displayPath(value, cwd, homedir()));
	// A relative path resolves against the executor's effective root, which the renderer does
	// not know in a worktree session; only an absolute path has an unambiguous link target.
	if (!getCapabilities().hyperlinks || !isAbsolute(value)) return styled;
	return hyperlink(styled, pathToFileURL(value).href);
}

/** The extracted text as sanitized rows, tabs expanded and trailing blanks trimmed. */
function bodyRows(text: string): string[] {
	const clean = stripControlChars(text).replace(/\t/g, "   ");
	const lines = clean.split("\n");
	let end = lines.length;
	while (end > 0 && lines[end - 1] === "") end--;
	return lines.slice(0, end);
}

/** A result shape broad enough for both a test double and the host. */
export interface ReadRenderResult {
	content: ReadonlyArray<{ type: string; text?: string }>;
	details?: unknown;
	isError?: boolean;
}

/** Options the host passes to `renderResult`. */
export interface ReadRenderOptions {
	expanded: boolean;
	isPartial: boolean;
	/** Pre-painted elapsed suffix shown while reading. */
	progress?: string;
}

/** The call line: `read_doc <path> (from N, max M)`. */
export function formatReadCall(
	tool: string,
	args: ReadArgs,
	theme: Theme,
	context: { cwd: string; argsComplete?: boolean },
): string {
	const { path, startIndex, maxChars } = args;
	const complete = context.argsComplete ?? true;
	const title = toolCallTitle(theme, complete || path !== undefined ? `${tool} ` : tool);
	let text = title + renderReadPath(path, theme, context.cwd, complete);
	const options: string[] = [];
	if (typeof startIndex === "number" && startIndex > 0) options.push(`from ${formatTokens(startIndex)}`);
	if (typeof maxChars === "number") options.push(`max ${formatTokens(maxChars)}`);
	if (options.length > 0) text += paint(theme, "faint", ` (${options.join(", ")})`);
	return streamingCallText(theme, text, complete);
}

/**
 * The result: a format + range summary, an expand hint when collapsed, and, when
 * expanded, the whole sanitized extracted text. Prose rows wrap; the summary row
 * clips with a priced cut.
 */
export function formatReadResult(
	result: ReadRenderResult,
	options: ReadRenderOptions,
	theme: Theme,
): readonly WidthLine[] {
	if (options.isPartial) {
		return [{ text: paint(theme, "warn", "Reading...") + (options.progress ?? "") }];
	}

	const isError = result.isError ?? false;
	const details = result.details as ReadResult | undefined;

	if (!details || isError) {
		return textRows(rejectionLine(theme, { content: result.content, isError }, options.expanded));
	}

	const summary = summarizeRead(details);
	const sep = paint(theme, "faint", SEPARATORS.item);
	let head = paint(theme, "meta", summary.format) + sep + paint(theme, "toolOutput", summary.detail);
	if (summary.note) head += paint(theme, summary.truncated ? "accent" : "faint", SEPARATORS.item + summary.note);

	if (details.text.length > 0 && options.expanded) {
		const rows = bodyRows(details.text);
		const lines: WidthLine[] = [
			{ text: head },
			// Blank line before the body, matching the built-ins' header/output gap.
			{ text: "" },
			...rows.map((line) => ({ text: paint(theme, "toolOutput", line), fold: "wrap" as const })),
		];
		return lines;
	}

	if (details.text.length > 0 && !options.expanded) {
		const hint = expandHint(theme);
		if (hint) head += paint(theme, "meta", SEPARATORS.item) + hint;
	}
	return [{ text: head }];
}
