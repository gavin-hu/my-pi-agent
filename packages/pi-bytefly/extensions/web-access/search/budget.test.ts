/**
 * The search call's budget: the throttle's wait and the provider's request are its stages.
 *
 * The budget's own cases are `lib/base/budget.test.ts`; these are the two waits `web_search`
 * puts inside one, and what a provider that never answers looks like from here.
 */

import { describe, expect, test } from "bun:test";
import { BudgetExpired } from "@gavin-hu/pi-bytefly/lib/host/budget.ts";
import { budgetFor } from "../../../../../test/helpers/fixtures/web-access.ts";
import type { HttpRunner } from "../http.ts";
import { DEFAULT_SEARCH_CONFIG } from "./config.ts";
import { runSearch, type Throttle } from "./search.ts";
import type { SearchRequest } from "./types.ts";

const REQUEST: SearchRequest = { query: "pi agent", maxResults: 5 };
const searxngConfig = { ...DEFAULT_SEARCH_CONFIG, provider: "searxng" as const, endpoint: "https://searx.test" };
const noThrottle: Throttle = { wait: () => Promise.resolve() };

/** The failure a call ended with, rather than a test hanging on a dependency that never answers. */
async function failureOf(pending: Promise<unknown>): Promise<BudgetExpired> {
	const failure = await pending.then(
		() => {
			throw new Error("the call settled inside a budget nothing honoured");
		},
		(error: unknown) => error,
	);
	expect(failure).toBeInstanceOf(BudgetExpired);
	return failure as BudgetExpired;
}

describe("the search call's budget", () => {
	test("a provider that never answers fails the call at the request stage", async () => {
		const runner: HttpRunner = () => new Promise(() => undefined);
		const failure = await failureOf(
			runSearch(REQUEST, searxngConfig, budgetFor(25), { http: runner, throttle: noThrottle }),
		);
		expect(failure.stage).toBe("request");
	});

	test("the throttle's wait is a stage too, so politeness cannot outlast the call", async () => {
		const throttle: Throttle = { wait: () => new Promise(() => undefined) };
		const budget = budgetFor(25);
		const failure = await failureOf(runSearch(REQUEST, searxngConfig, budget, { throttle }));
		expect(failure.stage).toBe("throttle");
		expect(budget.timeline()).toEqual(["throttle"]);
	});

	test("the turn's abort ends a request that never answers, with the caller's reason", async () => {
		const controller = new AbortController();
		const runner: HttpRunner = () => new Promise(() => undefined);
		const pending = runSearch(REQUEST, searxngConfig, budgetFor(10_000, controller.signal), {
			http: runner,
			throttle: noThrottle,
		});
		controller.abort(new Error("the user cancelled"));
		await expect(pending).rejects.toThrow("the user cancelled");
	});
});
