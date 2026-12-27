/**
 * The session label a memory note is attributed to travels through the base session-label
 * contract: a provider may name the session, and with none — or one with no answer — the session's
 * own name, else anonymous, is used. The solo path never reads the round's roster from disk.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { answerOn } from "@gavin-hu/pi-bytefly/lib/host/bus-request.ts";
import { SESSION_LABEL_REQUEST, type SessionLabelRequest } from "@gavin-hu/pi-bytefly/lib/record/session/label.ts";
import { labelOfSession } from "./index.ts";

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

function piOf(events: ReturnType<typeof fakeEvents>): Pick<ExtensionAPI, "events"> {
	return { events } as unknown as Pick<ExtensionAPI, "events">;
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

describe("memory's session label", () => {
	test("solo: the base fallback names the session without a provider", async () => {
		const pi = piOf(fakeEvents());
		expect(await labelOfSession(pi, ctxOf("solo-session", "s-1"))).toBe("solo-session");
		expect(await labelOfSession(pi, ctxOf(undefined, "s-1"))).toBe("anonymous");
	});

	test("a synthetic provider names the session", async () => {
		const pi = piOf(fakeEvents());
		let askedId: string | undefined;
		answerOn<string | undefined, SessionLabelRequest>(pi, SESSION_LABEL_REQUEST, (request) => {
			askedId = request.sessionId;
			return "billing-core";
		});
		expect(await labelOfSession(pi, ctxOf("solo-session", "s-1"))).toBe("billing-core");
		expect(askedId).toBe("s-1");
	});

	test("a provider with no answer falls back cleanly", async () => {
		const pi = piOf(fakeEvents());
		answerOn<string | undefined, SessionLabelRequest>(pi, SESSION_LABEL_REQUEST, () => undefined);
		expect(await labelOfSession(pi, ctxOf("solo-session", "s-1"))).toBe("solo-session");
		expect(await labelOfSession(pi, ctxOf(undefined, "s-1"))).toBe("anonymous");
	});
});
