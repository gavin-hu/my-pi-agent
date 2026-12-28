/**
 * The tool-block frame: a tool's own call line as the headline, then its body
 * indented under it.
 *
 * The resolver sets `renderShell: "self"`, so Pi draws no background box and no
 * padding; this frame supplies the indent and the width math. The inner
 * component is the tool's existing renderer (or a generic fallback), so syntax
 * highlighting, diffs, previews, and truncation notices are preserved — only the
 * frame changes.
 *
 * The call block leads with its first non-blank line — the tool's own call line,
 * which every built-in and package renderer already opens with the tool name —
 * and the body follows at `BODY_INDENT` columns, with no separator line, so the
 * block is compact. A body may carry a `rail`: a pre-painted glyph in the first
 * indent column, occupying the two columns the plain indent uses. The headline is
 * never railed. The result frame carries it for every tool; the call frame carries
 * it too when the call body *is* the result (`edit`'s diff, `write`'s content),
 * except for the lines of a call line that wrapped — those are the call, so the
 * rail starts at the result.
 *
 * The tool name is the block's only accent. Pi paints a call line its own way:
 * `read`/`edit` put the name in `toolTitle` and the subject in `accent`, the
 * shell renderers paint `$ cmd` as one `toolTitle` run, and `callFallback`
 * already paints name-then-subject. So the block decides the split once, in
 * `retypeCall`, on the *plain* text — an escape sequence is a token's rendering,
 * and the themes own it. Only the editing touches escapes, and only to swap the
 * `accent` and `toolTitle` openings the base already wrote, which is what keeps a
 * path's OSC 8 hyperlink and a `warning` line range exactly as the base drew
 * them.
 *
 * The frame is the only place this can live. Pi's shell renderers ignore the
 * theme they are handed (they paint through the module's own), so a theme facade
 * reaches nothing; and `edit` rebuilds its header from `renderResult`, so a
 * rewrite made before the wrap is discarded. The frame runs after every render,
 * on the settled strings.
 */

