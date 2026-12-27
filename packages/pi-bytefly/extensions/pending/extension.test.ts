/**
 * The entry: the hooks it registers, and the one long-lived resource it arms.
 *
 * The factory registers and the listener is armed on `session_start`, because a
 * reload replaces the runtime: an armed nudge from the old one would answer a bus
 * with no drain behind it.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	PENDING_COLLECT_CHANNEL,
	PENDING_NUDGE_CHANNEL,
	type PendingBurst,
	type PendingCollectEvent,
} from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import pending from "./index.ts";

type OnHandler = (event: unknown, ctx: ExtensionContext) => unknown;
type ChannelHandler = (data: unknown) => void;

interface FakeHost {
	pi: ExtensionAPI;
	events: Set<string>;
	sent: unknown[];
	emit(event: string, payload?: unknown, context?: ExtensionContext): Promise<void>;
	broadcast(channel: string, data: unknown): void;
}

function fakeHost(): FakeHost {
	const handlers = new Map<string, OnHandler[]>();
	const channels = new Map<string, Set<ChannelHandler>>();
	const events = new Set<string>();
	const sent: unknown[] = [];
	const bus = {
		on: (channel: string, handler: ChannelHandler): (() => void) => {
			const set = channels.get(channel) ?? new Set<ChannelHandler>();
			set.add(handler);
			channels.set(channel, set);
			return () => set.delete(handler);
		},
		emit: (channel: string, data: unknown): void => {
			for (const handler of [...(channels.get(channel) ?? [])]) handler(data);
		},
	};
	const pi = {
		on: (event: string, handler: OnHandler): (() => void) => {
			const list = handlers.get(event) ?? [];
			list.push(handler);
			handlers.set(event, list);
			events.add(event);
			return () => {
				const index = list.indexOf(handler);
				if (index >= 0) list.splice(index, 1);
			};
		},
		events: bus,
		sendMessage: (message: unknown): void => {
			sent.push(message);
		},
	} as unknown as ExtensionAPI;
	return {
		pi,
		events,
		sent,
		emit: async (event, payload = {}, context = {} as ExtensionContext) => {
			for (const handler of handlers.get(event) ?? []) await handler(payload, context);
		},
		broadcast: (channel, data) => bus.emit(channel, data),
	};
}

function pendingBurst(): PendingBurst {
	return {
		source: "job",
		count: 1,
		headline: "1 background job finished",
		expand: "`job logs <id>`",
		ids: ["j1"],
		rows: [{ label: "j1 build", detail: "exit 0", severity: "ok" }],
		at: 1,
		wake: true,
	};
}

describe("the entry", () => {
	test("registers the drain's hooks", () => {
		const host = fakeHost();
		pending(host.pi);

		expect([...host.events].sort()).toEqual([
			"agent_settled",
			"agent_start",
			"before_agent_start",
			"context",
			"session_shutdown",
			"session_start",
		]);
	});

	test("arms the nudge at registration and releases it on shutdown", async () => {
		const host = fakeHost();
		pending(host.pi);
		host.pi.events.on(PENDING_COLLECT_CHANNEL, (data: unknown) => (data as PendingCollectEvent).add([pendingBurst()]));

		host.broadcast(PENDING_NUDGE_CHANNEL, {});
		expect(host.sent).toHaveLength(1);

		await host.emit("session_start", { type: "session_start", reason: "startup" }, {} as ExtensionContext);
		host.broadcast(PENDING_NUDGE_CHANNEL, {});
		expect(host.sent).toHaveLength(2);

		await host.emit("session_shutdown", { type: "session_shutdown", reason: "quit" }, {} as ExtensionContext);
		host.broadcast(PENDING_NUDGE_CHANNEL, {});
		expect(host.sent).toHaveLength(2);
	});

	test("a second session start re-arms one listener rather than two", async () => {
		const host = fakeHost();
		pending(host.pi);
		host.pi.events.on(PENDING_COLLECT_CHANNEL, (data: unknown) => (data as PendingCollectEvent).add([pendingBurst()]));

		await host.emit("session_start", { type: "session_start", reason: "startup" }, {} as ExtensionContext);
		await host.emit("session_start", { type: "session_start", reason: "reload" }, {} as ExtensionContext);
		host.broadcast(PENDING_NUDGE_CHANNEL, {});

		expect(host.sent).toHaveLength(1);
	});
});
