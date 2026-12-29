/**
 * Registers bytefly's tool-block resolver.
 *
 * The resolver runs for every tool, built-ins included. It switches the row to
 * `renderShell: "self"` — dropping Pi's filled status background — and frames
 * the tool's own `renderCall` / `renderResult`, so the content is unchanged and
 * only the framing is bytefly's. The call leads with its own first line as the
 * headline; the body is indented directly under it. The body carries the
 * transcript rail, painted by status. The result frame rails every tool; the
 * call frame rails only the two file-mutating tools (`edit`, `write`), whose
 * call body *is* the result (a diff, a written file). A tool with no renderer
 * gets the same treatment around a generic fallback.
 *
 * The frame is added even for a tool that sets `renderShell: "self"` (`edit`):
 * that only tells Pi not to draw its filled box, so its diff would otherwise sit
 * at the wrong indent. The indent is bytefly's, not Pi's box, so nothing nests.
 *
 * The one body this package draws itself is `edit`'s diff. The host's renderer
 * wraps a long row outside its number and mark fields, so a continuation arrives
 * with neither and a column short of the code above it — a diff that cannot say
 * which side a line is on. `result.details.diff` carries both fields intact, so
 * the pack reads that and draws the grid (`./diff.ts`), and the host's renderer
 * still draws the block whenever a result carries no diff.
 *
 * The one body this package cuts is a list result's. `grep`, `find` and `ls` draw a row per hit
 * or per entry, and the host's own truncation is 100 matches — a screenful nobody reads at rest
 * — so those three are capped at `RESULT_PREVIEW_LINES` and the rest is counted in a note naming
 * the expand key (`./component.ts`). No other tool is touched, so a `read` body or a diff still
 * arrives whole.
 *
 * Pi hands a renderer the component it returned last time as
 * `context.lastComponent`, and every built-in renderer reuses it in place — it
 * assumes that component is its own `Text` and calls `setText` on it. We return
 * a `ToolBlock`, so passing it back would break the base renderer (it throws
 * `text.setText is not a function`, and the row falls back to Pi's generic call
 * line). The resolver therefore keeps each base renderer's own component in the
 * row's shared `state` and hands *that* back, so the base updates in place while
 * we wrap the result in a fresh frame.
 *
 * Because the frame takes over the row's `outputPad`, the base renderer is
 * handed `outputPad: 0`. Pi's `edit` is a natively self-shell renderer and pads
 * its own `Box` by `context.outputPad`; leaving the host value in place would
 * add the pad twice and set the whole edit block a column deeper than every
 * other block. The frame is the only place that applies the pad.
 *
 * The two tools that mutate a file (`edit`, `write`) carry their result on the
 * call, so the call body is railed like a result. Pi's `edit` paints its own
 * `Box` from a tool background role, so the frame hands it a theme whose `bg` is
 * inert; otherwise the base would paint a band the rest of the transcript does
 * not have. (`write` is a plain `Text` and paints nothing; the facade is a no-op
 * there but shared.)
 *
 * Before framing, nothing is rewritten: the frame that wraps the call line owns the
 * one rule that shapes it — the tool name is the block's only accent — and it
 * applies it after every render, so a component rebuilt on the settled result
 * (`edit` re-adds its header from `renderResult`) is retyped exactly like the one
 * Pi drew on the first frame. That is why no renderer's string is touched here.
 */

import { homedir } from "node:os";
import type { ExtensionAPI, Theme, ThemeBg } from "@earendil-works/pi-coding-agent";
import { type Component, Container, stripTerminalSequences, Text } from "@earendil-works/pi-tui";
import { EditBlock, type EditBlockSource, type EditPreview } from "./diff.ts";
import { displayPath, stripControlChars } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { errorLine, messageText, ToolCallText } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { createRailSource, railGlyph, type RailSource } from "../../chrome.ts";
import { createPadStore, type PadSource } from "../../pad.ts";
import { ToolBlock } from "./component.ts";
import { BLOCK_CONFIG, RESULT_PREVIEW_LINES, type BlockStatus } from "./config.ts";
import { callFallback, resultFallback } from "./fallback.ts";
import {
	outcomeSuffix,
	shellOutcome,
	shellOutcomeParts,
	shellResultForBase,
	writeOutcome,
	writeOutcomeParts,
	type ShellOutcome,
	type WriteOutcome,
} from "./outcome.ts";