import { homedir } from "node:os";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { type Component, stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { displayPath, sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { BODY_INDENT, clip, indentBlockLines, isBlank } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import { bodyLines } from "@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts";
import { expandHint } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { RenderCache } from "@gavin-hu/pi-bytefly/lib/surface/tui/render-cache.ts";
import { boldClose, paint, paintPrefix, type TuiRole } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { BLOCK_CONFIG } from "./config.ts";

/** How one tool-block frame is drawn. */
export interface ToolBlockOptions {
	/**
	 * Lead with the component's first non-blank line as the block's headline. Set
	 * on the call, never on the result.
	 */
	headline?: boolean;
	/**
	 * Drop the component's own leading blank lines, so a self-shell `Box` (`edit`)
	 * or a result's spacer never opens the block with a gap.
	 */
	trimLeading?: boolean;
	/**
	 * The tool name, so a shell prompt in the headline becomes the tool name and the
	 * rest of the call reads as its subject (see `retypeCall`).
	 */
	toolName?: string;
	/**
	 * A pre-painted rail glyph for the body's first indent column, from
	 * `../../chrome.ts`. Set on every result frame, and on the call frame only for a
	 * tool whose call body carries the result (`edit`, `write`); the headline is
	 * never railed, and neither is a call line that wrapped onto the body.
	 */
	rail?: string;
	/**
	 * The active theme. The call's subject is repainted in the block's subject role,
	 * so only the tool name spends the accent; without it the line is left as Pi
	 * drew it.
	 */
	theme?: Theme;
	/**
	 * Cap the body at this many rows and name the rest in a note. `register.ts` sets it
	 * for the three search and listing tools, and `expanded` is the caller's business:
	 * the frame only does what it is told.
	 */
	maxLines?: number;
	/**
	 * The rows the result actually holds, when the inner body itself capped its output. The
	 * cap's note counts from this total rather than from the rows it can see.
	 */
	totalLines?: number;
	/**
	 * The path the call names, when it names one. It is drawn the short way — relative
	 * to `cwd`, `~`-shortened under home — because the row already sits in that
	 * repository, and the prefix says nothing a reader does not know.
	 */
	path?: string;
	/** The session's effective cwd, which {@link ToolBlockOptions.path} is spelled against. */
	cwd?: string;
}

/** A shell call's prompt: `$ <command>`, `> <command>` in PowerShell, or `PS> <command>`. */
const SHELL_PROMPT = /^\s*(?:PS>|[$>]) /;
/** The prompt and the space after it, so the tool name can take its place. */
const SHELL_PROMPT_SPAN = /(?:PS>|[$>]) /;

/**
 * The roles Pi's own renderers paint a call line's subject in: `accent` for a
 * pattern or path, `toolTitle` for a shell command, and `toolOutput` for the
 * ` in <path>`, glob and limit options of the list tools. The frame demotes all
 * of them after the name to the subject role, so the call line never mixes roles.
 */
const CALL_ACCENTS: readonly TuiRole[] = ["accent", "toolTitle", "toolOutput"];

/** The role everything after the name spends, from the block's tuning. */
const SUBJECT_ROLE: TuiRole = BLOCK_CONFIG.call.subjectRole;

/** Replace every `open` at or after `from` with `next`, leaving text before it alone. */
function swapOpenings(text: string, open: string, next: string, from: number): string {
	if (!open || open === next) return text;
	const parts: string[] = [];
	let index = 0;
	let hit = text.indexOf(open, index);
	while (hit !== -1) {
		parts.push(text.slice(index, hit));
		parts.push(hit >= from ? next : open);
		index = hit + open.length;
		hit = text.indexOf(open, index);
	}
	parts.push(text.slice(index));
	return parts.join("");
}

/**
 * Repaint a run in the subject role: every call accent opening at or after
 * `from`, and nothing else. Only the headline is edited this way — the `warning` a
 * `read` line range spends and the OSC 8 pair around a linked path are not call
 * accents, so both survive.
 */
function subjectFrom(text: string, from: number, theme: Theme): string {
	let out = text;
	for (const role of CALL_ACCENTS) {
		out = swapOpenings(out, paintPrefix(theme, role), paintPrefix(theme, SUBJECT_ROLE), from);
	}
	return out;
}

/**
 * Whether the subject opens a paint of its own after the name.
 *
 * `read` and `edit` give the subject its own `accent` run, so the name's run has
 * already ended and there is nothing to split. A shell call paints `$ cmd` as one
 * `toolTitle` run, so the next visible character is the command itself and the run
 * has to be ended at the name.
 */
function subjectPaintsItself(line: string, from: number): boolean {
	for (let index = from; index < line.length; index++) {
		const char = line[index] ?? "";
		if (char === " ") continue;
		return char === "\u001b";
	}
	return false;
}

/** Where the tool name ends in `line`, or -1 when the line does not name its tool. */
function nameEnd(line: string, name: string): number {
	const at = line.indexOf(name);
	return at === -1 ? -1 : at + name.length;
}

/**
 * The call's lines with the tool name as their only accent.
 *
 * `lines` is the headline followed by whatever is still the call — a subject Pi
 * wrapped onto the body, a shell command's tail. A line that does not name the
 * tool is returned untouched: Pi's compact `read` form for a skill opens `[skill]`,
 * and demoting it would invert the rule instead of skipping it.
 *
 * A theme that paints nothing makes every swap a no-op, so the plain prompt rewrite
 * is all that is left; the caller may also pass no theme at all.
 */
export function retypeCall(lines: readonly string[], toolName: string | undefined, theme?: Theme): string[] {
	if (lines.length === 0) return [];
	const name = sanitizeLine(toolName ?? "");
	if (!name) return [...lines];
	const first = lines[0] ?? "";
	// The prompt is Pi's, not the name's: `$ ls` becomes `bash ls` before anything
	// measures the name's end.
	const head = SHELL_PROMPT.test(stripTerminalSequences(first)) ? first.replace(SHELL_PROMPT_SPAN, `${name} `) : first;
	const end = nameEnd(head, name);
	if (end === -1) return [...lines];
	// The space between the name and its subject belongs to the name's side of the
	// split, so a shell command's first word starts where the subject role does.
	const from = head[end] === " " && head[end + 1] !== "\u001b" ? end + 1 : end;
	if (!theme) return [head, ...lines.slice(1)];
	const run = subjectFrom(head, from, theme);
	// Where the subject carries no paint of its own, the name's run is split here —
	// which is also what ends its bold, so a shell command stops reading as a title.
	const split = subjectPaintsItself(head, from)
		? run
		: `${run.slice(0, from)}${boldClose(theme)}${paintPrefix(theme, SUBJECT_ROLE)}${run.slice(from)}`;
	// A wrapped tail is all subject: Pi re-emits it as one combined SGR per line
	// (`1;38;2;…`), which no opening can be swapped inside, so it is repainted whole.
	// The headline above keeps what the base drew; a tail loses a hyperlink it carried.
	return [split, ...lines.slice(1).map((line) => paint(theme, SUBJECT_ROLE, stripTerminalSequences(line)))];
}

/**
 * Whether a call line degenerated to the tool name alone, so the rest of it —
 * the path, the command — moved onto the body lines under it.
 *
 * Pi wraps the call line before the frame sees it, and a `edit <path>` pair is
 * one long unbreakable token: once the path no longer fits, the wrapper drops the
 * name onto its own line and hard-breaks the path below it. The bare name is the
 * only reliable marker of that, and it matters because those lines are the call,
 * not the result — a railed call body (`edit`, `write`) would otherwise draw the
 * path as diff content.
 */
function isBareHeadline(body: readonly string[], toolName: string | undefined): boolean {
	if (!toolName) return false;
	const headline = body.find((line) => !isBlank(line));
	return headline !== undefined && stripTerminalSequences(headline).trim() === sanitizeLine(toolName);
}

/**
 * How many lines after the headline are still the call: the leading run of
 * non-blank lines, which ends where the result begins.
 *
 * Zero for a call that fits on one line, and for one whose result starts after a
 * blank row (`edit`'s diff). The whole run is retyped, because Pi wraps a long
 * shell command onto these rows and each fragment re-emits the run it was split
 * from.
 */
function callTailCount(body: readonly string[]): number {
	const start = body.findIndex((line) => !isBlank(line));
	if (start === -1) return 0;
	let count = 0;
	let index = start + 1;
	while (index < body.length && !isBlank(body[index] ?? "")) {
		count++;
		index++;
	}
	return count;
}

/** One OSC sequence: `ESC ]` payload, terminated by BEL or `ESC \\`. */
const OSC_SEQUENCE = /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g;

/**
 * `line` with the path a call names drawn the short way, and every other byte kept.
 *
 * The subject is the argument, so this is a substring swap — except inside an OSC 8 payload,
 * where the same text is the link's target: rewriting that would point the row at a path no
 * file has. An SGR sequence carries digits and semicolons, never a path, so it needs no scan.
 */
function respell(line: string, from: string, to: string): string {
	if (from === "" || from === to || !line.includes(from)) return line;
	const parts: string[] = [];
	let last = 0;
	for (const match of line.matchAll(OSC_SEQUENCE)) {
		const at = match.index ?? 0;
		parts.push(line.slice(last, at).split(from).join(to), match[0]);
		last = at + match[0].length;
	}
	parts.push(line.slice(last).split(from).join(to));
	return parts.join("");
}

/**
 * The short spelling of the path a call names, or undefined when there is nothing to shorten.
 */
function shortSpelling(options: ToolBlockOptions): string | undefined {
	if (options.path === undefined || options.cwd === undefined || options.path === "") return undefined;
	const shown = displayPath(options.path, options.cwd, homedir());
	return shown === options.path ? undefined : shown;
}

/** The note a capped body ends in: how much it hid, and the key that shows it. */
function moreNote(hidden: number, width: number, theme: Theme | undefined): string {
	const count = `\u2026 ${hidden} ${hidden === 1 ? "more line" : "more lines"}`;
	if (!theme) return clip(count, width);
	const hinted = `${paint(theme, "faint", count)} ${expandHint(theme)}`;
	return visibleWidth(hinted) <= Math.max(1, width) ? hinted : clip(count, width);
}

/**
 * `body` cut to `maxLines` rows and ending in a counted note.
 *
 * The number is the rows the expand key would add, so a reader can check it by pressing the
 * key: a trailing blank line draws nothing and is not counted, while an interior blank — a
 * group's spacer — does draw and is. Leading blanks cost no budget because the frame trims
 * them anyway, and a body that hid nothing comes back whole rather than ending in
 * "… 0 more lines". A trailing host `[Truncated: …]` warning is kept whole below the note,
 * so the pack's cap cannot swallow the host's own truncation report.
 */
function capBody(
	body: readonly string[],
	maxLines: number,
	width: number,
	theme: Theme | undefined,
	totalLines?: number,
): string[] {
	const start = body.findIndex((line) => !isBlank(line));
	if (start === -1) return [...body];
	// The host appends its warning after its own more row; once the warning starts it runs to
	// the end, including any continuation rows a narrow width wrapped it onto.
	let warningAt = -1;
	for (let index = start; index < body.length; index++) {
		if (
			stripTerminalSequences(body[index] ?? "")
				.trimStart()
				.startsWith("[Truncated:")
		) {
			warningAt = index;
			break;
		}
	}
	const warning = warningAt === -1 ? [] : body.slice(warningAt);
	while (warning.length > 0 && isBlank(warning[warning.length - 1] ?? "")) warning.pop();
	const contentEnd = warningAt === -1 ? body.length : warningAt;
	let contentLast = contentEnd;
	while (contentLast > start && isBlank(body[contentLast - 1] ?? "")) contentLast--;
	const content = body.slice(start, contentLast);
	const hidden = totalLines === undefined ? content.length - maxLines : totalLines - maxLines;
	if (hidden <= 0) {
		if (warningAt === -1 && contentLast === body.length) return [...body];
		return [...body.slice(0, start), ...content, ...warning];
	}
	return [...body.slice(0, start), ...content.slice(0, maxLines), moreNote(hidden, width, theme), ...warning];
}

/**
 * Frame body lines that are already rendered at the indent's width: retype the call
 * run, then indent it and clip the headline. Split from `toolBlockLines` so
 * `ToolBlock` can render its inner once and memoize the frame on the result.
 */
function frameLines(
	body: readonly string[],
	width: number,
	outputPad: number,
	options: ToolBlockOptions = {},
): string[] {
	const w = Math.max(1, width);
	const indent = outputPad + BODY_INDENT;
	// The cap runs first, on what the base drew: a hidden row costs the retype nothing, and
	// the note is a body row like any other, so it is retyped, spelled and railed with them.
	const shown =
		options.maxLines === undefined
			? body
			: capBody(body, options.maxLines, w - indent, options.theme, options.totalLines);
	// The call is retyped before it is placed, so the frame edits the base's own
	// strings and the indent, the rail, and the clip are applied to a line whose
	// escapes are already final. The call's own wrapped tail goes with the headline:
	// a subject Pi broke onto the body, or a shell command's continuation, is still
	// the call and still must not spend the accent.
	const start = options.headline ? shown.findIndex((line) => !isBlank(line)) : -1;
	const tail = start === -1 ? 0 : callTailCount(shown);
	const retyped = [...shown];
	if (start >= 0) {
		const run = retypeCall(
			[(shown[start] ?? "").trimEnd(), ...shown.slice(start + 1, start + 1 + tail)],
			options.toolName,
			options.theme,
		);
		// The spelling follows the retype: the subject is the argument, so the swap lands on the
		// line the base drew rather than on a string this frame rebuilt.
		const drawn = shortSpelling(options);
		const named = options.path ?? "";
		const spelled = drawn === undefined ? run : run.map((line) => respell(line, named, drawn));
		retyped.splice(start, spelled.length, ...spelled);
	}
	return indentBlockLines(retyped, w, {
		indent,
		rail: options.rail,
		headline: options.headline,
		trimLeading: options.trimLeading,
		// A railed call body starts at the result, never at the tail of a wrapped
		// call line.
		railAfterCall: options.rail !== undefined && isBareHeadline(shown, options.toolName),
	});
}

/**
 * Indent `inner` under the block's headline: the body at `outputPad + BODY_INDENT`,
 * the headline (when asked for) at `outputPad`. `width` clips the headline after
 * its retype, so a longer tool name cannot overflow.
 */
export function toolBlockLines(
	inner: Component | undefined,
	width: number,
	outputPad: number,
	options: ToolBlockOptions = {},
): string[] {
	const w = Math.max(1, width);
	const indent = outputPad + BODY_INDENT;
	return frameLines(bodyLines(inner, w, indent), w, outputPad, options);
}

/**
 * The frame Pi mounts in place of its background box for a tool row.
 *
 * `render` runs on every frame Pi draws, and the frame is a pure transform of
 * the body it has already placed, so the placed lines are memoized on the width
 * and the body the inner just returned (`RenderCache`): a repeat frame is one
 * comparison, and the unchanged strings let Pi's own `Box`/diff caches take their
 * identity fast paths. `invalidate` drops the memo, so a theme change or an
 * expand toggle rebuilds the themed strings.
 */
export class ToolBlock implements Component {
	private readonly cache = new RenderCache();

	constructor(
		private readonly inner: Component | undefined,
		private readonly outputPad: number,
		private readonly options: ToolBlockOptions = {},
	) {}

	invalidate(): void {
		this.inner?.invalidate();
		this.cache.invalidate();
	}

	render(width: number): string[] {
		const w = Math.max(1, width);
		const indent = this.outputPad + BODY_INDENT;
		const body = bodyLines(this.inner, w, indent);
		return this.cache.lines(w, body, () => frameLines(body, w, this.outputPad, this.options));
	}
}
