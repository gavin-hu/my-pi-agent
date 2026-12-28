/**
 * Transcript rendering for the `git` tool.
 *
 * The call line is the verb and the operands the caller typed; the result is its
 * moved-ref badges and the capped stdout, with failures routed through the shared
 * error row. Untrusted output is sanitized line by line before any theme colour is
 * applied.
 */

import type { AgentToolResult } from "@earendil-works/pi-agent-core";
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import {
	clipText,
	sanitizeLine,
	sanitizeUntrustedLine,
	sanitizeUntrustedText,
} from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { elapsedSuffix, syncElapsedTimer } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool-clock.ts";
import {
	callLine,
	detailsOrLine,
	moreHint,
	reuseLines,
	reuseText,
	toolDetails,
	type WidthLine,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import type { GitArgs, GitDetails } from "./schema.ts";

/** Output rows shown before the rest fold behind the expand hint. */
const COLLAPSED_OUTPUT_ROWS = 12;

export interface GitRenderContext {
	lastComponent?: unknown;
	argsComplete?: boolean;
}

/** The operands worth naming after the verb: the ref/path/message a call typed. */
function operands(args: Partial<GitArgs>): string[] {
	const parts: string[] = [];
	if (typeof args.message === "string" && args.message.trim() !== "") {
		parts.push(JSON.stringify(clipText(sanitizeLine(args.message), 60)));
	}
	if (typeof args.ref === "string" && args.ref !== "") parts.push(sanitizeUntrustedLine(args.ref));
	if (typeof args.other === "string" && args.other !== "") parts.push(sanitizeUntrustedLine(args.other));
	if (typeof args.path === "string" && args.path !== "") parts.push(sanitizeUntrustedLine(args.path));
	if (Array.isArray(args.paths) && args.paths.length > 0) {
		const paths = args.paths.filter((path): path is string => typeof path === "string" && path !== "");
		if (paths.length > 0) parts.push(sanitizeUntrustedLine(paths.join(" ")));
	}
	if (typeof args.expectedHead === "string" && args.expectedHead !== "") {
		parts.push(`expectedHead ${sanitizeUntrustedLine(args.expectedHead)}`);
	}
	if (typeof args.expectedRemote === "string" && args.expectedRemote !== "") {
		parts.push(`expectedRemote ${sanitizeUntrustedLine(args.expectedRemote)}`);
	}
	if (typeof args.limit === "number" && Number.isFinite(args.limit)) parts.push(`limit ${args.limit}`);
	if (typeof args.print === "string") parts.push(`print ${sanitizeUntrustedLine(args.print)}`);
	if (args.staged === true) parts.push("staged");
	if (args.amend === true) parts.push("amend");
	if (args.noFf === true) parts.push("noFf");
	if (args.abort === true) parts.push("abort");
	if (args.delete === true) parts.push("delete");
	if (args.stat === true) parts.push("stat");
	if (args.tags === true) parts.push("tags");
	if (args.always === true) parts.push("always");
	if (args.short === true) parts.push("short");
	if (args.recursive === true) parts.push("recursive");
	return parts;
}

/** The call line body: the verb, its operands, and an ellipsis while args stream. */
export function gitCallSubject(args: Partial<GitArgs>, argsComplete = true): string {
	const action = typeof args.action === "string" && args.action.trim() !== "" ? sanitizeUntrustedLine(args.action) : "";
	if (action === "") return "…";
	const subject = [action, ...operands(args)].join(" ");
	return argsComplete ? subject : `${subject} …`;
}

export function renderGitCall(args: Partial<GitArgs>, theme: Theme, context?: GitRenderContext): Component {
	return callLine(theme, context?.lastComponent, "git", gitCallSubject(args, context?.argsComplete ?? true), "middle");
}

/** The success row's badges: the ref facts a write moved, when details carry them. */
function resultBadges(details: GitDetails): string[] {
	const badges: string[] = [];
	if (details.branch !== undefined) badges.push(`branch ${sanitizeUntrustedLine(details.branch)}`);
	if (details.sha !== undefined) badges.push(`commit ${sanitizeUntrustedLine(details.sha.slice(0, 7))}`);
	return badges;
}

export function renderGitResult(
	result: AgentToolResult<unknown>,
	options: { expanded: boolean; isPartial?: boolean },
	theme: Theme,
	context?: {
		lastComponent?: unknown;
		args?: Partial<GitArgs>;
		state: unknown;
		invalidate(): void;
	},
): Component {
	const startedAt = syncElapsedTimer(options.isPartial === true, context);
	if (options.isPartial) {
		const text = reuseText(context?.lastComponent);
		const action = typeof context?.args?.action === "string" ? sanitizeUntrustedLine(context.args.action) : "";
		const elapsed = startedAt === undefined ? "" : elapsedSuffix(theme, Date.now() - startedAt);
		text.setText(paint(theme, "warn", action === "" ? "Running git…" : `Running git ${action}…`) + elapsed);
		return text;
	}
	const outcome = detailsOrLine(theme, result, options.expanded, toolDetails<GitDetails>(result.details));
	if ("line" in outcome) {
		const text = reuseText(context?.lastComponent);
		text.setText(outcome.line);
		return text;
	}
	const details = outcome.details;
	const badges = resultBadges(details);
	const rows = details.output === undefined ? [] : sanitizeUntrustedText(details.output);
	if (rows.length === 0) {
		const line =
			badges.length > 0 ? paint(theme, "meta", badges.join(SEPARATORS.item)) : paint(theme, "faint", "(no output)");
		return reuseLines(context?.lastComponent, [{ text: line }]);
	}
	const lines: WidthLine[] = [];
	if (badges.length > 0) lines.push({ text: paint(theme, "meta", badges.join(SEPARATORS.item)) });
	const shown = options.expanded ? rows : rows.slice(0, COLLAPSED_OUTPUT_ROWS);
	for (const row of shown) lines.push({ text: paint(theme, "toolOutput", row) });
	const hidden = rows.length - shown.length;
	if (hidden > 0) lines.push({ text: moreHint(theme, hidden) });
	return reuseLines(context?.lastComponent, lines);
}
