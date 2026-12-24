/**
 * Search orchestration: throttle one DuckDuckGo request and map the outcome.
 *
 * The throttle is a value object created per extension instance, so there is no
 * module-level state. Both waits are stages of the call's budget: the throttle's
 * spacing and the request. A request that never answers is what the budget exists
 * for, and a failure names the stage it lost to.
 */

import { abortableSleep } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import type { Budget } from "@gavin-hu/pi-bytefly/lib/host/budget.ts";
import { createFetchRunner, type HttpRunner } from "../http.ts";
import type { WebSearchConfig } from "./config.ts";
import { searchDuckDuckGo } from "./providers/duckduckgo.ts";
import type { SearchProviderName, SearchRequest, SearchResult } from "./types.ts";

/** Error type for anything the model should see as a failed search. */
export class WebSearchError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "WebSearchError";
	}
}

interface SearchOutcome {
	provider: SearchProviderName;
	answer: string;
	results: SearchResult[];
}

/** A politeness throttle. Create one per extension instance, not per module. */
export interface Throttle {
	wait(minIntervalMs: number, signal?: AbortSignal): Promise<void>;
}

export interface SearchDeps {
	http?: HttpRunner;
	throttle?: Throttle;
}

/** A sleeper, injectable so throttle scheduling is testable without wall time. */
type ThrottleSleep = (ms: number, signal?: AbortSignal) => Promise<void>;

/** The shared abortable sleep, mapped to the one error this extension throws. */
const delay: ThrottleSleep = async (ms, signal) => {
	try {
		await abortableSleep(ms, signal);
	} catch {
		throw new WebSearchError("Search aborted.");
	}
};

/**
 * A stateful throttle that spaces requests by `minIntervalMs`. `now` and `sleep`
 * are injectable so tests can advance a fake clock instead of waiting.
 */
export function createThrottle(now: () => number = Date.now, sleep: ThrottleSleep = delay): Throttle {
	let nextAllowedAt = 0;
	return {
		async wait(minIntervalMs, signal) {
			if (minIntervalMs <= 0) return;
			const current = now();
			const wait = nextAllowedAt - current;
			nextAllowedAt = current + Math.max(0, wait) + minIntervalMs;
			if (wait > 0) await sleep(wait, signal);
		},
	};
}

/**
 * Run one search against DuckDuckGo. Throws `WebSearchError` when the request
 * fails; a `"none"` outcome means the query simply had no results.
 */
export async function runSearch(
	request: SearchRequest,
	config: WebSearchConfig,
	budget: Budget,
	deps: SearchDeps = {},
): Promise<SearchOutcome> {
	const http = deps.http ?? createFetchRunner();
	const throttle = deps.throttle ?? createThrottle();
	budget.stage("throttle");
	await budget.race(throttle.wait(config.minIntervalMs, budget.signal));

	budget.stage("request");
	let result: { answer: string; results: SearchResult[] };
	try {
		result = await budget.race(searchDuckDuckGo(request, config, http, budget.signal));
	} catch (error) {
		// A spent budget is the reason there is no answer, and its own sentence says where.
		budget.check();
		if (error instanceof WebSearchError) throw error;
		const { messageOf } = await import("@gavin-hu/pi-bytefly/lib/base/errors.ts");
		throw new WebSearchError(`Search failed: ${messageOf(error)}`);
	}

	if (!result.answer && result.results.length === 0) {
		return { provider: "none", answer: "", results: [] };
	}
	return { provider: "duckduckgo", answer: result.answer, results: result.results };
}
