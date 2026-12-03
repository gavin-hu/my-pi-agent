/**
 * The `web_search` tool.
 *
 * General web search through a pluggable provider. The keyless DuckDuckGo
 * provider is the default; SearXNG (self-hosted JSON) and Brave (keyed JSON) can
 * be selected through the `web-access.search` section of `bytefly.json`. Registered by
 * `web-access/index.ts`. One budget per call bounds the throttle and the provider's
 * request, so the section's `timeoutMs` is the whole call's and a failure names the
 * stage it lost to.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { WEB_SEARCH_PROVIDER_CHANNEL } from "../../../lib/host/events.ts";
import { WEB_SEARCH_TOOL } from "../../../lib/host/tool-names.ts";
import { loadSearchConfig } from "../config.ts";
import { loadBudget } from "../fetch/tool.ts";
import { oneLine } from "../transcript.ts";
import { reuseText } from "../../../lib/tui/tool.ts";
import {
	elapsedSuffix,
	reuseLines,
	rejectionLine,
	reuseCallText,
	type WidthLine,
	startToolProgress,
	syncElapsedTimer,
	toolCallTitle,
} from "../../../lib/tui/tool.ts";
import { paint } from "../../../lib/tui/tokens.ts";
import { expandHint, SEPARATORS } from "../../../lib/tui/glyphs.ts";
import { providerFacts } from "./facts.ts";
import { formatResults } from "./format.ts";
import { createThrottle, runSearch, type SearchDeps } from "./search.ts";
import { resolveRequest, WebSearchOutput, WebSearchParams, type SearchResponse, type WebSearchArgs } from "./schema.ts";

export const TOOL_NAME = WEB_SEARCH_TOOL;

export function registerSearchTool(pi: ExtensionAPI, deps: SearchDeps = {}): void {
	// One throttle per extension instance, so repeated searches stay polite
	// without any module-level state.
	const runDeps: SearchDeps = { http: deps.http, throttle: deps.throttle ?? createThrottle() };

	// Publish what this session resolved to, so `doctor` can report the provider,
	// its key, and its endpoint without importing this extension. Accounting only:
	// a bus listener that throws must not break the tool.
	pi.on("session_start", (_event, ctx) => {
		try {
			pi.events.emit(WEB_SEARCH_PROVIDER_CHANNEL, providerFacts(loadSearchConfig(ctx.cwd)));
		} catch {
			// Diagnostics are best-effort.
		}
	});

	pi.registerTool({
		name: TOOL_NAME,
		label: "Web search",
		description:
			"Search the web and return an answer and/or results (title, URL, snippet). Keyless by default (DuckDuckGo) " +
			"returns an answer and related topics rather than a general result list; `web-access.search.provider` in bytefly.json " +
			"can select a self-hosted SearXNG instance or a keyed Brave search.",
		promptSnippet: "Search the web for current information and pages.",
		promptGuidelines: [
			"Use web_search to discover pages and find current information.",
			"Follow up with web_fetch to read a promising result; a snippet is rarely enough on its own.",
		],
		parameters: WebSearchParams,
		outputSchema: WebSearchOutput,
		annotations: { readOnlyHint: true, openWorldHint: true },
		executionMode: "sequential",

		async execute(_toolCallId, params, signal, onUpdate, ctx) {
			const config = loadSearchConfig(ctx.cwd);
			const request = resolveRequest(params as WebSearchArgs, config);
			startToolProgress(onUpdate);

			// One budget per call, composed with the turn's signal and disposed whatever
			// happens: the section's `timeoutMs` bounds the throttle and the request together.
			// The budget module is the fetch half's one deferral of it.
			const { createBudget } = await loadBudget();
			const budget = createBudget({
				timeoutMs: config.timeoutMs,
				signal,
				message: (stage, timeline) =>
					`web_search ran out of its ${config.timeoutMs} ms budget at the ${stage} stage (web-access.search.timeoutMs); ` +
					`it got as far as ${timeline.join(" → ")}.`,
			});

			let outcome: Awaited<ReturnType<typeof runSearch>>;
			try {
				outcome = await runSearch(request, config, budget, runDeps);
			} finally {
				budget.dispose();
			}

			const response: SearchResponse = {
				query: request.query,
				provider: outcome.provider,
				answer: outcome.answer,
				results: outcome.results,
				truncated: false,
				fetchedAt: new Date().toISOString(),
			};
			const formatted = formatResults(response, config.maxOutputChars);
			response.truncated = formatted.truncated;

			return {
				content: [{ type: "text", text: formatted.text }],
				details: response,
				structuredContent: response,
			};
		},

		renderCall(args, theme, context) {
			const { query, maxResults } = args as WebSearchArgs;
			const text = reuseCallText(context?.lastComponent);
			let line = toolCallTitle(theme, `${TOOL_NAME} `) + paint(theme, "label", oneLine(query ?? ""));
			if (maxResults) line += paint(theme, "faint", ` (max ${maxResults})`);
			text.setText(line);
			return text;
		},

		renderResult(result, options, theme, context) {
			const startedAt = syncElapsedTimer(options.isPartial, context);
			const text = reuseText(context?.lastComponent);
			const details = result.details as SearchResponse | undefined;
			if (options.isPartial) {
				const elapsed = startedAt === undefined ? "" : elapsedSuffix(theme, Date.now() - startedAt);
				text.setText(paint(theme, "warn", "Searching…") + elapsed);
				return text;
			}
			if (!details || result.isError) {
				text.setText(rejectionLine(theme, result, options.expanded));
				return text;
			}
			if (details.provider === "none") {
				text.setText(paint(theme, "faint", `No results for "${oneLine(details.query)}".`));
				return text;
			}

			const count = details.results.length;
			// A blank line separates the call header from the result body. The rows are built at the
			// render width rather than clipped to a column count: a URL is one token whose tail is
			// the identity, so it takes the middle clip and keeps its indent, where a fixed 100
			// columns both pre-empted a narrow pane and lost nothing at 40.
			const lines: WidthLine[] = [
				{ text: "" },
				{
					text:
						paint(theme, "faint", `via ${details.provider}${SEPARATORS.item}${count} result${count === 1 ? "" : "s"}`) +
						elapsedSuffix(theme, context.durationMs),
				},
			];
			if (details.answer)
				lines.push({ text: `${paint(theme, "faint", "Answer:")} ${paint(theme, "meta", oneLine(details.answer))}` });

			const shown = options.expanded ? details.results : details.results.slice(0, 5);
			const indent = paint(theme, "faint", "   ");
			for (const [index, item] of shown.entries()) {
				lines.push({ text: `${paint(theme, "accent", `${index + 1}.`)} ${paint(theme, "meta", oneLine(item.title))}` });
				lines.push({ text: `${indent}${paint(theme, "faint", oneLine(item.url))}`, clip: "middle" });
				if (options.expanded && item.snippet)
					lines.push({ text: `${indent}${paint(theme, "meta", oneLine(item.snippet))}` });
			}
			const extra = count - shown.length;
			if (extra > 0) lines.push({ text: `${paint(theme, "faint", `+${extra} more`)} ${expandHint(theme)}` });
			return reuseLines(context?.lastComponent, lines);
		},
	});
}
