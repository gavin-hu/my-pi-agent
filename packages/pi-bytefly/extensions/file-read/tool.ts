/**
 * The `read_doc` tool.
 *
 * Reads a local `.pdf`, `.docx`, or `.xlsx` file and returns its extracted text,
 * pageable with `startIndex`/`maxChars`. The format table in `formats.ts` decides
 * which extractor runs in the extraction worker; no external tools are required.
 * A relative path resolves against the effective working root and an absolute one
 * may sit anywhere, so a file another extension wrote outside the checkout is
 * readable; the worker always receives the symlink-resolved path.
 *
 * Extracted text is cached in this extension's closure by resolved path and stat
 * stamp, so paging through one file parses it once and a rewritten file is read
 * again.
 */

import { stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { effectiveCwdOf } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { routeRule } from "@gavin-hu/pi-bytefly/lib/host/routing.ts";
import { failedResult } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { realPathOfNearest } from "@gavin-hu/pi-bytefly/lib/host/real-path.ts";
import { elapsedSuffix, startToolProgress, syncElapsedTimer } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool-clock.ts";
import { reuseCallText, reuseLines } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { isFormatEnabled, loadConfig } from "./config.ts";
import { extractInWorker } from "./extract/worker-client.ts";
import { detectFormat, supportedExtensions, unsupportedHint, type ReadFormat } from "./formats.ts";
import { formatPage } from "./paging.ts";
import { formatReadCall, formatReadResult } from "./render.ts";
import { ReadParams, ReadToolOutput, TOOL_NAME, type ReadArgs, type ReadResult } from "./schema.ts";

/** Resolve a request path against `root`, canonicalized so the parser reads the real file. */
function resolveReadPath(root: string, rawPath: string): { display: string; abs: string } {
	// Resolve on the raw path; sanitize only the displayed string, so a
	// pathological control character cannot hide a path or forge a transcript line.
	const trimmed = rawPath.trim();
	if (!trimmed) throw new Error("path is required.");
	const candidate = isAbsolute(trimmed) ? trimmed : join(root, trimmed);
	return { display: sanitizeLine(trimmed), abs: realPathOfNearest(candidate) };
}

interface FileInfo {
	size: number;
	/** Identity of this file content as `stat` reports it; a changed value invalidates the cache. */
	stamp: string;
}

/** Stat the file and raise a model-readable error for a missing/unreadable target. */
async function statFile(abs: string, display: string, maxFileBytes: number, tool: string): Promise<FileInfo> {
	let info: Awaited<ReturnType<typeof stat>>;
	try {
		info = await stat(abs);
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code === "ENOENT") throw new Error(`File not found: ${display}`);
		if (code === "EACCES") throw new Error(`Permission denied: ${display}`);
		throw error;
	}
	if (!info.isFile()) throw new Error(`Not a file: ${display}`);
	if (info.size > maxFileBytes) {
		throw new Error(`File is ${info.size} bytes, larger than the ${maxFileBytes}-byte limit for ${tool}.`);
	}
	return {
		size: info.size,
		stamp: `${info.dev}:${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}`,
	};
}

/** One extraction request, as a test seam sees it. */
export interface ExtractionRequest {
	format: ReadFormat;
	/** Absolute, symlink-resolved file path. */
	path: string;
	/** Path as the model wrote it, sanitized for messages. */
	display: string;
	timeoutMs: number;
	signal?: AbortSignal;
}

export type ExtractionRunner = (request: ExtractionRequest) => Promise<string>;

/** Test seams: replace the extraction runner or the configured `file-read.extractTimeoutMs`. */
export interface ReadToolDeps {
	extract?: ExtractionRunner;
	timeoutMs?: number;
}

const MAX_CACHE_ENTRIES = 4;
const MAX_CACHE_CHARS = 8_000_000;

interface CachedText {
	stamp: string;
	text: string;
}

