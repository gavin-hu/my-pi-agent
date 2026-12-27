/**
 * The settings contribution contract: the bus helpers collect each loaded pack's rows and ignore
 * a host without an event bus.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	collectSettingsContributions,
	registerSettingsContribution,
	type SettingsContribution,
} from "./settings.ts";

const SETTINGS: SettingsContribution = {
	rows: [
		{
			id: "extra.limit",
			group: "Extras",
			label: "Limit",
			description: "A contributed numeric row.",
			source: "bytefly",
			kind: "text",
			fallback: "3",
			json: "number",
			maxLength: 2,
			validation: { kind: "integer", min: 1, max: 20 },
			config: { section: "extra", path: ["limit"] },
		},
	],
};

function fakeBus(): Pick<ExtensionAPI, "events"> {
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

describe("the settings contribution contract", () => {
	test("collects each registered pack's rows over the bus, and nothing when none answered", () => {
		const pi = fakeBus();
		expect(collectSettingsContributions(pi)).toEqual([]);
		const off = registerSettingsContribution(pi, SETTINGS);
		expect(collectSettingsContributions(pi)).toEqual([SETTINGS]);
		off();
		expect(collectSettingsContributions(pi)).toEqual([]);
	});

	test("a host without an event bus contributes nothing and unregisters harmlessly", () => {
		expect(collectSettingsContributions({})).toEqual([]);
		expect(registerSettingsContribution({}, SETTINGS)()).toBeUndefined();
	});

	test("ignores a malformed collect payload", () => {
		const handlers: Array<(data: unknown) => void> = [];
		const pi = {
			events: {
				on: (_channel: string, handler: (data: unknown) => void) => {
					handlers.push(handler);
					return () => {};
				},
			},
		} as unknown as Pick<ExtensionAPI, "events">;
		registerSettingsContribution(pi, SETTINGS);
		expect(() => {
			for (const handler of handlers) handler(null);
		}).not.toThrow();
	});
});
