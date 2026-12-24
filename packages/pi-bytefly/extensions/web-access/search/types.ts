/**
 * Data types for the `web_search` tool of the web-access extension.
 *
 * Plain data only. The search backend is DuckDuckGo's keyless Instant Answer API;
 * the response's `provider` is `duckduckgo`, or `none` when a query returned nothing.
 */

/** The `provider` field of a response: the backend id, or `"none"` for no results. */
export const SEARCH_PROVIDER_NAMES = ["duckduckgo", "none"] as const;

/** A backend id or the `"none"` no-results marker. */
export type SearchProviderName = (typeof SEARCH_PROVIDER_NAMES)[number];

/** One result: a title, its canonical URL, and a snippet. */
export type SearchResult = {
	title: string;
	url: string;
	snippet: string;
};

/** A fully resolved search request. */
export interface SearchRequest {
	query: string;
	maxResults: number;
}
