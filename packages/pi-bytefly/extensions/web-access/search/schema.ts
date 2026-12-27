/**
 * Parameter schema, output schema, and request resolution for `web_search`.
 *
 * Pure validation: invalid input throws a model-readable `Error` before any
 * network call, so the model can retry with a corrected query.
 */

import { Type, type Static } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { MAX_RESULTS, type WebSearchConfig } from "./config.ts";
import { SEARCH_PROVIDER_NAMES, type SearchRequest } from "./types.ts";
import { overLimit } from "@gavin-hu/pi-bytefly/lib/base/copy.ts";

/** A search query, published so a query past it is refused by the host rather than by the provider. */
export const MAX_QUERY_LENGTH = 400;

export const WebSearchParams = Type.Object({
	query: Type.String({
		minLength: 1,
		maxLength: MAX_QUERY_LENGTH,
		description: "Search query (any language).",
	}),
	maxResults: Type.Optional(
		Type.Integer({
			minimum: 1,
			maximum: MAX_RESULTS,
			description: `Number of results to return (1-${MAX_RESULTS}), capped at the configured maxResults and defaulting to it.`,
		}),
	),
});

export type WebSearchArgs = Static<typeof WebSearchParams>;

const ResultItem = Type.Object({
	title: Type.String(),
	url: Type.String(),
	snippet: Type.String(),
});

export const WebSearchOutput = Type.Object({
	query: Type.String(),
	provider: StringEnum(SEARCH_PROVIDER_NAMES),
	answer: Type.String(),
	results: Type.Array(ResultItem),
	truncated: Type.Boolean(),
	fetchedAt: Type.String(),
});

/** A refused search: the query as sent and the reason, mirrored for scripts. */
export const WebSearchFailure = Type.Object({
	query: Type.String(),
	error: Type.String(),
});

/** The published result: the answer and results or a refused call. */
export const WebSearchToolOutput = Type.Union([WebSearchOutput, WebSearchFailure]);

/** The output shape, derived from the runtime schema so the two cannot drift. */
export type SearchResponse = Static<typeof WebSearchOutput>;

/**
 * Merge tool arguments with config defaults. `maxResults` is clamped to
 * `[1, config.maxResults]`, so a per-call override can only ask for fewer.
 */
export function resolveRequest(args: WebSearchArgs, config: WebSearchConfig): SearchRequest {
	const query = typeof args.query === "string" ? args.query.trim() : "";
	if (!query) throw new Error("query is required.");
	if (query.length > MAX_QUERY_LENGTH) {
		throw new Error(overLimit("query", query.length, MAX_QUERY_LENGTH));
	}

	const requested = typeof args.maxResults === "number" ? args.maxResults : config.maxResults;
	const maxResults = Math.min(config.maxResults, Math.max(1, Math.round(requested)));

	return { query, maxResults };
}
