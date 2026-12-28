/**
 * The round's turn start on a loaded bus: a session outside the team gets no `[BOARD]` message and
 * no board side effect before membership. The solo and member paths keep their existing turn line
 * in `board-context.ts`; this case pins the early return that keeps them unreachable for a non-member.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { BoardPage } from "./page/lifecycle.ts";
import type { BoardSession } from "./card/session.ts";
import { registerRound } from "./round/register.ts";

const NOW = 1_700_000_000_000;
const ME = "s-1";

describe("registerRound before_agent_start", () => {
	test("a loaded-bus non-member gets no context and no board side effect", async () => {
		let storeCalls = 0;
		let whoCalls = 0;
		const handlers = new Map<string, Array<(event: unknown, ctx: ExtensionContext) => unknown>>();
		const pi = {
			on: (event: string, handler: (payload: unknown, ctx: ExtensionContext) => unknown) => {
				const list = handlers.get(event) ?? [];
				list.push(handler);
				handlers.set(event, list);
				return () => {};
			},
			registerTool: () => {},
			registerCommand: () => {},
			registerMessageRenderer: () => {},
			events: { on: () => () => {}, emit: () => {} },
			getAllTools: () => [{ name: "team" }, { name: "card" }],
			getActiveTools: () => ["read"],
			setActiveTools: () => {},
		} as unknown as ExtensionAPI;
		const session = {
			defer: { self: { get: async () => ({ sessionIdOf: () => ME }) } },
			ownRoster: async () => [],
			roster: async () => [],
			now: () => NOW,
			store: async () => {
				storeCalls += 1;
				throw new Error("board store must not be opened for a loaded-bus non-member");
			},
			who: async () => {
				whoCalls += 1;
				throw new Error("board actor must not be read for a loaded-bus non-member");
			},
			team: { last: () => undefined, record: () => {} },
		} as unknown as BoardSession;
		const page = {
			start: async () => ({ kind: "failed" as const, reason: "not used" }),
			stop: async () => false,
			status: async () => ({ running: false }),
			dropStale: async () => "gone" as const,
			closeAll: async () => {},
		} satisfies BoardPage;
		registerRound(pi, { session, page });
		const ctx = {
			cwd: "/repo",
			sessionManager: { getSessionId: () => ME, getBranch: () => [] },
		} as unknown as ExtensionContext;
		let result: unknown;
		for (const handler of handlers.get("before_agent_start") ?? []) result = await handler({}, ctx);
		expect(result).toBeUndefined();
		expect(storeCalls).toBe(0);
		expect(whoCalls).toBe(0);
	});
});
