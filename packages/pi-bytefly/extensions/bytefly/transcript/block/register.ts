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
 *
 * The module map: `./policy.ts` holds one descriptor per special tool, `./row-state.ts`
 * holds the row's typed share between call and result, `./outcome.ts` owns host outcome
 * parsing, `./ansi.ts` owns call-line rewriting, and `./diff.ts` draws the edit grid.
 */

import { homedir } from "node:os";
import type { ExtensionAPI, Theme, ThemeBg } from "@earendil-works/pi-coding-agent";
import { type Component, Container, Text } from "@earendil-works/pi-tui";
import { EditBlock, type EditBlockSource, type EditPreview } from "./diff.ts";
import { displayPath } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { errorLine, messageText, ToolCallText } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { createRailSource, railGlyph, type RailSource } from "../../chrome.ts";
import { createPadStore, type PadSource } from "../../pad.ts";
import { SuffixedCall, ToolBlock } from "./component.ts";
import { BLOCK_CONFIG, RESULT_PREVIEW_LINES, type BlockStatus } from "./config.ts";
import { callFallback, resultFallback } from "./fallback.ts";
import {
	listSummary,
	outcomeSuffix,
	shellOutcome,
	shellOutcomeParts,
	shellResultForBase,
	writeOutcome,
	writeOutcomeParts,
	type ListSummary,
} from "./outcome.ts";
import { policyFor } from "./policy.ts";
import { rowStateOf, type RowState } from "./row-state.ts";

/** The suffix a settled list result puts on its call line, in the subject role. */
function countSuffix(theme: Theme, summary: ListSummary | undefined): string {
	if (summary === undefined) return "";
	const plural = summary.noun === "entry" ? "entries" : `${summary.noun}s`;
	const label = summary.count === 1 ? summary.noun : plural;
	return paint(theme, "meta", `${SEPARATORS.item}${summary.count} ${label}`);
}

