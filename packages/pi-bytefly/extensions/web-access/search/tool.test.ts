/**
 * The `web_search` tool's refusal: what a person reads when the call runs out of its budget.
 *
 * The sentence is built at the tool, not in `runSearch`, so neither neighbour can see it:
 * `search.test.ts` holds the tool's wire and its renderers but sits at its named suite height,
 * and `budget.test.ts` builds its budgets through a fixture that passes no `message`, so it
 * exercises `lib/host/budget.ts`'s default wording instead of this one. The sentence is
 * therefore pinned whole — a test is its only reader, so the exact string is the contract.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BudgetExpired } from "@gavin-hu/pi-bytefly/lib/host/budget.ts";
import { tempDir, useEnv } from "../../../../../test/helpers/env.ts";
import { createFakePi } from "../../../../../test/helpers/fakes.ts";
import type { Throttle } from "./search.ts";
import { registerSearchTool, TOOL_NAME } from "./tool.ts";

/** The section's `timeoutMs` floor, so the wait this case pays is the shortest config allows. */
const TIMEOUT_MS = 1_000;

describe("web_search tool", () => {
	// A real agent dir and a real project file, because the number in the sentence comes from
	// the layered read: a fixture-built budget could not prove it did.
	useEnv({ PI_CODING_AGENT_DIR: tempDir("web-access-search-tool-agent-") });

	const cwd = tempDir("web-access-search-tool-cwd-");
	mkdirSync(join(cwd, ".pi"), { recursive: true });
	writeFileSync(
		join(cwd, ".pi", "bytefly.json"),
		JSON.stringify({ "web-access": { search: { timeoutMs: TIMEOUT_MS, minIntervalMs: 0 } } }),
	);

	const ctx = { cwd, mode: "tui", hasUI: true };

	/** The throttle disabled, so the only wait left to lose is the provider's own. */
	const noThrottle: Throttle = { wait: () => Promise.resolve() };

	function installTool() {
		const { pi, tools } = createFakePi();
		registerSearchTool(pi, {
			// A provider that takes the request and never answers it: only the budget can end this.
			http: () => new Promise(() => undefined),
			throttle: noThrottle,
		});
		return tools.get(TOOL_NAME) as {
			execute: (
				id: string,
				params: Record<string, unknown>,
				signal?: AbortSignal,
				onUpdate?: unknown,
				context?: unknown,
			) => Promise<unknown>;
		};
	}

	test("names the stage and the config key when the whole call runs out of its budget", async () => {
		const tool = installTool();

		const refusal = await tool
			.execute("call-budget", { query: "pi agent" }, undefined, undefined, ctx)
			.catch((error: unknown) => error);

		if (!(refusal instanceof BudgetExpired)) {
			throw new Error(`web_search did not refuse with its budget: ${String(refusal)}`);
		}
		// The stage it lost, the key that set the limit, and the stages behind it.
		expect(refusal.message).toBe(
			`web_search ran out of its ${TIMEOUT_MS} ms budget at the request stage (web-access.search.timeoutMs); ` +
				"it got as far as throttle → request.",
		);
	});
});
