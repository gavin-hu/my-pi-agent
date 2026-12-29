/**
 * The sandbox provider bus: none is the default, an active provider names the backend, and a provider
 * that stops answering returns the block to none.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { collectSandboxBackend, registerSandboxProvider } from "./sandbox.ts";

function fakePi() {
	const listeners = new Map<string, Set<(data: unknown) => void>>();
	const events = {
		on: (channel: string, handler: (data: unknown) => void) => {
			const set = listeners.get(channel) ?? new Set();
			set.add(handler);
			listeners.set(channel, set);
			return () => set.delete(handler);
		},
		emit: (channel: string, data: unknown) => {
			for (const handler of listeners.get(channel) ?? []) handler(data);
		},
	};
	return { events } as unknown as Pick<ExtensionAPI, "events">;
}

describe("the sandbox provider channel", () => {
	test("reports none when no provider answers", () => {
		expect(collectSandboxBackend(fakePi())).toBeUndefined();
	});

	test("reports the active backend and returns to none after unsubscribe", () => {
		const pi = fakePi();
		let backend: string | undefined;
		const off = registerSandboxProvider(pi, () => backend);
		expect(collectSandboxBackend(pi)).toBeUndefined();
		backend = "gondolin";
		expect(collectSandboxBackend(pi)).toBe("gondolin");
		off();
		expect(collectSandboxBackend(pi)).toBeUndefined();
	});
});
