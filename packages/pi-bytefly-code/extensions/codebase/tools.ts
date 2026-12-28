/**
 * The `code_review` tool: open a review page, read it, read what was sent, close it.
 *
 * The tool is the model's side of a human's review. It opens the page and prints
 * the address, reports what the page holds, hands back the comments a reviewer
 * sent (the same text the notice carried, with no cap), and closes the page —
 * refusing while comments are still drafts, because the page is the only place
 * they can be sent from.
 */

import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { pathRef, plural, sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { failedResult, textResult } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import { cells, clip, clipLine } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import { SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { elapsedSuffix, startToolProgress, syncElapsedTimer } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool-clock.ts";
import {
	callLine,
	messageText,
	overflowHint,
	rejectionLine,
	reuseBuilding,
	reuseLines,
	toolDetails,
	type WidthLine,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import type { ReviewSession, ReviewStatus } from "./comment/session.ts";
import { wireSide } from "./diff/scope.ts";
import {
	ACTION_FIELDS,
	type ReviewArgs,
	type ReviewResult,
	REVIEW_ACTIONS,
	ReviewOutput,
	ReviewParams,
	TOOL_NAME,
} from "./schema.ts";

/** The loader the extension hands this registerer: one session's page, on demand. */
export type EnsureSession = (ctx?: ExtensionContext) => Promise<ReviewSession>;

/** The details a call answers with, from the page's status. */
function resultOf(status: ReviewStatus, list?: ReviewResult["list"]): ReviewResult {
	return {
		open: status.url !== undefined,
		...(status.preset === undefined ? {} : { scope: status.preset }),
		...(status.scope === undefined ? {} : { from: wireSide(status.scope.from), to: wireSide(status.scope.to) }),
		label: status.label,
		files: status.files,
		comments: status.comments,
		sent: status.sent,
		reviewed: status.reviewed,
		...(status.url === undefined ? {} : { url: status.url }),
		...(status.problem === undefined ? {} : { problem: status.problem }),
		...(list === undefined ? {} : { list }),
	};
}

/** One status as the sentence the transcript shows. */
export function statusLine(status: ReviewStatus): string {
	if (status.url === undefined) {
		return status.sent === 0
			? 'No review page is open — `code_review` action "open" serves one.'
			: `${plural(status.sent, "review comment")} have been sent; no page is open now.`;
	}
	const parts = [
		plural(status.files, "file"),
		status.label === "" ? "" : `on ${status.label}`,
		`${plural(status.comments, "comment")} on the page`,
		`${status.sent} sent this session`,
		`${status.reviewed} reviewed`,
	].filter((part) => part !== "");
	if (status.problem !== undefined) return `${status.url} — no diff to show: ${status.problem}.`;
	return `${status.url} — ${parts.join(", ")}.`;
}

/** How many comment rows a collapsed block draws before the rest folds behind the expand key. */
const COMMENT_ROWS = 3;

/**
 * The word the call line carries: the action, and the comparison only when the caller named one.
 *
 * The page is the result's fact, so the call line says what was asked for and nothing that only
 * the answer knows — the address is drawn when the call returns.
 */
function callBody(args: ReviewArgs | undefined): string {
	const action = args?.action;
	if (action === undefined) return "";
	if (action !== "open") return action;
	if (args?.scope !== undefined) return `open · ${args.scope}`;
	if (args?.from === undefined && args?.to === undefined) return action;
	return `open · ${args.from ?? "base"}..${args.to ?? "HEAD"}`;
}

/** One row per line of a multi-line string, split before the width kit clips it. */
function textRows(text: string): WidthLine[] {
	if (text === "") return [];
	return text.split("\n").map((line) => ({ text: line }));
}

/**
 * One sent comment: the path a reader opens, then what was said about it.
 *
 * Built at the drawn width: the path ref is kept whole and the body gets the rest of the row with
 * a priced cut; a ref too wide for the row takes the middle clip, since its line number is its tail.
 */
function commentRow(theme: Theme, comment: NonNullable<ReviewResult["list"]>[number], width: number): string {
	// The wire types `side` as a string; only the two the page knows are a path's side, and
	// anything else is drawn without one rather than guessed at.
	const side = comment.side === "new" || comment.side === "old" ? comment.side : undefined;
	const ref = paint(theme, "meta", sanitizeLine(pathRef(comment.rel, comment.line, comment.endLine, side)));
	const refWidth = visibleWidth(ref);
	if (refWidth >= width) return clipLine(ref, width, "middle");
	const room = width - refWidth - 1;
	if (room <= 0) return clipLine(ref, width, "middle");
	return `${ref} ${clip(paint(theme, "toolOutput", sanitizeLine(comment.body)), room)}`;
}

/** What the page is showing, on one row: the counts the status action exists to answer. */
function countsRow(theme: Theme, details: ReviewResult, width: number): string {
	const parts = [
		plural(details.files, "file"),
		details.label === "" ? "" : `on ${details.label}`,
		`${plural(details.comments, "comment")} on the page`,
		`${details.sent} sent`,
		`${details.reviewed} reviewed`,
	]
		.filter((part) => part !== "")
		.map((part) => paint(theme, "meta", part));
	return cells(parts, width, { align: "drop", separator: paint(theme, "faint", SEPARATORS.item) });
}

export function registerReviewTool(pi: Pick<ExtensionAPI, "registerTool">, ensure: EnsureSession): void {
	pi.registerTool({
		name: TOOL_NAME,
		label: "Code review",
		description:
			"Serve a comparison on this session's loopback page for line comments, read what the reviewer sent, and close it; drafts block close and the page lives only in this session.",
		promptSnippet: "Open a diff for line-by-line browser comments, and read the reviewer's notes.",
		promptGuidelines: [
			"Use code_review open when the user wants a branch or uncommitted change reviewed in a browser.",
			"Use code_review comments when a notice said review comments were sent, before changing code for them.",
			"Do not use code_review to read files; it serves a diff, and the read tools read content.",
		],
		parameters: ReviewParams,
		outputSchema: ReviewOutput,
		exposure: "deferred",
		// The tool starts a page and opens a tab, so plan mode's read-only policy must keep it
		// behind the normal gate; the page answers on loopback only.
		annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
		// Opening/closing the page and starting its review command mutate shared session state.
		executionMode: "sequential",

		async execute(_toolCallId, params, _signal, onUpdate, ctx) {
			const args = params as ReviewArgs;
			startToolProgress(onUpdate);
			const session = await ensure(ctx);
			/** A refusal: the unchanged state, marked isError, with its reason mirrored in structuredContent. */
			const failed = (message: string, state: ReviewResult) =>
				failedResult(message, state, { ...state, error: message });
			// The one action this tool does not recognize used to fall into `close`, which closed a page
			// nobody asked to close. The host's enum refuses it first, but a codemode caller does not go
			// through the enum, so the fall-through is closed here rather than left to the host.
			const action = REVIEW_ACTIONS.find((candidate) => candidate === args.action);
			if (action === undefined) {
				return failed(
					`review: unknown action "${String(args.action)}"; use ${REVIEW_ACTIONS.join(", ")}.`,
					resultOf(await session.status()),
				);
			}
			// Before any action runs: a refused call has served no page, read no comment and closed
			// nothing, and the status it answers with is what the page actually holds.
			const { strayField } = await import("@gavin-hu/pi-bytefly/lib/host/stray-fields.ts");
			const stray = strayField(action, args, ACTION_FIELDS);
			if (stray !== undefined) return failed(`review: ${stray}`, resultOf(await session.status()));
			if (action === "open") {
				const outcome = await session.open({ scope: args.scope, from: args.from, to: args.to }, ctx);
				const state = await session.status();
				if (outcome.kind === "refused") {
					return failed(`review: ${outcome.reason}`, resultOf(state));
				}
				const text =
					outcome.problem === undefined
						? `Review page: ${outcome.status.url} — ${statusLine(outcome.status)}`
						: `Review page: ${outcome.status.url} — ${outcome.problem}`;
				return textResult(text, resultOf(outcome.status), resultOf(outcome.status));
			}
			if (action === "status") {
				const status = await session.status();
				return textResult(statusLine(status), resultOf(status), resultOf(status));
			}
			if (action === "comments") {
				const sent = session.sent();
				const list = sent.map((comment) => ({
					rel: comment.rel,
					line: comment.line,
					...(comment.endLine === undefined ? {} : { endLine: comment.endLine }),
					side: comment.side,
					body: comment.body,
				}));
				const text =
					sent.length === 0
						? "No review comments have been sent."
						: `Review comments sent (${sent.length}):\n${sent
								.map(
									(comment) => `${pathRef(comment.rel, comment.line, comment.endLine, comment.side)} — ${comment.body}`,
								)
								.join("\n")}`;
				const status = await session.status();
				return textResult(text, { ...resultOf(status, list), comments: sent.length }, resultOf(status, list));
			}
			const status = await session.status();
			if (status.drafts > 0) {
				return failed(
					`review: ${status.drafts} comment${status.drafts === 1 ? " is" : "s are"} still a draft — send ${status.drafts === 1 ? "it" : "them"} from the page before closing.`,
					resultOf(status),
				);
			}
			await session.close();
			const closed = { ...resultOf({ ...status, url: undefined }), open: false };
			return textResult("Review closed.", closed, closed);
		},

		/** The action, and the comparison when one was named; nothing that only the answer knows. */
		renderCall(args, theme, context) {
			const body = context.argsComplete ? callBody(args as ReviewArgs) : "…";
			// `middle`: both ends of a comparison are its identity, so a narrow terminal loses the middle.
			return callLine(theme, context.lastComponent, TOOL_NAME, body, "middle");
		},

		renderResult(result, options, theme, context) {
			const startedAt = syncElapsedTimer(options.isPartial === true, context);
			if (options.isPartial) {
				const elapsed = startedAt === undefined ? "" : elapsedSuffix(theme, Date.now() - startedAt);
				return reuseLines(context.lastComponent, [{ text: paint(theme, "warn", "Working…") + elapsed }]);
			}
			if (result.isError) {
				return reuseLines(context.lastComponent, textRows(rejectionLine(theme, result, options.expanded)));
			}
			const details = toolDetails<ReviewResult>(result.details);
			const action = (context.args as ReviewArgs | undefined)?.action;
			// A build that wrote no details: the sentence is the whole record, drawn the way the
			// fallback drew it rather than as an empty block.
			if (details === undefined || action === undefined) {
				return reuseLines(context.lastComponent, [
					{ text: paint(theme, "toolOutput", sanitizeLine(messageText(result))) },
				]);
			}
			if (action === "open") {
				if (details.problem !== undefined) {
					return reuseLines(context.lastComponent, [
						{ text: paint(theme, "bad", `no diff to show: ${sanitizeLine(details.problem)}`) },
					]);
				}
				return reuseLines(
					context.lastComponent,
					details.url === undefined
						? []
						: [{ text: paint(theme, "toolOutput", sanitizeLine(details.url)), clip: "middle" }],
				);
			}
			if (action === "status") {
				return reuseBuilding(context.lastComponent, (width) => [{ text: countsRow(theme, details, width) }]);
			}
			if (action === "comments") {
				const list = details.list ?? [];
				if (list.length === 0) {
					return reuseLines(context.lastComponent, [{ text: paint(theme, "meta", "No comments sent") }]);
				}
				return reuseBuilding(context.lastComponent, (width) => {
					const shown = options.expanded ? list : list.slice(0, COMMENT_ROWS);
					const rows: WidthLine[] = shown.map((comment) => ({
						text: commentRow(theme, comment, width),
					}));
					const hidden = list.length - shown.length;
					if (hidden > 0) rows.push({ text: overflowHint(theme, hidden) });
					return rows;
				});
			}
			return reuseLines(context.lastComponent, []);
		},
	});
}
