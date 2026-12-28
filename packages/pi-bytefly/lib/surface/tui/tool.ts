/**
 * The shared tool-transcript kit: a call title, the call line a renderer draws
 * with it, the failure line a result shows before its body, the expand hint, and
 * the running timer.
 *
 * Every extension's `renderCall` / `renderResult` used to repeat the same four
 * idioms — a bold `toolTitle`, a raw `result.content[0]`, a hand-built
 * `… more` hint, and a local elapsed format. This module is the one place those
 * live, so a rejection is sanitized everywhere, a long call line clips instead
 * of wrapping into the railed body, and a duration reads the same in every
 * block.
 *
 * Value-only: pure functions, constants, and a component class whose mutable
 * state is the string the caller passes in. The running timer writes only the
 * caller's `context.state`, never a module variable — Pi loads each extension
 * with an isolated module cache, so module state would be one copy per
 * extension.
 */

import type { AgentToolUpdateCallback, Theme } from "@earendil-works/pi-coding-agent";
import { type Component, Text, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { formatDuration, sanitizeLine, stripControlChars } from "../../base/text.ts";
import { asLines, clip, clipLine, type LineClip } from "./fit.ts";
import { expandHint, SEPARATORS } from "./glyphs.ts";
import { RenderCache } from "./render-cache.ts";
import { paint } from "./tokens.ts";

/** The parts of a tool result a renderer reads. */
export interface ToolMessageResult {
	content: ReadonlyArray<{ type: string; text?: string }>;
	isError?: boolean;
}

/** The bold tool name in the toolTitle role, the block's only accent. */
export function toolCallTitle(theme: Theme, name: string): string {
	return paint(theme, "toolTitle", theme.bold(name));
}

/**
 * One call line: the bold tool name, then the subject in the meta role.
 *
 * The subject is flattened to one line here, because a call line is a label: a
 * stored note, a task, or a path carrying a newline cannot wrap it into the body
 * column, where it would read as a result. Pass the clip the subject deserves —
 * `middle` for a path or a URL whose tail is the identity, `end` for prose.
 *
 * A subject drawn in another role (an argument value in `label`, a suffix in
 * `faint`) stays hand-built at its call site; this is the plain headline.
 */
/**
 * A call line while its arguments still stream: what has arrived, then a trailing
 * `…`, or just `…` when nothing has arrived. Complete calls pass through unchanged.
 *
 * `style` wraps the arrived head and leaves the faint marker outside it; callers
 * whose text is already painted omit it. Nothing here is sanitized, so the marker's
 * own escapes survive — sanitize plain text before passing it in.
 */
export function streamingCallText(
	theme: Theme,
	text: string,
	argsComplete: boolean | undefined,
	style: (text: string) => string = (value) => value,
): string {
	if (argsComplete !== false) return style(text);
	const mark = paint(theme, "faint", "…");
	const head = text.trimEnd();
	return head === "" ? mark : `${style(head)} ${mark}`;
}

export function callLine(
	theme: Theme,
	last: unknown,
	name: string,
	subject: string,
	clip: CallClip = "end",
	argsComplete = true,
): ToolCallText {
	const text = reuseCallText(last, "", clip);
	const body = streamingCallText(theme, sanitizeLine(subject), argsComplete, (value) => paint(theme, "meta", value));
	text.setText(toolCallTitle(theme, `${name} `) + body);
	return text;
}

/**
 * A result resolved to its details, or to the one line a failure shows.
 */
export type DetailsOrLine<Details> = { line: string } | { details: Details };

/**
 * Resolve a result to its details, or to the line to show instead.
 *
 * The failure is one branch whether the call carried no details at all (Pi's
 * `{ details: {}, isError: true }` envelope) or the extension reported its own
 * `details.error`, and it goes through `errorLine`: a multi-line message keeps
 * its lines and `Error:` is prefixed exactly once, which a hand-built
 * `paint(theme, "bad", \`Error: ${sanitizeLine(...)}\`)` does not.
 */
export function detailsOrLine<Details extends object>(
	theme: Theme,
	result: ToolMessageResult,
	expanded: boolean,
	details: Details | undefined,
): DetailsOrLine<Details> {
	if (!details) return { line: rejectionLine(theme, result, expanded) };
	// The one property this reads is the extension's own report field; a details
	// block without it (a plan summary, a check report) simply has no failure.
	if ("error" in details && typeof details.error === "string" && details.error !== "") {
		return { line: errorLine(theme, details.error, expanded) };
	}
	return { details };
}

/** How a call line gives up columns when the terminal is narrow. */
export type CallClip = LineClip;

/**
 * A tool call line: the same mutable string as Pi's `Text`, but clipped to the
 * render width instead of wrapped.
 *
 * A call is a label, so it must stay one physical line: a wrap would push the
 * rest of the subject into the body column, where it looks like a result (and,
 * under bytefly's frame, could be railed). `end` preserves the start of prose;
 * `middle` keeps both the head and the tail of a path or URL. It exposes `.text`
 * and `.setText` because bytefly's block resolver rewrites the headline in place.
 *
 * `render` runs on every frame Pi draws, so the clipped lines are memoized on the
 * text and the width, the way Pi's own `Text` does; `setText` and `invalidate`
 * drop them.
 */
export class ToolCallText implements Component {
	text: string;
	readonly clip: CallClip;
	private cachedWidth: number | null = null;
	private cachedText = "";
	private cachedLines: string[] = [];

	constructor(initial = "", clip: CallClip = "end") {
		this.text = initial;
		this.clip = clip;
	}

	setText(text: string): void {
		this.text = text;
		this.cachedWidth = null;
	}

	invalidate(): void {
		this.cachedWidth = null;
	}

	render(width: number): string[] {
		const w = Math.max(1, Math.floor(width));
		if (this.cachedWidth === w && this.cachedText === this.text) return this.cachedLines;
		this.cachedLines = this.text.split("\n").map((line) => clipLine(line, w, this.clip));
		this.cachedWidth = w;
		this.cachedText = this.text;
		return this.cachedLines;
	}
}

/** One line for a {@link LinesAtWidth}: its text, and how it gives up columns. */
export interface WidthLine {
	text: string;
	clip?: LineClip;
	/**
	 * How the line spends a width it does not fit: `clip` (the default) is a row — a label, one
	 * line, the cut marked — and `wrap` is prose, whose words are what the reader came for.
	 */
	fold?: "clip" | "wrap";
}

/** One row per line of a multi-line string, split before the width kit clips or wraps it. */
export function textRows(text: string, fold?: WidthLine["fold"]): WidthLine[] {
	if (text === "") return [];
	return text.split("\n").map((line) => (fold === undefined ? { text: line } : { text: line, fold }));
}

/**
 * A result built at the render width: identity lines middle-clipped, prose end-clipped, and an
 * optional body laid out below them.
 *
 * A result line handed to Pi's `Text` as a string can only wrap, and a path is one token, so it
 * hard-breaks mid-segment: at 40 columns a saved plan's path is four lines, and a URL splits
 * mid-word. This is the call line's rule one rung down the transcript — the same `clipLine`,
 * memoized the same way — for the results that carry a path or a URL.
 *
 * `body` is whatever the result already drew below the identity (a plan's text, a row list): it
 * is a component, so it keeps its own wrapping, and the memo compares it by identity.
 *
 * A line whose *content* depends on the width — a summary that drops cells, a row whose tail
 * yields to its note — is not a line to hand in: it is a builder ({@link LinesAtWidth.building}),
 * so the block builds it at the width it is drawn at instead of at a constant chosen for an
 * 80-column terminal and then cut. `fold` is the one distinction a builder needs: a row clips, a
 * paragraph wraps.
 */
export class LinesAtWidth implements Component {
	private lines: readonly WidthLine[];
	private body: Component | undefined;
	private build: ((width: number) => readonly WidthLine[]) | undefined;
	private readonly cache = new RenderCache();

	constructor(lines: readonly WidthLine[], body?: Component) {
		this.lines = lines;
		this.body = body;
	}

	/** A body built at the width, for the lines only the width can write. */
	static building(build: (width: number) => readonly WidthLine[]): LinesAtWidth {
		return new LinesAtWidth([]).setBuilding(build);
	}

	setLines(lines: readonly WidthLine[], body?: Component): void {
		this.lines = lines;
		this.body = body;
		this.build = undefined;
		this.cache.invalidate();
	}

	/** Replace the builder: its identity is the version the memo keys on. */
	setBuilding(build: (width: number) => readonly WidthLine[]): this {
		this.lines = [];
		this.body = undefined;
		this.build = build;
		this.cache.invalidate();
		return this;
	}

	invalidate(): void {
		this.cache.invalidate();
	}

	render(width: number): string[] {
		const w = Math.max(1, Math.floor(width));
		return this.cache.keyed([w, this.lines, this.body, this.build], () => [
			...(this.build ? this.build(w) : this.lines).flatMap((line) =>
				line.fold === "wrap" ? wrapTextWithAnsi(line.text, w) : [clipLine(line.text, w, line.clip ?? "end")],
			),
			...(this.body?.render(w) ?? []),
		]);
	}
}

/** Reuse the previous result component when it is one that builds lines at a width. */
export function reuseLines(last: unknown, lines: readonly WidthLine[], body?: Component): LinesAtWidth {
	return last instanceof LinesAtWidth ? (last.setLines(lines, body), last) : new LinesAtWidth(lines, body);
}

/** Reuse a width-built body, replacing its builder so the memo drops with the new content. */
export function reuseBuilding(last: unknown, build: (width: number) => readonly WidthLine[]): LinesAtWidth {
	return last instanceof LinesAtWidth ? last.setBuilding(build) : LinesAtWidth.building(build);
}

/** Reuse the previous call component when it is one with the same clip mode. */
export function reuseCallText(last: unknown, initial = "", clip: CallClip = "end"): ToolCallText {
	return last instanceof ToolCallText && last.clip === clip ? last : new ToolCallText(initial, clip);
}

/**
 * Sanitized error lines, painted `bad`, with exactly one `Error:` prefix.
 *
 * The raw message is untrusted (a host rejection, a subprocess, a parser), so
 * every line is neutralized before the theme is applied — otherwise the
 * sanitizer would strip the theme's own SGR. A message that already opens with
 * `Error:` is not prefixed twice.
 *
 * Collapsed draws the first sentence and the expand affordance; `expanded` draws every
 * line. What a block shows is not what the model was handed: the result's own text keeps
 * the instruction, and only the drawing folds.
 */
export function errorLine(theme: Theme, message: string, expanded = false): string {
	const lines = messageLines(message);
	if (lines.length === 0) return paint(theme, "bad", "Error: the tool call failed");
	const head = `Error: ${lines[0]?.replace(/^error:\s*/i, "") ?? ""}`;
	const rest = lines.slice(1);
	if (expanded) return paint(theme, "bad", [head, ...rest].join("\n"));
	const sentence = firstSentence(head);
	// A refusal is often written for the model — the route to the fix is the half a person
	// already knows when they can read the verdict. The rest is one expand away, and the
	// result's own text is untouched: what a block draws is not what the model was handed.
	if (sentence === head && rest.length === 0) return paint(theme, "bad", head);
	return `${paint(theme, "bad", sentence)} ${paint(theme, "faint", "… ")}${expandHint(theme)}`;
}

/**
 * The first sentence of a line: where a collapsed block stops.
 *
 * A message with no terminator is its own sentence, which is the common case for a
 * one-line refusal; the alternative — clipping by columns — would end mid-word.
 */
function firstSentence(text: string): string {
	const match = /^(.*?[.!?])(?:\s|$)/.exec(text);
	return match?.[1] ?? text;
}

/**
 * A rejected call: every text block of Pi's `{ details: {}, isError: true }`
 * envelope, sanitized and painted `bad`. Collapsed output keeps the first
 * `maxLines` and points at the expand key; expanded shows all of it.
 */
export function rejectionLine(theme: Theme, result: ToolMessageResult, expanded = false): string {
	const lines = messageLines(messageText(result));
	if (lines.length === 0) return errorLine(theme, "the tool call was rejected");
	return errorLine(theme, lines.join("\n"), expanded);
}

/** Every text block of a result, joined; non-text blocks are ignored. */
export function messageText(result: ToolMessageResult): string {
	const parts: string[] = [];
	for (const block of result.content) {
		if (block.type === "text" && typeof block.text === "string") parts.push(block.text);
	}
	return parts.join("\n");
}

/** `… N more lines (ctrl+o to expand)`, the collapsed overflow note. */
export function moreHint(theme: Theme, hidden: number, noun = "lines"): string {
	return `${paint(theme, "faint", `… ${hidden} more ${noun}`)} ${expandHint(theme)}`;
}

/** `… N more` and the expand affordance, for a list whose rows are items. */
export function overflowHint(theme: Theme, hidden: number): string {
	return `${paint(theme, "faint", `… ${hidden} more`)} ${expandHint(theme)}`;
}

/** `… N earlier <label>` and the expand affordance, for a bounded tail. */
export function earlierHint(theme: Theme, hidden: number, label: string): string {
	return `${paint(theme, "faint", `… ${hidden} earlier ${label}`)} ${expandHint(theme)}`;
}

/**
 * The row renderer a {@link TailResult} list uses: the extension's row grammar at a width.
 *
 * One row is usually one line. A row whose body is prose may return several — a sender
 * heading and its wrapped body — and the block pushes them in order, so a body is read
 * whole instead of clipped to a column count the author cannot see.
 */
export type TailRowLine<Row> = (row: Row, width: number, theme: Theme) => string | readonly string[];

/** A row renderer's output as the lines the block draws. */
/** One group of rows inside a {@link TailResult}, under an optional faint heading. */
export interface TailSection<Row> {
	/** A faint heading above the rows, e.g. `Claims`; omit for the block's primary list. */
	label?: string;
	rows: readonly Row[];
	more: number;
	rowLine: TailRowLine<Row>;
}

/** What a {@link TailResult} draws: the caller's rows plus a hidden count, a headed row list, or a bounded tail. */
export type TailResultInput<Row> =
	| { kind: "list"; rows: readonly Row[]; more: number; rowLine: TailRowLine<Row> }
	| { kind: "sections"; sections: readonly TailSection<Row>[] }
	| { kind: "lines"; lines: readonly string[]; earlier: number; earlierLabel: string };

/**
 * The transcript result block a tool that lists rows or tails output shares.
 *
 * One leading blank line per the block grammar, then either the caller's rows
 * (already ordered and capped) with a "more" note, one headed group of rows per
 * section, or the themed tail with an "earlier" note. A section heading opens on the
 * row after the group before it: the blank line that used to separate them spent a row
 * the rail already covers (#742). The caller owns the row
 * renderer, so the extension's own row grammar — a peer-session tag, a status
 * glyph — stays with its vocabulary.
 *
 * `render` runs on every frame Pi draws, for every block in the transcript, and
 * this block is the shared one behind the board's card, a session's peer list and
 * a shaped tail — each of which re-derived its rows and clipped every line per
 * frame before this memo. The lines depend on the input, the theme and the width,
 * and none of them changes without `setInput`, `invalidate`, or a new width, so
 * the memo is keyed on the width and dropped by those two calls.
 */
export class TailResult<Row> implements Component {
	private input: TailResultInput<Row>;
	private theme: Theme;
	private readonly cache = new RenderCache();

	constructor(input: TailResultInput<Row>, theme: Theme) {
		this.input = input;
		this.theme = theme;
	}

	/** Update in place so the transcript can reuse this component across renders. */
	setInput(input: TailResultInput<Row>, theme: Theme): void {
		this.input = input;
		this.theme = theme;
		this.cache.invalidate();
	}

	invalidate(): void {
		this.cache.invalidate();
	}

	render(width: number): string[] {
		const w = Math.max(1, width);
		return this.cache.lines(w, undefined, () => this.build(w));
	}

	private build(w: number): string[] {
		const lines: string[] = [""];
		const input = this.input;
		if (input.kind === "list") {
			for (const row of input.rows) lines.push(...asLines(input.rowLine(row, w, this.theme)));
			if (input.more > 0) lines.push(clip(`  ${overflowHint(this.theme, input.more)}`, w));
			return lines;
		}
		if (input.kind === "sections") {
			for (const section of input.sections) {
				// A heading opens a group on the row after the last one. A blank above it used to
				// close the group before, and it read as a row the block had nothing to say in:
				// the heading is faint and the rail already separates the groups (#742).

				if (section.label) lines.push(clip(paint(this.theme, "faint", section.label), w));
				for (const row of section.rows) lines.push(...asLines(section.rowLine(row, w, this.theme)));
				if (section.more > 0) lines.push(clip(`  ${overflowHint(this.theme, section.more)}`, w));
			}
			return lines;
		}
		if (input.earlier > 0) lines.push(clip(earlierHint(this.theme, input.earlier, input.earlierLabel), w));
		for (const line of input.lines) lines.push(paint(this.theme, "toolOutput", clip(line, w)));
		return lines;
	}
}

/**
 * Whether the component the transcript handed back is this kit's tail block.
 *
 * `TailResult` carries its row type and `instanceof` erases it. The caller is the
 * one that knows which rows it drew, so the claim lives here as a guard rather
 * than as a cast in each extension that reuses its block through
 * `context.lastComponent` — and a component from another tool can only reach that
 * check by being this class, which is why the erased type is safe to assert.
 */
export function isTailResult<Row>(value: unknown): value is TailResult<Row> {
	return value instanceof TailResult;
}

/** The render context fields the elapsed timer needs. */
export interface ToolRenderClock {
	/** Pi's per-call render state, opaque here: this module only ever casts it. */
	state: unknown;
	invalidate(): void;
}

interface ElapsedState {
	/** The first render of this call, in ms. */
	startedAt?: number;
	/** The 1s repaint loop, present only while the call is running. */
	elapsedTimer?: ReturnType<typeof setInterval>;
}

/**
 * Keep a running call repainting once a second, and stop when it finishes.
 *
 * Returns the call's start time so a renderer can print `now - startedAt`.
 * The interval is `unref`'d so it never holds the process open; a final render
 * with `running: false` clears it. Tests pass an explicit `now` for determinism.
 */
export function syncElapsedTimer(
	running: boolean,
	context: ToolRenderClock | undefined,
	now = Date.now(),
): number | undefined {
	if (!context?.state) return undefined;
	const state = context.state as ElapsedState;
	if (running && state.startedAt === undefined) state.startedAt = now;
	if (running && !state.elapsedTimer) {
		state.elapsedTimer = setInterval(() => context.invalidate(), 1000);
		(state.elapsedTimer as { unref?: () => void }).unref?.();
	} else if (!running && state.elapsedTimer) {
		clearInterval(state.elapsedTimer);
		state.elapsedTimer = undefined;
	}
	return state.startedAt;
}

/**
 * A faint ` · 1.2s` completion suffix, or `""`.
 *
 * A duration is only worth a column when the wait was perceptible, so the
 * default floor is one second; an unknown duration prints nothing.
 */
export function elapsedSuffix(theme: Theme, durationMs: number | undefined, minMs = 1000): string {
	if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs < minMs) return "";
	return paint(theme, "faint", `${SEPARATORS.item}${formatDuration(durationMs)}`);
}

