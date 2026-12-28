/**
 * Transcript rendering for the `subagent` tool.
 *
 * `renderCall` previews the requested mode before execution; `renderResult` draws a
 * collapsed summary or an expanded, per-result view. Both are pure over the tool
 * arguments and details, so a test calls `.render(width)`; only the running
 * elapsed-time repaint reads the render context.
 *
 * **One row per task, and the result owns it.** Pi draws the call and the result as
 * two components, so each stands alone; naming every task in both is what made this
 * block the tallest in the package, and the call's copy was the one capped at three.
 * The call keeps the shape, the count, and — for a graph — one row of step names; the
 * result owns what ran. A `steps` call names its graph here because the result can only
 * name a step once it has started.
 *
 * The multi view (`collapsedMultiText`, `fillExpandedMulti`) draws a details with no
 * `steps`, which since #1695 only a record written before it can be: two shapes were
 * deleted and their records still replay through this block on `/resume`. It is the
 * reader of that vocabulary, not a shape a call may ask for.
 *
 * The verdict leads the row because a narrow terminal is where a row fails: a wrap
 * takes the tail, so a mark at the end is the first thing lost. The preview is budgeted in rows: one
 * item keeps `PREVIEW_CHARS` and a single task's body `BODY_CHARS`; a multi is a status board, so a
 * task there keeps one row and a failure one clipped line. The usage footnote is one faint row
 * whose expand hint leads it, so a narrow clip cannot take the affordance; `format.ts` owns the text.
 */

