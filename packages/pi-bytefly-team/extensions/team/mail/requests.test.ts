/**
 * The team's answer to the base session-label contract: a roster member carries its recorded
 * label; a session the roster does not list, or a roster read that fails, has no answer so the
 * caller falls back to its own name.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { resolveSessionLabel } from "@gavin-hu/pi-bytefly/lib/record/session/label.ts";
import type { SessionBus } from "./runtime.ts";
import { registerRequests } from "./requests.ts";

type Handler = (data: unknown) => void;

function fakeEvents() {
	const handlers = new Map<string, Set<Handler>>();
	return {
		on(channel: string, handler: Handler): () => void {
			const set = handlers.get(channel) ?? new Set<Handler>();
			set.add(handler);
			handlers.set(channel, set);
			return () => set.delete(handler);
		},
		emit(channel: string, data: unknown): void {
			for (const handler of [...(handlers.get(channel) ?? [])]) handler(data);
		},
	};
}

function ctxOf(name: string | undefined, id: string | undefined): ExtensionContext {
	return {
		cwd: "/repo",
		sessionManager: {
			getSessionName: () => name,
			getSessionId: () => id,
		},
	} as unknown as ExtensionContext;
}

function busOf(rows: Array<{ id: string; label: string }>, fail = false): SessionBus {
	return {
		start: async () => {},
		status: async () => {
			if (fail) throw new Error("bus down");
			return { sessions: rows };
		},
	} as unknown as SessionBus;
}

function registered(rows: Array<{ id: string; label: string }>, fail = false) {
	const events = fakeEvents();
	const pi = { events } as unknown as ExtensionAPI;
	registerRequests(pi, busOf(rows, fail));
	return pi;
}

describe("the team session-label provider", () => {
	test("answers the roster label for a session it lists", async () => {
		const pi = registered([{ id: "s-1", label: "billing-core" }]);
		expect(await resolveSessionLabel(pi, ctxOf("solo-session", "s-1"))).toBe("billing-core");
	});

	test("answers no label for a session the roster does not list", async () => {
		const pi = registered([{ id: "s-2", label: "api-core" }]);
		expect(await resolveSessionLabel(pi, ctxOf("solo-session", "s-1"))).toBe("solo-session");
	});

	test("answers no label when the roster read fails", async () => {
		const pi = registered([], true);
		expect(await resolveSessionLabel(pi, ctxOf(undefined, "s-1"))).toBe("anonymous");
	});
});