/**
 * Hand Pi a partial result so its result renderer runs while the tool works.
 *
 * Pi only calls `renderResult` once a result exists; without an update, a
 * long-running tool shows nothing to repaint. The empty content is never shown
 * (the renderer's `isPartial` branch draws its own running line) and the host
 * replaces it with the final result.
 */
export function startToolProgress(onUpdate: AgentToolUpdateCallback | undefined): void {
	onUpdate?.({ content: [], details: undefined });
}

/** Sanitized, non-empty lines of an untrusted message. */
function messageLines(message: string): string[] {
	const lines = stripControlChars(message)
		.split("\n")
		.map((line) => sanitizeLine(line));
	let start = 0;
	let end = lines.length;
	while (start < end && lines[start] === "") start++;
	while (end > start && lines[end - 1] === "") end--;
	return lines.slice(start, end);
}

/**
 * Reuse the previous render's `Text` component when it is one, so a tool
 * renderer updates in place instead of allocating on every render. Every
 * extension's `renderCall`/`renderResult` uses this idiom.
 */
export function reuseText(last: unknown, initial = ""): Text {
	return last instanceof Text ? last : new Text(initial, 0, 0);
}

/**
 * A tool result's own `details`, or `undefined` when it is Pi's rejection
 * result.
 *
 * Pi validates a call before `execute`; a validation failure or a permission
 * block returns `{ content, details: {}, isError: true }` with the reason only
 * in `content`. A tool's own details always carries at least one field, so an
 * empty object marks that rejection. Renderers use this to fall back to the
 * message instead of reading an empty object as state.
 */
export function toolDetails<T extends object>(details: unknown): T | undefined {
	if (typeof details !== "object" || details === null) return undefined;
	return Object.keys(details).length > 0 ? (details as T) : undefined;
}
