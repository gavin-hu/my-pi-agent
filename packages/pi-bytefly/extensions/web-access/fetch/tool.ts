/**
 * The `web_fetch` tool.
 *
 * A native-fetch GET/POST with HTML turned into readable Markdown-ish text,
 * optional PDF text extraction, `startIndex`/`maxChars` paging, and
 * `find` for passage search. Redirects are followed with every hop
 * SSRF-checked, and pages are cached in an instance created per registration
 * and cleared on `session_start`/`session_shutdown`; the `fetch` section of
 * `bytefly.json` (the `web-access.fetch` section) configures it.
 *
 * One budget bounds the whole call — resolve, read, extract, format — so the
 * section's `timeoutMs` is a ceiling a person can wait for, and a failure names
 * the stage it lost to rather than one request's timeout.
 */

import { createPageCache, type PageCache } from "./cache.ts";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import type { Budget } from "@gavin-hu/pi-bytefly/lib/host/budget.ts";
import { formatTokens } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { WEB_FETCH_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { cells } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import {
	errorLine,
	elapsedSuffix,
	rejectionLine,
	reuseBuilding,
	reuseCallText,
	reuseLines,
	startToolProgress,
	streamingCallText,
	syncElapsedTimer,
	toolCallTitle,
	type WidthLine,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { separatorInk } from "@gavin-hu/pi-bytefly/lib/surface/tui/rows.ts";
import { ARROW, expandHint } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { charLength } from "../text.ts";
import { oneLine } from "../transcript.ts";
import type { WebFetchConfig } from "./config.ts";
import type { Passage } from "./find.ts";
import type { FetchDeps, PageResult } from "./page.ts";
import { resolveRequest, WebFetchOutput, WebFetchParams, type FetchResponse, type WebFetchArgs } from "./schema.ts";
import type { FetchRequest } from "./types.ts";
import { loadFetchConfig } from "../config.ts";

/** One row per line of a multi-line string, split before the width kit clips it. */
function textRows(text: string): WidthLine[] {
	if (text === "") return [];
	return text.split("\n").map((line) => ({ text: line }));
}

/** Rows of fetched text or find passages shown in the expanded body. */
export const BODY_ROWS = 20;

/** The page text, or the find matches as numbered rows; untrusted lines, one per row. */
function bodyLines(page: FetchResponse): string[] {
	if (page.matches.length > 0) {
		return page.matches.map((match, index) => `${index + 1}. [offset ${match.offset}] ${match.passage}`);
	}
	return page.text.split("\n");
}

/** Sanitize the body's lines and cap them to the row budget, counting what is hidden. */
function previewRows(lines: readonly string[], maxRows: number): { rows: string[]; more: number } {
	const clean = lines.map((line) => oneLine(line));
	let end = clean.length;
	while (end > 0 && clean[end - 1] === "") end--;
	const kept = clean.slice(0, Math.min(end, maxRows));
	return { rows: kept, more: Math.max(0, end - kept.length) };
}

export const TOOL_NAME = WEB_FETCH_TOOL;

/** The budget module's shape, named once: the entry defers it, so this is a type read of it. */
type BudgetModule = typeof import("@gavin-hu/pi-bytefly/lib/host/budget.ts");

/**
 * The call budget, the entry's one deferral of it.
 *
 * Both tools build one budget per call and dispose it in `finally`, and `web_search` awaits this
 * rather than naming the module a second time. The registry caches a dynamic import, so the other
 * half pays no second load, and no memo sits beside this one.
 */
export function loadBudget(): Promise<BudgetModule> {
	return import("@gavin-hu/pi-bytefly/lib/host/budget.ts");
}

/** The host shown while a fetch is in flight, or `page` for an unparseable URL. */
function hostOf(raw: string | undefined): string {
	try {
		return new URL(raw ?? "").hostname || "page";
	} catch {
		return "page";
	}
}

/** Extra `web_fetch` dependencies: the shared `FetchDeps` plus the page cache. */
interface FetchToolDeps extends FetchDeps {
	cache?: PageCache;
}

interface LoadedPage {
	page: PageResult;
	cached: boolean;
	fetchedAt: string;
}

/** Fetch one URL, serving from and populating the page cache when allowed. */
async function loadPage(
	url: string,
	request: FetchRequest,
	config: WebFetchConfig,
	budget: Budget,
	deps: FetchDeps,
	cache: PageCache,
): Promise<LoadedPage> {
	// The page loader is the call's, not registration's: the schema and the
	// renderers above never need it, so a listing loads neither it nor its
	// extract/ssrf/PDF subtree.
	const { runFetch } = await import("./page.ts");
	const cacheable = config.cacheEnabled && request.cacheable && !request.refresh;
	const cachedEntry = cacheable ? cache.get(url, config.cacheTtlMs) : undefined;
	if (cachedEntry) return { page: cachedEntry, cached: true, fetchedAt: cachedEntry.fetchedAt };

	const page = await runFetch(url, request, config, budget, deps);
	const fetchedAt = new Date().toISOString();
	if (config.cacheEnabled && request.cacheable) {
		cache.set(
			url,
			{ ...page, fetchedAt, storedAt: Date.now(), bytes: new TextEncoder().encode(page.text).length },
			{ maxEntries: config.cacheMaxEntries, maxBytes: config.cacheMaxBytes },
		);
	}
	return { page, cached: false, fetchedAt };
}

/** Build the response entry and model-facing text for one fetched page. */
async function pageResult(
	loaded: LoadedPage,
	request: FetchRequest,
	budget: Budget,
): Promise<{ response: FetchResponse; text: string }> {
	const { page, cached, fetchedAt } = loaded;
	const finding = request.find.length > 0;

	// Formatting is synchronous, so it cannot be raced: it is checked before it starts,
	// and a page whose budget ran out while extracting is never handed on as a result.
	budget.stage("format");

	let formatted: { body: string; text: string; truncated: boolean };
	let nextIndex: number;
	let matches: Passage[] = [];
	let matchesTruncated = false;

	if (finding) {
		const { findPassages } = await import("./find.ts");
		const { formatMatches } = await import("./format.ts");
		// Request one extra so a full list proves more hits exist; only the cap is shown.
		const found = findPassages(page.text, request.find, {
			mode: request.mode,
			contextChars: request.contextChars,
			maxMatches: request.maxMatches + 1,
		});
		const cappedByMaxMatches = found.length > request.maxMatches;
		const rendered = formatMatches({
			finalUrl: page.finalUrl,
			title: page.title,
			status: page.status,
			contentType: page.contentType,
			matches: cappedByMaxMatches ? found.slice(0, request.maxMatches) : found,
			find: request.find,
			maxChars: request.maxChars,
			cappedByMaxMatches,
		});
		formatted = rendered;
		matches = rendered.included;
		matchesTruncated = rendered.truncated;
		// Find results are not paged, so the caller keeps reading from the same offset.
		nextIndex = request.startIndex;
	} else {
		const { formatPage } = await import("./format.ts");
		const paged = formatPage({
			finalUrl: page.finalUrl,
			title: page.title,
			status: page.status,
			contentType: page.contentType,
			text: page.text,
			startIndex: request.startIndex,
			maxChars: request.maxChars,
		});
		formatted = paged;
		nextIndex = paged.nextIndex;
	}

	const response: FetchResponse = {
		url: page.url,
		finalUrl: page.finalUrl,
		title: page.title,
		status: page.status,
		contentType: page.contentType,
		text: formatted.body,
		totalChars: charLength(page.text),
		startIndex: request.startIndex,
		nextIndex,
		truncated: formatted.truncated,
		cached,
		matches,
		matchesTruncated,
		fetchedAt,
	};
	return { response, text: formatted.text };
}

/** Build the response entry and text for a failed URL. */
function fetchErrorResult(url: string, startIndex: number, message: string): { response: FetchResponse; text: string } {
	return {
		response: {
			url,
			finalUrl: url,
			title: "",
			status: 0,
			contentType: "",
			text: "",
			totalChars: 0,
			startIndex,
			nextIndex: startIndex,
			truncated: false,
			cached: false,
			matches: [],
			matchesTruncated: false,
			fetchedAt: new Date().toISOString(),
			error: message,
		},
		text: `ERROR: ${message}`,
	};
}

export function registerFetchTool(pi: ExtensionAPI, deps: FetchToolDeps = {}): void {
	const { cache: injectedCache, ...fetchDeps } = deps;
	const cache = injectedCache ?? createPageCache();
	// One cache per registration: clear on start and shutdown so no page outlives a session.
	const clearCache = () => cache.clear();
	pi.on("session_start", clearCache);
	pi.on("session_shutdown", clearCache);

	pi.registerTool({
		name: TOOL_NAME,
		label: "Web fetch",
		description:
			"Fetch a URL and return readable text (HTML converted with links preserved; PDFs text-extracted " +
			"when unpdf is installed). Supports GET/POST, paging, and `find`. Every redirect hop is checked against " +
			"private/internal addresses, which are refused.",
		promptSnippet: "Fetch URLs and read their page text; optionally find passages.",
		promptGuidelines: [
			"Use web_fetch for a URL's full content, not just a snippet.",
			"Pass `find` to locate specific passages cheaply, then use startIndex to read around a hit.",
			"When truncated, call again with the suggested startIndex.",
		],
		parameters: WebFetchParams,
		outputSchema: WebFetchOutput,
		exposure: "deferred",
		annotations: { readOnlyHint: true, openWorldHint: true },
		// No executionMode: sibling fetches are independent reads, and the page cache
		// tolerates concurrent updates.

		async execute(_toolCallId, params, signal, onUpdate, ctx) {
			const raw = (params ?? {}) as WebFetchArgs;
			const rawUrl = typeof raw.url === "string" ? raw.url.trim() : "";
			let request: FetchRequest | undefined;
			let budget: Budget | undefined;
			let page: FetchResponse;
			let text: string;
			try {
				const config = loadFetchConfig(ctx.cwd);
				request = resolveRequest(raw, config);
				startToolProgress(onUpdate);

				// One budget per call, composed with the turn's signal and disposed whatever
				// happens: the config's `timeoutMs` is the whole call's, not one request's.
				const { createBudget } = await loadBudget();
				budget = createBudget({
					timeoutMs: config.timeoutMs,
					signal,
					message: (stage, timeline) =>
						`web_fetch ran out of its ${config.timeoutMs} ms budget at the ${stage} stage (web-access.fetch.timeoutMs); ` +
						`it got as far as ${timeline.join(" → ")}.`,
				});

				const loaded = await loadPage(request.url, request, config, budget, fetchDeps, cache);
				({ response: page, text } = await pageResult(loaded, request, budget));
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				const startIndex = request?.startIndex ?? 0;
				({ response: page, text } = fetchErrorResult(rawUrl, startIndex, message));
			} finally {
				budget?.dispose();
			}

			return {
				content: [{ type: "text", text }],
				details: page,
				structuredContent: page,
				...(page.error === undefined ? {} : { isError: true }),
			};
		},

		renderCall(args, theme, context) {
			const { url, find, startIndex } = args as WebFetchArgs;
			const text = reuseCallText(context?.lastComponent, "", "middle");
			let line = toolCallTitle(theme, `${TOOL_NAME} `) + paint(theme, "label", oneLine(url ?? ""));
			if (find?.length) line += paint(theme, "faint", ` find ${find.map((f) => `"${oneLine(f)}"`).join(", ")}`);
			else if (startIndex) line += paint(theme, "faint", ` (from ${startIndex})`);
			text.setText(streamingCallText(theme, line, context?.argsComplete));
			return text;
		},

		renderResult(result, options, theme, context) {
			const startedAt = syncElapsedTimer(options.isPartial, context);
			const page = result.details as FetchResponse | undefined;
			if (options.isPartial) {
				const elapsed = startedAt === undefined ? "" : elapsedSuffix(theme, Date.now() - startedAt);
				return reuseLines(context?.lastComponent, [
					{ text: paint(theme, "warn", `Fetching ${hostOf((context.args as WebFetchArgs)?.url)}…`) + elapsed },
				]);
			}
			if (page?.error) {
				return reuseLines(context?.lastComponent, textRows(errorLine(theme, page.error, options.expanded)));
			}
			if (!page || result.isError) {
				return reuseLines(context?.lastComponent, textRows(rejectionLine(theme, result, options.expanded)));
			}

			const body = previewRows(bodyLines(page), BODY_ROWS);
			const elapsed = elapsedSuffix(theme, context.durationMs);
			return reuseBuilding(context?.lastComponent, (width) => {
				const parts: string[] = [
					paint(theme, "meta", oneLine(page.title || page.finalUrl)),
					paint(theme, "faint", String(page.status)),
				];
				if (page.finalUrl !== page.url) parts.push(paint(theme, "faint", `${ARROW} ${oneLine(page.finalUrl)}`));
				if (page.matches.length > 0) parts.push(paint(theme, "faint", `${page.matches.length} match(es)`));
				else parts.push(paint(theme, "faint", `${formatTokens(page.totalChars)} chars`));
				if (page.cached) parts.push(paint(theme, "faint", "(cached)"));
				if (!options.expanded && body.rows.length > 0) parts.push(expandHint(theme));

				// A narrow terminal drops whole cells and marks the loss, keeping the elapsed suffix.
				const suffix = visibleWidth(elapsed) < width ? elapsed : "";
				const meta = cells(parts, Math.max(1, width - visibleWidth(suffix)), {
					align: "drop",
					separator: separatorInk(theme),
					overflow: paint(theme, "faint", "…"),
				});
				const lines: WidthLine[] = [{ text: `${meta}${suffix}` }];
				if (!options.expanded || body.rows.length === 0) return lines;
				lines.push({ text: "" });
				for (const row of body.rows) lines.push({ text: paint(theme, "toolOutput", row), fold: "wrap" });
				if (body.more > 0) lines.push({ text: paint(theme, "meta", `... (${body.more} more lines)`) });
				return lines;
			});
		},
	});
}
