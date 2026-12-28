/**
 * Transcript rendering for the `code` tool.
 *
 * One call line names the action and its operand; the result leads with a compact
 * summary of what came back and expands to the capped CodeGraph output. Everything
 * read from the index or the caller's args is sanitized before any theme colour is
 * applied, and errors go through the shared error row.
 */

import type { AgentToolResult } from "@earendil-works/pi-agent-core";
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import { sanitizeUntrustedLine, sanitizeUntrustedText } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { expandHint, SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import {
	callLine,
	detailsOrLine,
	elapsedSuffix,
	moreHint,
	reuseLines,
	reuseText,
	syncElapsedTimer,
	toolDetails,
	type WidthLine,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { CODE_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import type { CodeArgs, CodeDetails } from "./schema.ts";

/** Output rows shown before the rest fold behind an expand hint. */
const COLLAPSED_OUTPUT_ROWS = 12;

export interface CodeRenderContext {
	lastComponent?: unknown;
	args?: Partial<CodeArgs>;
	argsComplete?: boolean;
	state: unknown;
	invalidate: () => void;
}

/** The operand the call line names after the action. */
function operandOf(args: Partial<CodeArgs>): string {
	if (typeof args.query === "string" && args.query.trim() !== "") return sanitizeUntrustedLine(args.query.trim());
	if (typeof args.symbol === "string" && args.symbol.trim() !== "") return sanitizeUntrustedLine(args.symbol.trim());
	if (typeof args.file === "string" && args.file.trim() !== "") return sanitizeUntrustedLine(args.file.trim());
	if (Array.isArray(args.files) && args.files.length > 0) {
		return sanitizeUntrustedLine(args.files.join(" "));
	}
	if (typeof args.pattern === "string" && args.pattern.trim() !== "") return sanitizeUntrustedLine(args.pattern.trim());
	if (typeof args.filter === "string" && args.filter.trim() !== "") return sanitizeUntrustedLine(args.filter.trim());
	return "";
}

/** The call line body: action, its main operand and the useful options. */
export function codeCallSubject(args: Partial<CodeArgs>): string {
	const action = typeof args.action === "string" ? sanitizeUntrustedLine(args.action.trim()) : "";
	if (action === "") return "";
	const parts = [action];
	const operand = operandOf(args);
	if (operand !== "") parts.push(operand);
	if (typeof args.kind === "string" && args.kind.trim() !== "")
		parts.push(`kind ${sanitizeUntrustedLine(args.kind.trim())}`);
	if (typeof args.offset === "number" && Number.isFinite(args.offset)) parts.push(`from ${args.offset}`);
	if (typeof args.limit === "number" && Number.isFinite(args.limit)) parts.push(`limit ${args.limit}`);
	if (typeof args.depth === "number" && Number.isFinite(args.depth)) parts.push(`depth ${args.depth}`);
	if (typeof args.maxFiles === "number" && Number.isFinite(args.maxFiles)) parts.push(`max-files ${args.maxFiles}`);
	return parts.join(" ");
}

export function renderCodeCall(
	args: Partial<CodeArgs>,
	theme: Theme,
	context?: { lastComponent?: unknown; argsComplete?: boolean },
): Component {
	const subject = codeCallSubject(args);
	return callLine(
		theme,
		context?.lastComponent,
		CODE_TOOL,
		subject === "" ? "…" : subject,
		"middle",
		context?.argsComplete ?? true,
	);
}

function countOf(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function lengthOf(value: unknown): number | undefined {
	return Array.isArray(value) ? value.length : undefined;
}

/** The action + target lead and one useful count when the response carries one. */
function summaryOf(details: CodeDetails, args: Partial<CodeArgs> | undefined): { lead: string; facts: string[] } {
	const action = sanitizeUntrustedLine(details.action);
	const operand = operandOf(args ?? {});
	const lead = operand === "" ? action : `${action} ${operand}`;
	const facts: string[] = [];
	const data = details.data as Record<string, unknown> | undefined;
	switch (details.action) {
		case "explore":
		case "node": {
			const lines = details.output === undefined ? 0 : sanitizeUntrustedText(details.output).length;
			if (lines > 0) facts.push(`${lines} lines`);
			break;
		}
		case "search": {
			const count = lengthOf(details.data);
			facts.push(`${count ?? 0} results`);
			break;
		}
		case "files": {
			const count = lengthOf(details.data);
			facts.push(`${count ?? 0} files`);
			break;
		}
		case "affected": {
			const tests = lengthOf(data?.affectedTests);
			facts.push(`${tests ?? 0} tests`);
			break;
		}
		case "cycles": {
			const count = countOf(data?.count) ?? lengthOf(data?.cycles);
			facts.push(`${count ?? 0} cycle groups`);
			break;
		}
		case "status": {
			if (data?.initialized === false) {
				facts.push("not initialized");
			} else {
				const files = countOf(data?.fileCount);
				if (files !== undefined) facts.push(`${files} files`);
				const pending = data?.pendingChanges as Record<string, unknown> | undefined;
				const pendingCount =
					(countOf(pending?.added) ?? 0) + (countOf(pending?.modified) ?? 0) + (countOf(pending?.removed) ?? 0);
				if (pendingCount > 0) facts.push(`${pendingCount} pending`);
				if (data?.worktreeMismatch) facts.push("worktree mismatch");
			}
			break;
		}
		case "callers":
		case "callees": {
			const total = countOf(data?.total);
			if (total !== undefined) facts.push(`${total} ${details.action}`);
			break;
		}
		case "impact": {
			const count = countOf(data?.nodeCount);
			if (count !== undefined) facts.push(`${count} affected`);
			break;
		}
		case "implementations": {
			const definitions = Array.isArray(data?.definitions) ? data.definitions : [];
			const total = definitions.reduce((sum: number, entry) => {
				const row = entry as Record<string, unknown>;
				return sum + (lengthOf(row?.implementations) ?? 0);
			}, 0);
			facts.push(`${total} implementations`);
			break;
		}
	}
	return { lead: sanitizeUntrustedLine(lead), facts };
}

function headerLine(theme: Theme, details: CodeDetails, args: Partial<CodeArgs> | undefined): string {
	const summary = summaryOf(details, args);
	const [first, ...rest] = summary.facts;
	const facts = first === undefined ? "" : ` ${SEPARATORS.item} ${[first, ...rest].join(` ${SEPARATORS.item} `)}`;
	let line = paint(theme, "meta", `${summary.lead}${facts}`);
	if (details.maintenance?.indexed === true) line += paint(theme, "faint", ` ${SEPARATORS.item} indexed`);
	if (details.maintenance?.synced === true) line += paint(theme, "faint", ` ${SEPARATORS.item} synced`);
	return line;
}

interface BodyRow {
	text: string;
	role: "toolOutput" | "warn";
}

/** Sanitized body rows: any maintenance warning first, then the capped output. */
function bodyRows(details: CodeDetails): BodyRow[] {
	const rows: BodyRow[] = [];
	if (details.maintenance?.warning !== undefined && details.maintenance.warning !== "") {
		for (const line of sanitizeUntrustedText(details.maintenance.warning)) {
			rows.push({ text: line, role: "warn" });
		}
	}
	if (details.output !== undefined && details.output !== "") {
		for (const line of sanitizeUntrustedText(details.output)) rows.push({ text: line, role: "toolOutput" });
	}
	return rows;
}

export function renderCodeResult(
	result: AgentToolResult<unknown>,
	options: { expanded: boolean; isPartial?: boolean },
	theme: Theme,
	context?: CodeRenderContext,
): Component {
	const startedAt = syncElapsedTimer(options.isPartial === true, context);
	if (options.isPartial) {
		const text = reuseText(context?.lastComponent);
		const action = typeof context?.args?.action === "string" ? sanitizeUntrustedLine(context.args.action) : "";
		const elapsed = startedAt === undefined ? "" : elapsedSuffix(theme, Date.now() - startedAt);
		text.setText(paint(theme, "warn", action === "" ? "Running code…" : `Running code ${action}…`) + elapsed);
		return text;
	}
	const outcome = detailsOrLine(theme, result, options.expanded, toolDetails<CodeDetails>(result.details));
	if ("line" in outcome) {
		const text = reuseText(context?.lastComponent);
		text.setText(outcome.line);
		return text;
	}
	const details = outcome.details;
	const head = headerLine(theme, details, context?.args);
	const rows = bodyRows(details);
	if (rows.length === 0) {
		return reuseLines(context?.lastComponent, [{ text: head }]);
	}
	if (!options.expanded) {
		return reuseLines(context?.lastComponent, [
			{ text: `${head} ${paint(theme, "faint", SEPARATORS.item)} ${expandHint(theme)}` },
		]);
	}
	const shown = rows.slice(0, COLLAPSED_OUTPUT_ROWS);
	const lines: WidthLine[] = [{ text: head }, { text: "" }];
	for (const row of shown) lines.push({ text: paint(theme, row.role, row.text), fold: "wrap" });
	const hidden = rows.length - shown.length;
	if (hidden > 0) lines.push({ text: moreHint(theme, hidden) });
	return reuseLines(context?.lastComponent, lines);
}