/** One tool's call-line suffix in the active theme, from the row's settled or running state. */
function callSuffix(policy: ReturnType<typeof policyFor>, row: RowState, theme: Theme): string {
	if (policy.compacted) return countSuffix(theme, row.list);
	if (policy.shell) {
		return row.shell === undefined ? "" : outcomeSuffix(theme, shellOutcomeParts(row.shell));
	}
	if (policy.write) return outcomeSuffix(theme, writeOutcomeParts(row.write));
	return "";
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
	row: RowState,
	context: { expanded: boolean; isPartial: boolean; durationMs: number | undefined },
	preview: EditPreview | undefined,
): EditBlockSource {
	return {
		diff: () => row.edit.diff,
		preview: () => (context.isPartial ? preview : undefined),
		error: () => (context.isPartial ? undefined : row.edit.error),
		path: () => row.edit.path ?? "",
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

/** A fresh inert render state: the shell result base must draw no timer row of its own. */
function shellInertState(): Record<string, unknown> {
	return {};
}

/** The painted rail glyph for a row's state: running spends the accent, a failure red. */
function statusRail(theme: Theme, context: { isPartial: boolean; isError: boolean }, glyph: string): string {
	const status: BlockStatus = context.isPartial ? "info" : context.isError ? "bad" : "ok";
	return railGlyph(theme, BLOCK_CONFIG.roles[status], glyph);
}

/** Which half of a row's renderer failed. */
export type RenderFailurePhase = "call" | "result";

/** Receives an unexpected base renderer failure; tests inject a sink, the default warns. */
export type RenderFailureReporter = (toolName: string, phase: RenderFailurePhase, error: unknown) => void;

function defaultRenderFailure(toolName: string, phase: RenderFailurePhase, error: unknown): void {
	const message = error instanceof Error ? error.message : String(error);
	process.emitWarning(`tool-block ${phase} renderer failed for ${toolName}: ${message}`);
}

/** Streaming and incomplete arguments are expected to make a base renderer throw. */
function toleratesBaseFailure(context: { isPartial?: boolean; argsComplete?: boolean }): boolean {
	return context.isPartial === true || context.argsComplete === false;
}

/**
 * Call the base renderer, falling back to the frame's own line when it throws.
 *
 * A base can throw on a partial (still-streaming) argument; that is tolerated silently so
 * the frame stays in charge of the pad. Any other failure is reported and then falls back,
 * so a real break is visible instead of silently becoming a style downgrade.
 */
function frameBase(
	toolName: string,
	phase: RenderFailurePhase,
	context: { isPartial?: boolean; argsComplete?: boolean },
	reportFailure: RenderFailureReporter,
	render: () => Component | undefined,
	fallback: () => Component,
): Component {
	try {
		return render() ?? fallback();
	} catch (error) {
		if (!toleratesBaseFailure(context)) reportFailure(toolName, phase, error);
		return fallback();
	}
}

/** Register the resolver that frames every tool block with the bytefly indent. */
export function registerToolBlocks(
	pi: ExtensionAPI,
	pad: PadSource = createPadStore(),
	rail: RailSource = createRailSource(),
	reportFailure: RenderFailureReporter = defaultRenderFailure,
): void {
	const inertThemes = new WeakMap<Theme, Theme>();
	/** A theme whose `bg` is inert, cached per theme: the transcript has no bands. */
	const inertTheme = (theme: Theme): Theme => {
		let suppressed = inertThemes.get(theme);
		if (suppressed === undefined) {
			const facade = Object.create(theme) as Theme;
			facade.bg = (_color: ThemeBg, text: string) => text;
			inertThemes.set(theme, facade);
			suppressed = facade;
		}
		return suppressed;
	};
	pi.registerToolRenderer((toolName, next) => {
		const base = next();
		return {
			renderShell: "self",
			renderCall: (args, theme, context) => {
				const row = rowStateOf(context.state);
				const policy = policyFor(toolName);
				const resultOnCall = policy.resultOnCall;
				if (policy.packDrawn) {
					// The pack draws this header itself, so the spelling is applied here rather than
					// on a line the base rendered — one rule, two drawings. The host renderer still
					// runs for its live preview, which the pack draws through its own grid.
					const raw = editPath(args);
					row.edit.path = raw === "" ? "" : displayPath(raw, context.cwd, homedir());
					let hostCall: Component | undefined;
					try {
						hostCall = base?.renderCall?.(args, theme, {
							...context,
							outputPad: 0,
							lastComponent: row.base.call,
						});
					} catch (error) {
						if (!toleratesBaseFailure(context)) reportFailure(toolName, "call", error);
						hostCall = undefined;
					}
					row.base.call = hostCall;
					const preview = editPreviewOf(hostCall);
					return new ToolBlock(
						new EditBlock(theme, editSource(row, context, preview)),
						pad.resolve(context.outputPad),
						{
							headline: true,
							trimLeading: true,
							toolName,
							theme,
							rail: statusRail(theme, context, rail.resolve()),
							bodyClip: "…",
						},
					);
				}
				const inner = frameBase(
					toolName,
					"call",
					context,
					reportFailure,
					() =>
						base?.renderCall?.(args, resultOnCall ? inertTheme(theme) : theme, {
							...context,
							outputPad: 0,
							lastComponent: row.base.call,
						}),
					() => new ToolCallText(callFallback(toolName, args, theme, context.expanded)),
				);
				row.base.call = inner;
				const framed =
					policy.compacted || policy.shell || policy.write
						? new SuffixedCall(inner, () => callSuffix(policy, row, theme))
						: inner;
				// The call's own first line is the block's headline; the frame drops the
				// blank edges a self-shell `Box` (`edit`) pads itself with. A tool whose
				// call body is its result (`edit`, `write`) rails that body.
				return new ToolBlock(framed, pad.resolve(context.outputPad), {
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
				const row = rowStateOf(context.state);
				const policy = policyFor(toolName);
				const resultOnCall = policy.resultOnCall;
				if (policy.packDrawn) {
					// The call frame draws the grid or the folded error and is rebuilt from this
					// state; a copy under it would be the same change twice.
					if (!options.isPartial) {
						if (context.isError) {
							row.edit.error = messageText(result).trim() || undefined;
							row.edit.diff = undefined;
						} else {
							const settled = editDiff(result);
							if (settled !== undefined) {
								row.edit.diff = settled;
								row.edit.error = undefined;
							}
						}
					}
					return new Container();
				}
				if (policy.foldedError && context.isError) {
					const inner = new Text(errorLine(theme, messageText(result), options.expanded), 0, 0);
					return new ToolBlock(inner, pad.resolve(context.outputPad), {
						trimLeading: true,
						rail: statusRail(theme, context, rail.resolve()),
						theme,
					});
				}

				const compacted = policy.compacted;
				const summary = compacted && !options.isPartial && !context.isError ? listSummary(toolName, result) : undefined;
				if (compacted) row.list = summary;
				if (policy.shell) {
					row.shell = shellOutcome(result, {
						isPartial: options.isPartial,
						isError: context.isError,
						durationMs: context.durationMs,
					});
				}
				if (policy.write) {
					row.write = writeOutcome(context.args, {
						isPartial: options.isPartial,
						isError: context.isError,
					});
				}
				const isShell = policy.shell;
				const shown = isShell ? shellResultForBase(result, options.isPartial) : result;
				const baseContext = isShell
					? {
							...context,
							outputPad: 0,
							lastComponent: row.base.result,
							state: shellInertState(),
							durationMs: undefined,
						}
					: {
							...context,
							outputPad: 0,
							lastComponent: row.base.result,
						};
				// A compacted list's base draws its cap, not the frame's: render it expanded and let
				// the frame own the one cap, so the note counts the rendered rows at this width.
				const baseOptions = compacted ? { ...options, expanded: true } : options;
				const inner = frameBase(
					toolName,
					"result",
					{ isPartial: options.isPartial, argsComplete: context.argsComplete },
					reportFailure,
					() => base?.renderResult?.(shown, baseOptions, resultOnCall ? inertTheme(theme) : theme, baseContext),
					() => new Text(resultFallback(shown.content, theme, options.expanded), 0, 0),
				);
				row.base.result = inner;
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