/**
 * Per-row memory of the base renderer's own components, stored in the `state`
 * Pi creates for one tool row and hands to both its call and its result
 * renderer. Keeping the base components there is what lets the row keep them
 * while `lastComponent` points at this frame instead.
 */
interface BlockMemory {
	byteflyBaseCall?: Component;
	byteflyBaseResult?: Component;
	/** The host call text before the pack appended a suffix, so a repaint cannot double it. */
	byteflyCallBase?: string;
	/** The settled list count the call line names, read on every repaint. */
	byteflyCount?: ListSummary;
	/** The shell outcome the call line names, read on every repaint. */
	byteflyShell?: ShellOutcome;
	/** The write summary the call line names, read on every repaint. */
	byteflyWrite?: WriteOutcome;
	/** The diff an `edit` result carried, as the host wrote it: the pack draws it. */
	byteflyEditDiff?: string;
	/** The settled edit failure, folded in the block's body. */
	byteflyEditError?: string;
	/** The file that diff belongs to, so a frame drawn without args still names it. */
	byteflyEditPath?: string;
}

/** The tools whose call body carries the result: the two that mutate a file. */
const RESULT_ON_CALL = new Set(["edit", "write"]);

/**
 * The tools whose result is a list: a search draws one row per hit and a listing one per
 * entry, so a single call can fill a screen with rows nobody reads at rest. Only these three
 * are capped, and only at rest: expanding shows the whole body, which is what the note names.
 */
const COMPACTED = new Set(["grep", "find", "ls"]);

/** The shell tools: their exit status and duration live in the result, their prompt is the host's. */
const SHELL_TOOLS = new Set(["bash", "powershell"]);

/** The one tool whose body this package draws: its diff needs both fields. */
const PACK_DRAWN = "edit";

/** What a list result's call line names beside the call itself. */
interface ListSummary {
	/** The hits or entries the result returned, ignoring host notices and context rows. */
	count: number;
	/** What one item is called on the call line. */
	noun: string;
}

/** The plain text of a result's text blocks, as the host renderer reads it. */
function resultText(result: { content: readonly { type: string; text?: string }[] }): string {
	return result.content
		.filter((block) => block.type === "text")
		.map((block) => stripControlChars(stripTerminalSequences(block.text ?? "")).replace(/\r/g, ""))
		.join("\n");
}

/** The count, noun and row total of a grep/find/ls result. */
function listSummary(
	toolName: string,
	result: { content: readonly { type: string; text?: string }[] },
): ListSummary | undefined {
	const output = resultText(result).trim();
	if (output === "") return undefined;
	const lines = output.split("\n");
	// The host appends its notices to the text after a blank line: `[... limit ...]`.
	const blank = lines.findIndex((line) => line.trim() === "");
	const listLines = blank === -1 ? lines : lines.slice(0, blank);
	let count: number;
	if (toolName === "grep") {
		count = output === "No matches found" ? 0 : listLines.filter((line) => /:\d+: /.test(line)).length;
	} else if (toolName === "find") {
		count = output === "No files found matching pattern" ? 0 : listLines.length;
	} else {
		count = output === "(empty directory)" ? 0 : listLines.length;
	}
	return { count, noun: toolName === "grep" ? "hit" : "entry" };
}

