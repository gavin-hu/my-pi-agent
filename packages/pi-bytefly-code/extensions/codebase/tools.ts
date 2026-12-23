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
import { pathRef, plural, sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { failedResult, textResult } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import {
	callLine,
	elapsedSuffix,
	messageText,
	overflowHint,
	rejectionLine,
	reuseText,
	startToolProgress,
	syncElapsedTimer,
	toolDetails,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import type { ReviewSession, ReviewStatus } from "./comment/session.ts";
import { wireSide } from "./diff/scope.ts";
import {
	ACTION_FIELDS,
	type ReviewAction,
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

/** One sent comment: the path a reader opens, then what was said about it. */
function commentRow(theme: Theme, comment: NonNullable<ReviewResult["list"]>[number]): string {
	// The wire types `side` as a string; only the two the page knows are a path's side, and
	// anything else is drawn without one rather than guessed at.
	const side = comment.side === "new" || comment.side === "old" ? comment.side : undefined;
	const ref = paint(theme, "meta", pathRef(comment.rel, comment.line, comment.endLine, side));
	return `${ref} ${paint(theme, "toolOutput", sanitizeLine(comment.body))}`;
}

/** What the page is showing, on one row: the counts the status action exists to answer. */
function countsRow(theme: Theme, details: ReviewResult): string {
	const parts = [
		plural(details.files, "file"),
		details.label === "" ? "" : `on ${details.label}`,
		`${plural(details.comments, "comment")} on the page`,
		`${details.sent} sent`,
		`${details.reviewed} reviewed`,
	].filter((part) => part !== "");
	return paint(theme, "meta", parts.join(" · "));
}

/**
 * The rows one action owes.
 *
 * `open` draws the address, because that is what a person acts on; a page whose diff failed draws
 * the reason instead. `comments` draws the comments themselves, capped, because they are the
 * result — a count above them would be the row that restates the rows below it. `close` draws
 * nothing: the call line already said it, and a close with drafts never gets here (the tool
 * refuses).
 */
function resultRows(action: ReviewAction, details: ReviewResult, expanded: boolean, theme: Theme): string[] {
	if (action === "open") {
		if (details.problem !== undefined)
			return [paint(theme, "bad", `no diff to show: ${sanitizeLine(details.problem)}`)];
		return details.url === undefined ? [] : [paint(theme, "toolOutput", sanitizeLine(details.url))];
	}
	if (action === "status") return [countsRow(theme, details)];
	if (action === "comments") {
		const list = details.list ?? [];
		if (list.length === 0) return [paint(theme, "meta", "No comments sent")];
		const rows = list.map((comment) => commentRow(theme, comment));
		if (expanded || rows.length <= COMMENT_ROWS) return rows;
		return [...rows.slice(0, COMMENT_ROWS), overflowHint(theme, rows.length - COMMENT_ROWS)];
	}
	return [];
}

export function registerReviewTool(pi: Pick<ExtensionAPI, "registerTool">, ensure: EnsureSession): void {
	pi.registerTool({
		name: TOOL_NAME,
		label: "Code review",
		description: "Serve a comparison as a review page a person can comment on line by line, then read what they sent.",
		promptSnippet: "Serve a diff as a review page, and read the comments a reviewer sent.",
		promptGuidelines: [
			"Use code_review open when the user wants a branch or uncommitted change reviewed in a browser.",
			"Use code_review comments when a notice said review comments were sent, before changing code for them.",
			"Do not use code_review to read files; it serves a diff, and the read tools read content.",
		],
		parameters: ReviewParams,
		outputSchema: ReviewOutput,
		exposure: "codemode",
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
			const text = reuseText(context.lastComponent);
			const startedAt = syncElapsedTimer(options.isPartial === true, context);
			if (options.isPartial) {
				const elapsed = startedAt === undefined ? "" : elapsedSuffix(theme, Date.now() - startedAt);
				text.setText(paint(theme, "warn", "Working…") + elapsed);
				return text;
			}
			if (result.isError) {
				text.setText(rejectionLine(theme, result, options.expanded));
				return text;
			}
			const details = toolDetails<ReviewResult>(result.details);
			const action = (context.args as ReviewArgs | undefined)?.action;
			// A build that wrote no details: the sentence is the whole record, drawn the way the
			// fallback drew it rather than as an empty block.
			if (details === undefined || action === undefined) {
				text.setText(paint(theme, "toolOutput", sanitizeLine(messageText(result))));
				return text;
			}
			text.setText(resultRows(action, details, options.expanded, theme).join("\n"));
			return text;
		},
	});
}
