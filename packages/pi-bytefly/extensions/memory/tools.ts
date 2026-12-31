/**
 * Model-facing registration for the `memory` tool.
 *
 * One singleton tool with an action switch, like `job`: `add`, `update`,
 * `forget` and `merge` mutate one scope, `list` reads both. Validation failures come back as
 * an error result carrying the unchanged notes, so the model can retry without
 * corrupting a store. An `add` that lands on a live key supersedes that value and answers
 * with what it replaced; an `add` that duplicates a note is a no-op that names it.
 */

import type { JsonValue } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { MEMORY_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { expandHint } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import {
	callLine,
	detailsOrLine,
	reuseLines,
	textRows as sharedTextRows,
	toolDetails,
	type WidthLine,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { formatCallText, formatResultText, noteRow, scopeLabel } from "./format.ts";
import { findNote } from "./record.ts";
import type { MemoryRuntime } from "./runtime.ts";
import {
	MemoryParams,
	MemoryResult,
	normalizeAction,
	normalizeEntryText,
	normalizeKey,
	normalizeKind,
	normalizeNoteSelector,
	normalizeScope,
	normalizeTtl,
	type MemoryArgs,
} from "./schema.ts";
import { ACTION_FIELDS, type MemoryDetails, type MemoryNote, type MemoryScope } from "./types.ts";

/** The shared row splitter, with each line sanitized before it is drawn. */
function textRows(text: string, fold: "clip" | "wrap"): WidthLine[] {
	return sharedTextRows(text, fold).map((row) => ({ text: sanitizeLine(row.text), fold }));
}

export const TOOL_NAME = MEMORY_TOOL;

/** The notes as a reader sees them: handle, text, kind and key where they are not the default. */
function rows(runtime: MemoryRuntime): { project: string[]; global: string[] } {
	const entries = runtime.entries();
	return { project: entries.project.map(noteRow), global: entries.global.map(noteRow) };
}

/** JSON-safe mirror of the details for `structuredContent`. */
function toStructuredContent(details: MemoryDetails): Record<string, JsonValue> {
	const content: Record<string, JsonValue> = {
		action: details.action,
		scope: details.scope,
		project: details.project,
		global: details.global,
		changed: details.changed,
	};
	if (details.entry !== undefined) content.entry = details.entry;
	if (details.to !== undefined) content.to = details.to;
	if (details.second !== undefined) content.second = details.second;
	if (details.id !== undefined) content.id = details.id;
	if (details.key !== undefined) content.key = details.key;
	if (details.kind !== undefined) content.kind = details.kind;
	if (details.expires !== undefined) content.expires = details.expires;
	if (details.existing !== undefined) content.existing = details.existing;
	if (details.error !== undefined) content.error = details.error;
	if (details.superseded !== undefined) {
		const superseded: Record<string, JsonValue> = { key: details.superseded.key, text: details.superseded.text };
		if (details.superseded.id !== undefined) superseded.id = details.superseded.id;
		if (details.superseded.by !== undefined) superseded.by = details.superseded.by;
		content.superseded = superseded;
	}
	return content;
}

/**
 * Build the tool result for one call. A rejected call carries the unchanged
 * notes and is marked `isError`; nothing was written.
 */
async function memoryResult(details: MemoryDetails, error?: string) {
	const { failedResult, textResult } = await import("@gavin-hu/pi-bytefly/lib/host/tool-result.ts");
	const full: MemoryDetails = error === undefined ? details : { ...details, error };
	const text = formatResultText(full, true);
	const structuredContent = toStructuredContent(full);
	return error === undefined ? textResult(text, full, structuredContent) : failedResult(text, full, structuredContent);
}

/** What a written record says about itself, for the details and the answer. */
function wrote(note: MemoryNote | undefined): Pick<MemoryDetails, "id" | "key" | "kind" | "expires"> {
	if (note === undefined) return {};
	return {
		...(note.id === undefined ? {} : { id: note.id }),
		...(note.key === undefined ? {} : { key: note.key }),
		...(note.kind === undefined ? {} : { kind: note.kind }),
		...(note.expires === undefined ? {} : { expires: note.expires }),
	};
}

export function registerTools(pi: ExtensionAPI, runtime: MemoryRuntime): void {
	pi.registerTool({
		name: TOOL_NAME,
		label: "Memory",
		description:
			"Short durable notes recalled automatically in later sessions, scoped to this project (the default) or " +
			"globally, and injected before each run.",
		promptSnippet: "Add, update, forget, merge, or list a durable note recalled in later sessions.",
		promptGuidelines: [
			"Use memory for short, durable facts the user asks you to remember; one fact per call, and merge duplicates instead of stacking near-copies.",
			"Name a `key` for a belief that changes over time, so a later add supersedes the old value instead of stacking a version.",
			'Use "global" only for facts that hold outside this repository.',
		],
		parameters: MemoryParams,
		outputSchema: MemoryResult,
		annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
		executionMode: "sequential",

		async execute(_toolCallId, params, _signal, _onUpdate) {
			// The notes in hand before the action reads them: a tool call can arrive before the
			// session's store read has landed, and an empty store would read as "no notes".
			await runtime.ready();
			runtime.refresh();
			const args = params as MemoryArgs;
			let action: MemoryDetails["action"];
			let scope: MemoryScope;
			try {
				action = normalizeAction(args.action);
				scope = normalizeScope(args.scope);
			} catch (error) {
				return await memoryResult(
					{ action: "list", scope: "project", ...rows(runtime), changed: false },
					messageOf(error),
				);
			}
			// Before the store is read or written: a field this action never reads would otherwise be
			// dropped in silence, and the caller could not tell what was recorded from what was ignored.
			const { strayField } = await import("@gavin-hu/pi-bytefly/lib/host/stray-fields.ts");
			const stray = strayField(action, args, ACTION_FIELDS);
			if (stray !== undefined) {
				return await memoryResult({ action, scope, ...rows(runtime), changed: false }, stray);
			}

			try {
				if (action === "list") {
					return await memoryResult({ action, scope, ...rows(runtime), changed: false });
				}
				if (action === "merge") {
					const first = normalizeNoteSelector(args.first, "first");
					const second = normalizeNoteSelector(args.second, "second");
					const merged = normalizeEntryText(args.merged, "merged");
					if (first === second) {
						// The store's transform would answer false for a note merged with itself, and
						// the message would claim two notes were missing. Refuse it as what it is.
						return await memoryResult(
							{ action, scope, ...rows(runtime), changed: false, entry: first, second },
							`A merge needs two different notes; "${first}" was named twice.`,
						);
					}
					const notes = runtime.entries();
					const head = findNote(notes[scope], first);
					const tail = findNote(notes[scope], second);
					if (head !== undefined && head === tail) {
						return await memoryResult(
							{ action, scope, ...rows(runtime), changed: false, entry: first, second },
							`A merge needs two different notes; "${first}" and "${second}" name the same note.`,
						);
					}
					const note = await runtime.merge(scope, first, second, merged);
					if (note === undefined) {
						return await memoryResult(
							{ action, scope, ...rows(runtime), changed: false, entry: first, to: merged, second },
							`No ${scopeLabel(scope)} memory notes match both "${first}" and "${second}".`,
						);
					}
					return await memoryResult({
						action,
						scope,
						...rows(runtime),
						changed: true,
						entry: first,
						to: merged,
						second,
						...wrote(note),
					});
				}
				const text = action === "add" ? normalizeEntryText(args.note, "note") : normalizeNoteSelector(args.text);
				if (action === "add") {
					const kind = normalizeKind(args.kind);
					const key = normalizeKey(args.key);
					const ttlDays = normalizeTtl(args.ttl);
					if (ttlDays !== undefined && kind !== "status") {
						return await memoryResult(
							{ action, scope, ...rows(runtime), changed: false, entry: text },
							'ttl applies only to a "status" note; name both, or neither.',
						);
					}
					const result = await runtime.add(scope, {
						text,
						...(key === undefined ? {} : { key }),
						...(kind === undefined ? {} : { kind }),
						...(ttlDays === undefined ? {} : { ttlDays }),
					});
					return await memoryResult({
						action,
						scope,
						...rows(runtime),
						changed: result.changed,
						entry: text,
						...wrote(result.note),
						...(result.existing === undefined ? {} : { existing: result.existing }),
						...(result.superseded === undefined ? {} : { superseded: result.superseded }),
					});
				}
				if (action === "update") {
					const to = normalizeEntryText(args.to, "to");
					const kind = normalizeKind(args.kind);
					const ttlDays = normalizeTtl(args.ttl);
					const notes = runtime.entries();
					const target = findNote(notes[scope], text);
					if (ttlDays !== undefined && (kind ?? target?.kind ?? "fact") !== "status") {
						return await memoryResult(
							{ action, scope, ...rows(runtime), changed: false, entry: text, to },
							'ttl applies only to a "status" note; name both, or neither.',
						);
					}
					const result = await runtime.update(scope, text, {
						to,
						...(kind === undefined ? {} : { kind }),
						...(ttlDays === undefined ? {} : { ttlDays }),
					});
					if (!result.changed) {
						if (result.existing !== undefined) {
							return await memoryResult({ action, scope, ...rows(runtime), changed: false, entry: text, to });
						}
						// `update` refuses an untrusted project before it writes, so a miss that
						// reaches here is real: name the other scope when that is why it missed.
						const other: MemoryScope = scope === "project" ? "global" : "project";
						const elsewhere =
							findNote(notes[other], text) === undefined ? "" : ` (it is in ${scopeLabel(other)} memory)`;
						return await memoryResult(
							{ action, scope, ...rows(runtime), changed: false, entry: text, to },
							`No ${scopeLabel(scope)} memory note matches: ${text}${elsewhere}`,
						);
					}
					return await memoryResult({
						action,
						scope,
						...rows(runtime),
						changed: true,
						entry: text,
						to,
						...wrote(result.note),
					});
				}
				const changed = await runtime.forget(scope, text);
				if (!changed) {
					return await memoryResult(
						{ action, scope, ...rows(runtime), changed: false, entry: text },
						`No ${scopeLabel(scope)} memory note matches: ${text}`,
					);
				}
				return await memoryResult({ action, scope, ...rows(runtime), changed, entry: text });
			} catch (error) {
				return await memoryResult({ action, scope, ...rows(runtime), changed: false }, messageOf(error));
			}
		},

		renderCall(args, theme, context) {
			const body = formatCallText(
				args as { action?: unknown; text?: unknown; note?: unknown; to?: unknown; scope?: unknown; key?: unknown },
			);
			return callLine(theme, context.lastComponent, TOOL_NAME, body, "end", context.argsComplete);
		},

		renderResult(result, { expanded }, theme, context) {
			const outcome = detailsOrLine(theme, result, expanded, toolDetails<MemoryDetails>(result.details));
			if ("line" in outcome) return reuseLines(context.lastComponent, textRows(outcome.line, "clip"));
			return reuseLines(
				context.lastComponent,
				textRows(formatResultText(outcome.details, expanded, expandHint(theme)), "wrap"),
			);
		},
	});
}