/** The suffix a settled list result puts on its call line, in the subject role. */
function countSuffix(theme: Theme, summary: ListSummary | undefined): string {
	if (summary === undefined) return "";
	const plural = summary.noun === "entry" ? "entries" : `${summary.noun}s`;
	const label = summary.count === 1 ? summary.noun : plural;
	return paint(theme, "meta", `${SEPARATORS.item}${summary.count} ${label}`);
}

/** The host renderer's `Text`: its text is private in the type but public on the class. */
interface HostText extends Component {
	text: string;
	setText(text: string): void;
}

/** Read a component as the host `Text` a built-in call line lives in. */
function asHostText(value: Component): HostText | undefined {
	return value instanceof Text ? (value as unknown as HostText) : undefined;
}

/** One tool's call-line suffix in the active theme, from the row's settled or running memory. */
function callSuffix(toolName: string, memory: BlockMemory, theme: Theme): string {
	if (COMPACTED.has(toolName)) return countSuffix(theme, memory.byteflyCount);
	if (SHELL_TOOLS.has(toolName)) {
		return memory.byteflyShell === undefined ? "" : outcomeSuffix(theme, shellOutcomeParts(memory.byteflyShell));
	}
	if (toolName === "write") return outcomeSuffix(theme, writeOutcomeParts(memory.byteflyWrite));
	return "";
}

/** Put `base` plus a trailing suffix on a host call component, the suffix on the headline row only. */
function applySuffix(inner: HostText | undefined, base: string, suffix: string): void {
	if (inner === undefined) return;
	if (suffix === "") {
		inner.setText(base);
		return;
	}
	const newline = base.indexOf("\n");
	inner.setText(newline === -1 ? `${base}${suffix}` : `${base.slice(0, newline)}${suffix}${base.slice(newline)}`);
}

/** The path an `edit` call names, from either spelling the host accepts. */
function editPath(args: unknown): string {
	const named = args as { path?: unknown; file_path?: unknown } | undefined;
	const path = typeof named?.path === "string" ? named.path : named?.file_path;
	return typeof path === "string" ? path : "";
}

/**
 * The path a call names, from whichever key its tool spells one under.
 *
 * The keys, not the text, decide whether there is a path: a `bash` command that happens to contain
 * one is a command, and rewriting the word it ran would make the record disagree with the run.
 */
function pathArg(args: unknown): string | undefined {
	const named = args as { path?: unknown; file_path?: unknown; plan_path?: unknown } | undefined;
	for (const key of ["path", "file_path", "plan_path"] as const) {
		const value = named?.[key];
		if (typeof value === "string" && value !== "") return value;
	}
	return undefined;
}

/** The diff an `edit` result carries, or `undefined` when it carries none. */
function editDiff(result: unknown): string | undefined {
	const details = (result as { details?: { diff?: unknown } } | undefined)?.details;
	return typeof details?.diff === "string" && details.diff !== "" ? details.diff : undefined;
}

/** What the pack's own `edit` body reads each frame. */
function editSource(
	memory: BlockMemory,
	context: { expanded: boolean; isPartial: boolean; durationMs: number | undefined },
	preview: EditPreview | undefined,
): EditBlockSource {
	return {
		diff: () => memory.byteflyEditDiff,
		preview: () => (context.isPartial ? preview : undefined),
		error: () => (context.isPartial ? undefined : memory.byteflyEditError),
		path: () => memory.byteflyEditPath ?? "",
		expanded: () => context.expanded,
		durationMs: () => (context.isPartial ? undefined : context.durationMs),
	};
}

/** The host edit renderer's live preview, read off the Box it returns when args settle. */
function editPreviewOf(component: Component | undefined): EditPreview | undefined {
	if (component === undefined) return undefined;
	const preview = (component as { preview?: unknown }).preview;
	if (typeof preview !== "object" || preview === null) return undefined;
	if ("error" in preview && typeof preview.error === "string") return { error: preview.error };
	if ("diff" in preview && typeof preview.diff === "string") return { diff: preview.diff };
	return undefined;
}