import { homedir } from "node:os";
import type { AgentToolResult } from "@earendil-works/pi-agent-core";
import { getMarkdownTheme, type Theme } from "@earendil-works/pi-coding-agent";
import { type Component, Container, Markdown, visibleWidth } from "@earendil-works/pi-tui";
import { sanitizeLine, shortenPath, stripControlChars } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { ARROW, GLYPHS, SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { syncElapsedTimer } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool-clock.ts";
import {
	messageText,
	rejectionLine,
	reuseBuilding,
	reuseCallText,
	reuseText,
	streamingCallText,
	toolCallTitle,
	toolDetails,
	type WidthLine,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import {
	addFaintRow,
	addProseRow,
	builtBody,
	clip,
	collapsedFooter,
	formatToolCall,
	hasClippedError,
	renderError,
	resultStatus,
	rowBody,
	rowLine,
	proseLine,
	statusIcon,
	taskRow,
	totalUsageLine,
	usageLine,
} from "./format.ts";
import { COLLAPSED_ERROR_MAX, COLLAPSED_ITEM_COUNT, COLLAPSED_TEXT_LINES, type SubagentArgs } from "./schema.ts";
import { collapsedStepsText, expandedSteps, hasWorkflowCall, workflowCall } from "./steps.ts";
import { isFailedResult } from "./stream.ts";
import type { RecordItem, RunRecord, SubagentDetails } from "./types.ts";

/** Tasks the collapsed multi view draws; the rest are counted, never drawn. */
const COLLAPSED_RESULT_COUNT = 4;

/** Whether a collapsed result hides items that expanding would reveal. */
function hasExpandableContent(items: RecordItem[], width: number): boolean {
	return (
		previewItems(items, width).hidden > 0 ||
		items.some((item) => item.type === "text" && previewText(item.text, width) !== stripControlChars(item.text))
	);
}

/** The rows under a task row: the failure's message, or the preview of what the run produced. */
function collapsedBody(result: RunRecord, theme: Theme, width: number): WidthLine[] {
	const error = renderError(result, resultStatus(result), theme, COLLAPSED_ERROR_MAX);
	if (error) return [rowLine(error)];
	return previewLines(result.items, theme, width);
}

/** Whether expanding a collapsed result would reveal more than its preview. */
function isExpandable(result: RunRecord, items: RecordItem[], width: number): boolean {
	return hasExpandableContent(items, width) || hasClippedError(result, resultStatus(result));
}

/** One item's text as the preview draws it: its rows' worth of characters, and its lines. */
function previewText(text: string, width: number): string {
	const kept: string[] = [];
	let left = width * COLLAPSED_TEXT_LINES;
	for (const line of stripControlChars(text).split("\n")) {
		if (kept.length >= COLLAPSED_TEXT_LINES || left <= 0) break;
		const drawn = clip(line, left);
		kept.push(drawn);
		left -= visibleWidth(drawn);
	}
	return kept.join("\n");
}

/** What one item costs the body's budget: a text part's preview, or one row for a tool call. */
function itemCost(item: RecordItem, width: number): number {
	return item.type === "text" ? visibleWidth(previewText(item.text, width)) : width;
}

/** The items the collapsed body draws, taken from the tail, and how many it left behind. */
function previewItems(items: RecordItem[], width: number): { shown: RecordItem[]; hidden: number } {
	let start = items.length;
	let left = width * COLLAPSED_TEXT_LINES * 2;
	while (start > 0 && items.length - start < COLLAPSED_ITEM_COUNT) {
		const item = items[start - 1];
		if (!item) break;
		const cost = itemCost(item, width);
		// The first item is kept whatever it costs, so a single huge part is one clipped row rather
		// than a block that opens on nothing.
		if (start < items.length && cost > left) break;
		left -= cost;
		start--;
	}
	return { shown: items.slice(start), hidden: start };
}

/** The preview rows for one task: its tool calls and the tail of what it said. */
function previewLines(items: RecordItem[], theme: Theme, width: number): WidthLine[] {
	const { shown, hidden } = previewItems(items, width);
	const lines: WidthLine[] = [];
	if (hidden > 0) lines.push(rowLine(paint(theme, "meta", `… ${hidden} earlier item${hidden > 1 ? "s" : ""}`)));
	for (const item of shown) {
		if (item.type === "text") lines.push(proseLine(paint(theme, "toolOutput", previewText(item.text, width))));
		else
			lines.push(rowLine(paint(theme, "meta", `${ARROW} `) + formatToolCall(item.name, item.args, theme, width - 2)));
	}
	return lines;
}

/** The call-line context: the session cwd, the streaming state and the slot's previous component. */
export interface SubagentCallContext {
	cwd?: string;
	argsComplete?: boolean;
	lastComponent?: Component;
}

/** The bold title every call line leads with, including its read-only tag. */
function callHeadline(args: StreamedSubagentArgs, theme: Theme): string {
	return toolCallTitle(theme, "subagent ") + (args.readOnly ? paint(theme, "faint", "read-only ") : "");
}

/**
 * The call's arguments as Pi hands them to `renderCall`. While the model streams
 * a call, a field can still be missing, or arrive with a type the schema will
 * later reject, so the call line reads every one defensively and never throws: a
 * throwing renderer makes Pi fall back to its own generic call line.
 */
export type StreamedSubagentArgs = Partial<Record<keyof SubagentArgs, unknown>>;

/** One field of a partially-streamed element, or undefined when it has not arrived. */
function streamedText(element: unknown, key: "agent" | "task" | "cwd"): string | undefined {
	if (typeof element !== "object" || element === null) return undefined;
	const value = (element as Record<string, unknown>)[key];
	return typeof value === "string" ? value : undefined;
}

/** Preview the requested mode and its agents, reusing the slot's component. */
export function renderSubagentCall(
	args: StreamedSubagentArgs | undefined,
	theme: Theme,
	context?: SubagentCallContext,
): Component {
	const streamed = args ?? {};
	// A workflow row is drawn at the width the call is drawn at, so it is a width-built body rather
	// than a string: the graph fits the columns the frame actually gives it.
	if (hasWorkflowCall(streamed)) {
		return reuseBuilding(context?.lastComponent, (width) => workflowCallLines(streamed, theme, context, width));
	}
	const text = reuseCallText(context?.lastComponent);
	text.setText(callText(streamed, theme, context));
	return text;
}

/** The width-built lines of a workflow call: its headline and the rows fitted to the width. */
function workflowCallLines(
	args: StreamedSubagentArgs,
	theme: Theme,
	context: SubagentCallContext | undefined,
	width: number,
): WidthLine[] {
	const workflow = workflowCall(args, theme, width);
	if (!workflow) return [rowLine(callText(args, theme, context))];
	// The counts lead because they are what a narrow call line keeps when the graph row is omitted;
	// the reader takes the call's own arguments, because that is where `steps` lives.
	const headline = streamingCallText(
		theme,
		callHeadline(args, theme) + paint(theme, "label", workflow.label),
		context?.argsComplete,
	);
	return [rowLine(headline), ...workflow.rows.map(rowLine)];
}

/**
 * The call-line string for a single run. Continuation lines carry no indent of
 * their own: the tool-block frame headlines the first line and indents the rest by
 * `BODY_INDENT`.
 */
function callText(
	args: StreamedSubagentArgs,
	theme: Theme,
	context?: { cwd?: string; argsComplete?: boolean },
): string {
	const title = callHeadline(args, theme);
	const cwdNote = (cwd?: unknown) => {
		if (typeof cwd !== "string" || !cwd || cwd === context?.cwd) return "";
		return paint(theme, "faint", `${SEPARATORS.item}in ${sanitizeLine(shortenPath(cwd, homedir()))}`);
	};
	// One run: the agent is what the call asked for, and the task rides the result's row.
	const agentName = sanitizeLine(streamedText(args, "agent") || "…");
	return streamingCallText(
		theme,
		title + paint(theme, "label", agentName) + cwdNote(streamedText(args, "cwd")),
		context?.argsComplete,
	);
}

/** A child's prose as Markdown with the block body's role, matching the collapsed preview. */
function bodyMarkdown(text: string, theme: Theme, mdTheme: ReturnType<typeof getMarkdownTheme>): Markdown {
	return new Markdown(text, 0, 0, mdTheme, { color: (value) => paint(theme, "toolOutput", value) });
}

/**
 * A container whose children are rebuilt only when the result's content key changes; an unchanged
 * repaint keeps the same container and children, and `invalidate()` forces one rebuild for a theme.
 */
class ExpandedBlock extends Container {
	private key: readonly unknown[] | undefined;
	private version = 0;
	private builtVersion = 0;

	override invalidate(): void {
		this.version += 1;
		super.invalidate();
	}

	sync(key: readonly unknown[], build: (container: Container) => void): void {
		const previous = this.key;
		const same =
			previous !== undefined &&
			this.builtVersion === this.version &&
			previous.length === key.length &&
			previous.every((part, at) => part === key[at]);
		if (same) return;
		this.clear();
		build(this);
		this.key = [...key];
		this.builtVersion = this.version;
	}
}

/** Append one result's expanded block: its row, the error, everything the run produced, the usage. */
function addExpandedResult(
	container: Container,
	result: RunRecord,
	theme: Theme,
	mdTheme: ReturnType<typeof getMarkdownTheme>,
	now: number,
	index?: number,
	isPartial = false,
): void {
	const status = resultStatus(result, isPartial);
	// The row and the tool-call rows are written by the width, so the block builds them at the one it
	// is drawn at — a budget chosen for 80 columns is what put the duration on the cutting floor.
	container.addChild(builtBody((width) => [rowLine(taskRow(result, theme, now, width, index, isPartial))]));
	const error = renderError(result, status, theme);
	if (error) addProseRow(container, error);

	const items = result.items;
	const lastItem = items[items.length - 1];
	// The record's final output is clipped separately from the items, so the hoisted block is
	// the longer of the two. Hoist it only when the last part the agent emitted was text;
	// otherwise render the items in order and never surface a stale earlier message.
	const trailingOutput = lastItem?.type === "text" ? result.finalOutput : "";
	const shownItems = trailingOutput ? items.slice(0, -1) : items;
	let renderedOutput = false;
	// One treatment per part: what a child said is Markdown everywhere it is drawn. Rendering the
	// last part as Markdown and the earlier ones as raw text showed one sentence two ways.
	for (const item of shownItems) {
		if (item.type === "toolCall") {
			container.addChild(
				builtBody((width) => [
					rowLine(paint(theme, "meta", `${ARROW} `) + formatToolCall(item.name, item.args, theme, width - 2)),
				]),
			);
			renderedOutput = true;
		} else if (item.text.trim()) {
			container.addChild(bodyMarkdown(stripControlChars(item.text).trim(), theme, mdTheme));
			renderedOutput = true;
		}
	}
	if (trailingOutput.trim()) {
		container.addChild(bodyMarkdown(stripControlChars(trailingOutput).trim(), theme, mdTheme));
		renderedOutput = true;
	}
	if (!renderedOutput) {
		container.addChild(rowBody(paint(theme, "meta", status === "running" ? "(running…)" : "(no output)")));
	}

	// The recovery route for what the record could not keep: shown exactly when something is
	// missing, so the row is an affordance rather than decoration.
	if (result.omittedItems > 0 || result.logTruncated) {
		addFaintRow(
			container,
			theme,
			result.logPath ? `Full log: ${sanitizeLine(shortenPath(result.logPath, homedir()))}` : "Full log unavailable",
		);
	}

	const usage = usageLine(result);
	if (usage) addFaintRow(container, theme, usage);
}

/** The collapsed single result: its row, its preview, and the shared footer. */
function collapsedSingleText(
	result: RunRecord,
	theme: Theme,
	isPartial: boolean,
	now: number,
	width: number,
): WidthLine[] {
	const items = result.items;
	return [
		rowLine(taskRow(result, theme, now, width, undefined, isPartial)),
		...collapsedBody(result, theme, width),
		...collapsedFooter(theme, usageLine(result), isExpandable(result, items, width), width),
	];
}

function summarizeResults(results: RunRecord[]) {
	const statuses = results.map((result) => resultStatus(result));
	return {
		running: statuses.filter((status) => status === "running").length,
		failed: statuses.filter((status) => status === "failed").length,
		aborted: statuses.filter((status) => status === "aborted").length,
		succeeded: statuses.filter((status) => status === "success").length,
	};
}

/**
 * The multi view's summary row: the fraction first, then what went wrong.
 *
 * A cross in `warn` is a failure that did not sink the run; in `bad` it is one that did. The mark
 * says what happened and the role says how much of the run it sank, which is the vocabulary's own
 * split between a glyph and a role. The mode word is not here: the block's headline is one row
 * above, and the noun already carries it.
 */
function rollupRow(details: SubagentDetails, theme: Theme, now: number): string {
	const { running, failed, aborted, succeeded } = summarizeResults(details.results);
	const total = details.total ?? details.results.length;
	const noun = details.mode === "chain" ? "steps" : "tasks";
	const bad = failed + aborted;

	let mark: string;
	if (running > 0) mark = statusIcon("running", theme, now);
	else if (bad > 0) mark = paint(theme, bad === total ? "bad" : "warn", GLYPHS.jobsFailure);
	else mark = paint(theme, "ok", GLYPHS.check);

	let counts = `${succeeded}/${total} ${noun}`;
	if (running > 0) counts += `${SEPARATORS.item}${running} running`;
	const issues: string[] = [];
	if (failed) issues.push(`${failed} failed`);
	if (aborted) issues.push(`${aborted} aborted`);
	if (details.mode === "chain" && running === 0 && details.results.length < total) {
		issues.push(`stopped at step ${details.results.length}`);
	}
	let row = `${mark} ${paint(theme, "label", counts)}`;
	if (issues.length) {
		row += paint(theme, bad === total && bad > 0 ? "bad" : "warn", `${SEPARATORS.item}${issues.join(", ")}`);
	}
	return row;
}

/** The collapsed multi view: the rollup, one row per task, and the shared footer. */
function collapsedMultiText(details: SubagentDetails, theme: Theme, now: number, width: number): WidthLine[] {
	const results = details.results;
	const { running } = summarizeResults(results);
	const hidden = Math.max(0, results.length - COLLAPSED_RESULT_COUNT);
	const shown = results.slice(hidden);
	const lines: WidthLine[] = [rowLine(rollupRow(details, theme, now))];
	if (hidden > 0) {
		// The rows the block does not draw are counted, and a failure among them is named: a run
		// whose verdict is `3 failed` behind the key must not read as a clean tail.
		const earlier = results.slice(0, hidden);
		const failed = earlier.filter((result) => isFailedResult(result) || result.stopReason === "aborted").length;
		const noun = details.mode === "chain" ? "steps" : "tasks";
		const one = hidden === 1 ? noun.slice(0, -1) : noun;
		lines.push(rowLine(paint(theme, "meta", `… ${hidden} earlier ${one}${failed ? ` (${failed} failed)` : ""}`)));
	}
	let expandable = hidden > 0 || running > 0;
	shown.forEach((result, offset) => {
		const items = result.items;
		// A batch is a status board: one row per task, any item enough to offer the key, and a failure's
		// clipped line the only body. `collapsedBody` and its preview belong to the single view.
		if (items.length > 0 || isExpandable(result, items, width)) expandable = true;
		// A run of one is not a list: it draws no `1.` in front of the only task there is.
		lines.push(rowLine(taskRow(result, theme, now, width, results.length > 1 ? hidden + offset + 1 : undefined)));
		const error = renderError(result, resultStatus(result), theme, COLLAPSED_ERROR_MAX);
		if (error) lines.push(rowLine(error));
	});
	return [...lines, ...collapsedFooter(theme, running === 0 ? totalUsageLine(results) : "", expandable, width)];
}

function fillExpandedMulti(container: Container, details: SubagentDetails, theme: Theme, now: number): void {
	const mdTheme = getMarkdownTheme();
	container.addChild(rowBody(rollupRow(details, theme, now)));
	// A run of one is not a list: it draws no `1.` in front of the only task there is.
	const numbered = details.results.length > 1;
	details.results.forEach((result, index) => {
		addExpandedResult(container, result, theme, mdTheme, now, numbered ? index + 1 : undefined);
	});

	const { running } = summarizeResults(details.results);
	if (running === 0) {
		const total = totalUsageLine(details.results);
		if (total) addFaintRow(container, theme, total);
	}
}

/** The subset of Pi's render context the transcript needs. */
interface SubagentRenderContext {
	state: Record<string, unknown>;
	invalidate: () => void;
	lastComponent?: Component;
}

/** Render a subagent result, collapsed or expanded. */
export function renderSubagentResult(
	result: AgentToolResult<unknown>,
	options: { expanded: boolean; isPartial?: boolean; now?: number },
	theme: Theme,
	context?: SubagentRenderContext,
): Component {
	const now = options.now ?? Date.now();
	const details = toolDetails<SubagentDetails>(result.details);
	if (!details || (details.results.length === 0 && details.steps === undefined)) {
		syncElapsedTimer(false, context);
		const text = reuseText(context?.lastComponent);
		if (!details) {
			text.setText(rejectionLine(theme, result, options.expanded));
		} else {
			text.setText(messageText(result) || "(no output)");
		}
		return text;
	}

	// The `-1` sentinel is set while a subprocess is in flight, in every mode.
	syncElapsedTimer(
		details.results.some((entry) => entry.exitCode === -1),
		context,
	);

	const isPartial = options.isPartial ?? false;
	if (options.expanded) {
		const container = context?.lastComponent instanceof ExpandedBlock ? context.lastComponent : new ExpandedBlock();
		const running = isPartial || details.results.some((entry) => entry.exitCode === -1);
		// The clock is content only while something runs: a running row's spinner and duration move with
		// it, a settled block ignores `now` so a repaint rebuilds nothing.
		container.sync([details, theme, isPartial, running ? Math.floor(now / 1000) : 0], (target) => {
			if (details.steps !== undefined) {
				expandedSteps(target, details, theme, now);
			} else if (details.mode === "single") {
				addExpandedResult(target, details.results[0], theme, getMarkdownTheme(), now, undefined, isPartial);
			} else {
				fillExpandedMulti(target, details, theme, now);
			}
		});
		return container;
	}

	const body = reuseBuilding(context?.lastComponent, (width) =>
		details.steps === undefined
			? details.mode === "single"
				? collapsedSingleText(details.results[0], theme, isPartial, now, width)
				: collapsedMultiText(details, theme, now, width)
			: collapsedStepsText(details, theme, now, width),
	);
	return body;
}
