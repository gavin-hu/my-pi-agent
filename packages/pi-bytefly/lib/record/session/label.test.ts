/**
 * The base session-label contract: its fallback answer, the provider path over `pi.events`, and
 * the clean fallback when the provider is missing, refuses, or answers nothing.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { answerOn } from "../../host/bus-request.ts";
import {
	ANONYMOUS_SESSION_LABEL,
	defaultSessionLabel,
	resolveSessionLabel,
	SESSION_LABEL_REQUEST,
	type SessionLabelRequest,
} from "./label.ts";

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

describe("the base session-label contract", () => {
	test("defaults to the session's own name, else anonymous", () => {
		expect(defaultSessionLabel(ctxOf(" billing\ncore ", "s-1"))).toBe("billing core");
		expect(defaultSessionLabel(ctxOf(undefined, "s-1"))).toBe(ANONYMOUS_SESSION_LABEL);
		expect(defaultSessionLabel(ctxOf("   ", "s-1"))).toBe("anonymous");
		expect(defaultSessionLabel(ctxOf("x".repeat(80), "s-1"))).toHaveLength(40);
	});

	test("uses a provider's answer, normalized, and passes the session id and context", async () => {
		const pi = piOf(fakeEvents());
		let seenId: string | undefined;
		let seenCtx: ExtensionContext | undefined;
		answerOn<string | undefined, SessionLabelRequest>(pi, SESSION_LABEL_REQUEST, (request) => {
			seenId = request.sessionId;
			seenCtx = request.ctx;
			return " billing\ncore ";
		});
		const ctx = ctxOf("solo-session", "s-1");
		expect(await resolveSessionLabel(pi, ctx)).toBe("billing core");
		expect(seenId).toBe("s-1");
		expect(seenCtx).toBe(ctx);
	});

	test("falls back when no provider is listening", async () => {
		const pi = piOf(fakeEvents());
		expect(await resolveSessionLabel(pi, ctxOf("solo-session", "s-1"))).toBe("solo-session");
		expect(await resolveSessionLabel(pi, ctxOf(undefined, "s-1"))).toBe(ANONYMOUS_SESSION_LABEL);
	});

	test("falls back when the provider answers nothing or fails", async () => {
		const none = piOf(fakeEvents());
		answerOn<string | undefined, SessionLabelRequest>(none, SESSION_LABEL_REQUEST, () => undefined);
		expect(await resolveSessionLabel(none, ctxOf("solo-session", "s-1"))).toBe("solo-session");

		const blank = piOf(fakeEvents());
		answerOn<string | undefined, SessionLabelRequest>(blank, SESSION_LABEL_REQUEST, () => "   ");
		expect(await resolveSessionLabel(blank, ctxOf("solo-session", "s-1"))).toBe("solo-session");

		const failing = piOf(fakeEvents());
		answerOn<string | undefined, SessionLabelRequest>(failing, SESSION_LABEL_REQUEST, () => {
			throw new Error("provider failed");
		});
		expect(await resolveSessionLabel(failing, ctxOf(undefined, "s-1"))).toBe(ANONYMOUS_SESSION_LABEL);
	});

	test("does not ask when the host reports no session id", async () => {
		const pi = piOf(fakeEvents());
		let asked = false;
		answerOn<string | undefined, SessionLabelRequest>(pi, SESSION_LABEL_REQUEST, () => {
			asked = true;
			return "from-provider";
		});
		expect(await resolveSessionLabel(pi, ctxOf("solo-session", undefined))).toBe("solo-session");
		expect(asked).toBe(false);
	});
});