/** Clear the host's own timer fields on a state copy so its shell result draws no timer row. */
function timerlessState(state: unknown): Record<string, unknown> {
	const source = typeof state === "object" && state !== null ? (state as Record<string, unknown>) : {};
	return { ...source, startedAt: undefined, endedAt: undefined, interval: undefined };
}

/** The painted rail glyph for a row's state: running spends the accent, a failure red. */
function statusRail(theme: Theme, context: { isPartial: boolean; isError: boolean }, glyph: string): string {
	const status: BlockStatus = context.isPartial ? "info" : context.isError ? "bad" : "ok";
	return railGlyph(theme, BLOCK_CONFIG.roles[status], glyph);
}

/**
 * A theme whose `bg` is inert. Pi's `edit` paints its own `Box` from a tool
 * background role; the transcript has no bands, so the base must not paint one.
 * Every other method is inherited unchanged.
 */
function withoutBackground(theme: Theme): Theme {
	const suppressed = Object.create(theme) as Theme;
	suppressed.bg = (_color: ThemeBg, text: string) => text;
	return suppressed;
}

/**
 * Call the base renderer, falling back to the frame's own line when it throws.
 *
 * A base can throw on a partial (still-streaming) argument. Catching it here
 * keeps the frame in charge of the pad; letting it reach Pi would swap in Pi's
 * generic call line, a column to the left, and the row would jump.
 */
function frameBase(render: () => Component | undefined, fallback: () => Component): Component {
	try {
		return render() ?? fallback();
	} catch {
		return fallback();
	}
}

