/**
 * `runSearch`, the orchestrator: provider selection, the request it makes, and the failures
 * it words.
 *
 * The providers' own parsers and URL builders are `search.test.ts`; this suite is the one
 * place a provider is chosen and called, with the throttle stubbed so nothing waits.
 */

import { describe, expect, test } from "bun:test";
import { budgetFor, jsonResponse } from "../../../../../test/helpers/fixtures/web-access.ts";
import { withEnv } from "../../../../../test/helpers/env.ts";
import type { HttpRunner } from "../http.ts";
import { DEFAULT_SEARCH_CONFIG } from "./config.ts";
import { runSearch, WebSearchError, type Throttle } from "./search.ts";
import type { SearchRequest } from "./types.ts";

const REQUEST: SearchRequest = { query: "pi agent", maxResults: 5 };
const searxngConfig = { ...DEFAULT_SEARCH_CONFIG, provider: "searxng" as const, endpoint: "https://searx.test" };
const keylessConfig = { ...DEFAULT_SEARCH_CONFIG, minIntervalMs: 0 };
const braveConfig = { ...DEFAULT_SEARCH_CONFIG, provider: "brave" as const, minIntervalMs: 0, apiKey: "k" };

const noThrottle: Throttle = { wait: () => Promise.resolve() };

function searxngRunner(body: unknown, status = 200): HttpRunner {
	return () => Promise.resolve(jsonResponse(body, status));
}

describe("runSearch", () => {
	test("resolves SearXNG from an endpoint and returns its results and answer", async () => {
		const runner = searxngRunner({
			answers: ["Pi is a harness."],
			results: [{ title: "Pi", url: "https://pi.dev/", content: "A harness." }],
		});
		const outcome = await runSearch(REQUEST, searxngConfig, budgetFor(DEFAULT_SEARCH_CONFIG.timeoutMs), {
			http: runner,
			throttle: noThrottle,
		});
		expect(outcome.provider).toBe("searxng");
		expect(outcome.answer).toBe("Pi is a harness.");
		expect(outcome.results).toEqual([{ title: "Pi", url: "https://pi.dev/", snippet: "A harness." }]);
	});

	test("uses the keyless DuckDuckGo provider when nothing is configured", async () => {
		const runner = searxngRunner({
			AbstractText: "Pi is a harness.",
			RelatedTopics: [{ FirstURL: "https://pi.dev/", Text: '<a href="https://pi.dev/">Pi</a>A harness.' }],
		});
		const outcome = await runSearch(REQUEST, keylessConfig, budgetFor(DEFAULT_SEARCH_CONFIG.timeoutMs), {
			http: runner,
			throttle: noThrottle,
		});
		expect(outcome.provider).toBe("duckduckgo");
		expect(outcome.answer).toBe("Pi is a harness.");
		expect(outcome.results).toEqual([{ title: "Pi", url: "https://pi.dev/", snippet: "A harness." }]);
	});

	test("resolves Brave when a key is present under auto", async () => {
		const runner = searxngRunner({ web: { results: [{ title: "Pi", url: "https://pi.dev/", description: "x" }] } });
		const outcome = await runSearch(
			REQUEST,
			{ ...DEFAULT_SEARCH_CONFIG, minIntervalMs: 0, apiKey: "k" },
			budgetFor(DEFAULT_SEARCH_CONFIG.timeoutMs),
			{
				http: runner,
				throttle: noThrottle,
			},
		);
		expect(outcome.provider).toBe("brave");
		expect(outcome.results).toHaveLength(1);
	});

	test("returns none when the provider has no results", async () => {
		const outcome = await runSearch(REQUEST, searxngConfig, budgetFor(DEFAULT_SEARCH_CONFIG.timeoutMs), {
			http: searxngRunner({}),
			throttle: noThrottle,
		});
		expect(outcome).toEqual({ provider: "none", answer: "", results: [] });
	});

	test("caps results at maxResults", async () => {
		const results = Array.from({ length: 10 }, (_, index) => ({
			title: `T${index}`,
			url: `https://x/${index}`,
			content: "",
		}));
		const outcome = await runSearch(
			{ ...REQUEST, maxResults: 3 },
			searxngConfig,
			budgetFor(DEFAULT_SEARCH_CONFIG.timeoutMs),
			{
				http: searxngRunner({ results }),
				throttle: noThrottle,
			},
		);
		expect(outcome.results).toHaveLength(3);
	});

	test("explains a forced provider that is not configured, before any request", async () => {
		const runner: HttpRunner = () => {
			throw new Error("the runner must not be called");
		};
		await expect(
			runSearch(REQUEST, { ...searxngConfig, endpoint: "" }, budgetFor(DEFAULT_SEARCH_CONFIG.timeoutMs), {
				http: runner,
				throttle: noThrottle,
			}),
		).rejects.toThrow("search.endpoint");
		await expect(
			runSearch(REQUEST, { ...braveConfig, apiKey: "" }, budgetFor(DEFAULT_SEARCH_CONFIG.timeoutMs), {
				http: runner,
				throttle: noThrottle,
			}),
		).rejects.toThrow("apiKeyEnv");
	});

	test("surfaces a non-2xx response as a search failure", async () => {
		await expect(
			runSearch(REQUEST, searxngConfig, budgetFor(DEFAULT_SEARCH_CONFIG.timeoutMs), {
				http: searxngRunner("boom", 500),
				throttle: noThrottle,
			}),
		).rejects.toThrow(WebSearchError);
	});

	test("surfaces invalid JSON with a format=json hint", async () => {
		const runner: HttpRunner = () =>
			Promise.resolve({
				status: 200,
				body: "<html>",
				contentType: "text/html",
				finalUrl: "https://searx.test/",
				sizeBytes: 6,
			});
		await expect(
			runSearch(REQUEST, searxngConfig, budgetFor(DEFAULT_SEARCH_CONFIG.timeoutMs), {
				http: runner,
				throttle: noThrottle,
			}),
		).rejects.toThrow("format=json");
	});

	test("waits on the injected throttle with the configured interval", async () => {
		const waited: number[] = [];
		const throttle: Throttle = {
			wait: (ms) => {
				waited.push(ms);
				return Promise.resolve();
			},
		};
		await runSearch(REQUEST, { ...searxngConfig, minIntervalMs: 250 }, budgetFor(DEFAULT_SEARCH_CONFIG.timeoutMs), {
			http: searxngRunner({}),
			throttle,
		});
		expect(waited).toEqual([250]);
	});

	test("sends a bearer token resolved from the environment to SearXNG", async () => {
		await withEnv({ WEB_ACCESS_TEST_KEY: "secret" }, async () => {
			let authorization: string | undefined;
			const runner: HttpRunner = (request) => {
				authorization = request.headers?.Authorization;
				return Promise.resolve(jsonResponse({ results: [{ title: "Pi", url: "https://pi.dev/" }] }));
			};
			await runSearch(
				REQUEST,
				{ ...searxngConfig, apiKeyEnv: "WEB_ACCESS_TEST_KEY", minIntervalMs: 0 },
				budgetFor(DEFAULT_SEARCH_CONFIG.timeoutMs),
				{
					http: runner,
					throttle: noThrottle,
				},
			);
			expect(authorization).toBe("Bearer secret");
		});
	});
});