export function registerReadTool(pi: ExtensionAPI, deps: ReadToolDeps = {}): void {
	const cache = new Map<string, CachedText>();
	let cachedChars = 0;
	const recall = (abs: string, stamp: string): string | undefined => {
		const hit = cache.get(abs);
		if (!hit) return undefined;
		if (hit.stamp !== stamp) {
			cache.delete(abs);
			cachedChars -= hit.text.length;
			return undefined;
		}
		cache.delete(abs);
		cache.set(abs, hit);
		return hit.text;
	};
	const remember = (abs: string, stamp: string, text: string): void => {
		const previous = cache.get(abs);
		if (previous) {
			cache.delete(abs);
			cachedChars -= previous.text.length;
		}
		if (text.length > MAX_CACHE_CHARS) return;
		cache.set(abs, { stamp, text });
		cachedChars += text.length;
		for (const [key, entry] of cache) {
			if (cache.size <= MAX_CACHE_ENTRIES && cachedChars <= MAX_CACHE_CHARS) break;
			cache.delete(key);
			cachedChars -= entry.text.length;
		}
	};
	const extract: ExtractionRunner =
		deps.extract ??
		((request) =>
			extractInWorker(request.format.id, request.path, {
				timeoutMs: request.timeoutMs,
				timeoutMessage:
					`Extraction of ${request.display} did not finish within ${request.timeoutMs} ms (file-read.extractTimeoutMs). ` +
					`The ${request.format.id.toUpperCase()} parser was stopped; raise the limit or read a smaller file.`,
				signal: request.signal,
			}));

	pi.registerTool({
		name: TOOL_NAME,
		label: "Read document",
		description:
			"Read a local PDF, DOCX, or XLSX file and return its extracted text, pageable with startIndex/maxChars. " +
			"Text only: tables, images, and formatting are dropped, an .xlsx read emits one [Sheet] heading per " +
			"worksheet followed by tab-separated displayed values, and a scanned or image-only PDF has no text " +
			"layer (there is no OCR). Extraction runs in a worker thread, so no external tools are needed; a read " +
			"that outlasts file-read.extractTimeoutMs stops the worker and fails with the limit named.",
		promptSnippet: "Read a PDF, DOCX, or XLSX as text, paged with startIndex/maxChars.",
		promptGuidelines: [routeRule(TOOL_NAME)],
		parameters: ReadParams,
		outputSchema: ReadToolOutput,
		exposure: "deferred",
		annotations: { readOnlyHint: true, openWorldHint: false },

		async execute(_toolCallId, params, signal, onUpdate, ctx) {
			try {
				const args = params as ReadArgs;
				const config = loadConfig(ctx.cwd);
				const root = effectiveCwdOf(ctx);
				const { display, abs } = resolveReadPath(root, args.path);

				const format = detectFormat(display);
				if (!format) {
					const hint = unsupportedHint(display);
					if (hint) throw new Error(hint);
					throw new Error(
						`Unsupported file format for ${TOOL_NAME}. Supported extensions: ${supportedExtensions().join(", ")}.`,
					);
				}
				if (!isFormatEnabled(config, format)) {
					throw new Error(
						`${format.id.toUpperCase()} extraction is disabled in the bytefly.json file-read section (file-read.formats.${format.id} = false).`,
					);
				}

				const info = await statFile(abs, display, config.maxFileBytes, TOOL_NAME);
				const timeoutMs = deps.timeoutMs ?? config.extractTimeoutMs;
				let text = recall(abs, info.stamp);
				if (text === undefined) {
					startToolProgress(onUpdate);
					text = await extract({ format, path: abs, display, timeoutMs, signal });
					remember(abs, info.stamp, text);
				}

				const startIndex = args.startIndex ?? 0;
				const maxChars = Math.min(config.maxChars, args.maxChars ?? config.maxChars);
				const formatted = formatPage({
					tool: TOOL_NAME,
					path: display,
					format: format.id,
					bytes: info.size,
					text,
					startIndex,
					maxChars,
				});

				const result: ReadResult = {
					path: display,
					format: format.id,
					bytes: info.size,
					chars: formatted.chars,
					startIndex,
					nextIndex: formatted.nextIndex,
					truncated: formatted.truncated,
					text: formatted.body,
				};

				return {
					content: [{ type: "text", text: formatted.text }],
					details: result,
					structuredContent: result,
				};
			} catch (error) {
				if (signal?.aborted) throw error;
				const message = error instanceof Error ? error.message : String(error);
				return failedResult(`Error: ${message}`, { error: message }, { error: message });
			}
		},

		renderCall(args, theme, context) {
			const cwd = context?.cwd ?? process.cwd();
			const text = reuseCallText(context?.lastComponent, "", "middle");
			text.setText(
				formatReadCall(TOOL_NAME, args as ReadArgs, theme, { cwd, argsComplete: context?.argsComplete ?? true }),
			);
			return text;
		},

		renderResult(result, options, theme, context) {
			const startedAt = syncElapsedTimer(options.isPartial, context);
			const progress = options.isPartial && startedAt !== undefined ? elapsedSuffix(theme, Date.now() - startedAt) : "";
			const isError = context?.isError ?? result.isError ?? false;
			return reuseLines(
				context?.lastComponent,
				formatReadResult(
					{ content: result.content, details: result.details, isError },
					{ ...options, progress },
					theme,
				),
			);
		},
	});
}