/** Register the resolver that frames every tool block with the bytefly indent. */
export function registerToolBlocks(
	pi: ExtensionAPI,
	pad: PadSource = createPadStore(),
	rail: RailSource = createRailSource(),
): void {
	pi.registerToolRenderer((toolName, next) => {
		const base = next();
		return {
			renderShell: "self",
			renderCall: (args, theme, context) => {
				const memory = context.state as BlockMemory;
				const resultOnCall = RESULT_ON_CALL.has(toolName);
				if (toolName === PACK_DRAWN) {
					// The pack draws this header itself, so the spelling is applied here rather than
					// on a line the base rendered — one rule, two drawings. The host renderer still
					// runs for its live preview, which the pack draws through its own grid.
					const raw = editPath(args);
					memory.byteflyEditPath = raw === "" ? "" : displayPath(raw, context.cwd, homedir());
					let hostCall: Component | undefined;
					try {
						hostCall = base?.renderCall?.(args, theme, {
							...context,
							outputPad: 0,
							lastComponent: memory.byteflyBaseCall,
						});
					} catch {
						hostCall = undefined;
					}
					memory.byteflyBaseCall = hostCall;
					const preview = editPreviewOf(hostCall);
					return new ToolBlock(
						new EditBlock(theme, editSource(memory, context, preview)),
						pad.resolve(context.outputPad),
						{
							headline: true,
							trimLeading: true,
							toolName,
							theme,
							rail: statusRail(theme, context, rail.resolve()),
						},
					);
				}
				const inner = frameBase(
					() =>
						base?.renderCall?.(args, resultOnCall ? withoutBackground(theme) : theme, {
							...context,
							outputPad: 0,
							lastComponent: memory.byteflyBaseCall,
						}),
					() => new ToolCallText(callFallback(toolName, args, theme, context.expanded)),
				);
				memory.byteflyBaseCall = inner;
				if (COMPACTED.has(toolName) || SHELL_TOOLS.has(toolName) || toolName === "write") {
					const hostCall = asHostText(inner);
					if (hostCall !== undefined) {
						memory.byteflyCallBase = hostCall.text;
						applySuffix(hostCall, hostCall.text, callSuffix(toolName, memory, theme));
					}
				}
				// The call's own first line is the block's headline; the frame drops the
				// blank edges a self-shell `Box` (`edit`) pads itself with. A tool whose
				// call body is its result (`edit`, `write`) rails that body.
				return new ToolBlock(inner, pad.resolve(context.outputPad), {
					headline: true,
					trimLeading: true,
					toolName,
					theme,
					rail: resultOnCall ? statusRail(theme, context, rail.resolve()) : undefined,
					path: pathArg(args),
					cwd: context.cwd,
				});
			},
			renderResult: (result, options, theme, context) => {
				const memory = context.state as BlockMemory;
				const resultOnCall = RESULT_ON_CALL.has(toolName);
				if (toolName === PACK_DRAWN) {
					// The call frame draws the grid or the folded error and is rebuilt from this
					// state; a copy under it would be the same change twice.
					if (!options.isPartial) {
						if (context.isError) {
							memory.byteflyEditError = messageText(result).trim() || undefined;
							memory.byteflyEditDiff = undefined;
						} else {
							const settled = editDiff(result);
							if (settled !== undefined) {
								memory.byteflyEditDiff = settled;
								memory.byteflyEditError = undefined;
							}
						}
					}
					return new Container();
				}
				if (toolName === "read" && context.isError) {
					const inner = new Text(errorLine(theme, messageText(result), options.expanded), 0, 0);
					return new ToolBlock(inner, pad.resolve(context.outputPad), {
						trimLeading: true,
						rail: statusRail(theme, context, rail.resolve()),
						theme,
					});
				}

				const compacted = COMPACTED.has(toolName);
				const summary = compacted && !options.isPartial && !context.isError ? listSummary(toolName, result) : undefined;
				if (compacted) memory.byteflyCount = summary;
				if (SHELL_TOOLS.has(toolName)) {
					memory.byteflyShell = shellOutcome(result, {
						isPartial: options.isPartial,
						isError: context.isError,
						durationMs: context.durationMs,
					});
				}
				if (toolName === "write") {
					memory.byteflyWrite = writeOutcome(context.args, {
						isPartial: options.isPartial,
						isError: context.isError,
					});
				}
				if (COMPACTED.has(toolName) || SHELL_TOOLS.has(toolName) || toolName === "write") {
					if (memory.byteflyBaseCall !== undefined && memory.byteflyCallBase !== undefined) {
						applySuffix(
							asHostText(memory.byteflyBaseCall),
							memory.byteflyCallBase,
							callSuffix(toolName, memory, theme),
						);
					}
				}

				const isShell = SHELL_TOOLS.has(toolName);
				const shown = isShell ? shellResultForBase(result, options.isPartial) : result;
				const baseContext = isShell
					? {
							...context,
							outputPad: 0,
							lastComponent: memory.byteflyBaseResult,
							state: timerlessState(context.state),
							durationMs: undefined,
						}
					: {
							...context,
							outputPad: 0,
							lastComponent: memory.byteflyBaseResult,
						};
				// A compacted list's base draws its cap, not the frame's: render it expanded and let
				// the frame own the one cap, so the note counts the rendered rows at this width.
				const baseOptions = compacted ? { ...options, expanded: true } : options;
				const inner = frameBase(
					() => base?.renderResult?.(shown, baseOptions, resultOnCall ? withoutBackground(theme) : theme, baseContext),
					() => new Text(resultFallback(shown.content, theme, options.expanded), 0, 0),
				);
				memory.byteflyBaseResult = inner;
				// A tool's own leading spacer would open the body with a gap, so drop it. A list
				// result draws its preview and names the rest; expanding lifts the cap.
				return new ToolBlock(inner, pad.resolve(context.outputPad), {
					trimLeading: true,
					rail: statusRail(theme, context, rail.resolve()),
					// The note is painted and names the key, so the frame needs the theme even
					// though the result half retypes nothing.
					theme,
					maxLines: compacted && !options.expanded ? RESULT_PREVIEW_LINES : undefined,
				});
			},
		};
	});
}
