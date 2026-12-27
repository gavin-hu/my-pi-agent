/**
 * The collect and the settle across more than one source: what a merge has to
 * survive when a source misbehaves.
 *
 * A merge is the only place independent extensions meet, so its failures are the
 * ones no single source's suite can see: a source whose own answer throws, an
 * answer that arrives after the notice was built, and a settle that must reach the
 * one source it names.
 */

import { describe, expect, test } from "bun:test";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isNotice, noticeMessage, type NoticeMessage } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import {
	PENDING_COLLECT_CHANNEL,
	PENDING_SETTLE_CHANNEL,
	type PendingBurst,
	type PendingCollectEvent,
} from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { registerPendingChannel } from "@gavin-hu/pi-bytefly/lib/host/pending-source.ts";
import { pendingNotice } from "./pending.ts";
import pending from "./index.ts";

type OnHandler = (event: unknown, ctx: ExtensionContext) => unknown;
type ChannelHandler = (data: unknown) => void;

interface FakeHost {
	pi: ExtensionAPI;
	emit(event: string, payload?: unknown, context?: ExtensionContext): Promise<unknown[]>;
	broadcast(channel: string, data: unknown): void;
}

function fakeHost(): FakeHost {
	const handlers = new Map<string, OnHandler[]>();
	const channels = new Map<string, Set<ChannelHandler>>();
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
			return () => {
				const index = list.indexOf(handler);
				if (index >= 0) list.splice(index, 1);
			};
		},
		events: bus,
		sendMessage: () => {},
	} as unknown as ExtensionAPI;
	return {
		pi,
		emit: async (event, payload = {}, context = {} as ExtensionContext) => {
			const results: unknown[] = [];
			for (const handler of handlers.get(event) ?? []) results.push(await handler(payload, context));
			return results;
		},
		broadcast: (channel, data) => bus.emit(channel, data),
	};
}

function pendingBurst(overrides: Partial<PendingBurst> = {}): PendingBurst {
	return {
		source: "job",
		count: 1,
		headline: "1 background job finished",
		expand: "`job logs <id>`",
		ids: ["j1"],
		rows: [{ label: "j1 build", detail: "exit 0", severity: "ok" }],
		at: 1,
		...overrides,
	};
}

/** The extension on a fake host; each case adds its own listeners. */
function mount(): FakeHost {
	const host = fakeHost();
	pending(host.pi);
	return host;
}

async function askTurn(host: FakeHost): Promise<NoticeMessage | undefined> {
	const results = await host.emit("before_agent_start", {}, {} as ExtensionContext);
	for (const result of results) {
		const candidate = result as { message?: NoticeMessage } | undefined;
		if (candidate?.message !== undefined) return candidate.message;
	}
	return undefined;
}

describe("the collect across sources", () => {
	test("merges every source, oldest burst first", async () => {
		const host = mount();
		host.pi.events.on(PENDING_COLLECT_CHANNEL, (data: unknown) =>
			(data as PendingCollectEvent).add([pendingBurst({ source: "job", at: 30 })]),
		);
		host.pi.events.on(PENDING_COLLECT_CHANNEL, (data: unknown) =>
			(data as PendingCollectEvent).add([pendingBurst({ source: "session-bus", headline: "1 handoff", at: 10 })]),
		);

		const lines = (await askTurn(host))?.content.split("\n") ?? [];

		expect(lines.slice(1).map((line) => line.split(":")[0])).toEqual(["- session-bus", "- job"]);
	});

	test("a source that cannot answer costs its line but not the notice, and the notice names it", async () => {
		const host = mount();
		let armedResolve = (): void => {};
		const armed = new Promise<void>((resolve) => {
			armedResolve = resolve;
		});
		host.pi.events.on(PENDING_COLLECT_CHANNEL, (data: unknown) => (data as PendingCollectEvent).add([pendingBurst()]));
		registerPendingChannel(host.pi, {
			source: "session-bus",
			expand: "`team read`",
			runtime: { load: () => {}, shutdown: async () => {} },
			pending: () => {
				throw new Error("this source cannot answer");
			},
			settle: () => {},
			onSessionStart: () => {
				armedResolve();
			},
		});
		await host.emit("session_start", {}, {} as ExtensionContext);
		await armed;

		const lines = (await askTurn(host))?.content.split("\n") ?? [];

		expect(lines.slice(1).map((line) => line.split(":")[0])).toEqual(["- session-bus", "- job"]);
		expect(lines[1]).toBe("- session-bus: could not report what it owes — `team read`");
	});

	test("an answer that arrives after the notice is built is the next turn's", async () => {
		const host = mount();
		let late: ((bursts: readonly PendingBurst[]) => void) | undefined;
		let collects = 0;
		host.pi.events.on(PENDING_COLLECT_CHANNEL, (data: unknown) => {
			const event = data as PendingCollectEvent;
			collects += 1;
			if (collects === 1) {
				late = event.add;
				return;
			}
			event.add([pendingBurst({ source: "session-bus", headline: "1 handoff" })]);
		});

		expect(await askTurn(host)).toBeUndefined();
		late?.([pendingBurst({ source: "job" })]);

		const second = await askTurn(host);
		expect(second?.content).not.toContain("- job:");
		expect(second?.content).toContain("- session-bus: 1 handoff");
	});

	test("a settle reaches only the source it names", async () => {
		const host = mount();
		const heard: string[] = [];
		host.pi.events.on(PENDING_SETTLE_CHANNEL, (data: unknown) => {
			if ((data as { source: string }).source === "session-bus") heard.push("session-bus");
		});
		host.pi.events.on(PENDING_COLLECT_CHANNEL, (data: unknown) =>
			(data as PendingCollectEvent).add([pendingBurst({ source: "session-bus", ids: ["m3"] })]),
		);

		await askTurn(host);

		expect(heard).toEqual(["session-bus"]);
	});
});

describe("the context it prunes", () => {
	test("keeps the newest pending notice, leaves every other source's alone", async () => {
		const host = mount();
		const details = pendingNotice([pendingBurst()])?.details;
		expect(details).toBeDefined();
		const earlier = {
			role: "custom",
			customType: "my-pi-agent/notice",
			content: "a",
			details,
		};
		const newest = {
			role: "custom",
			customType: "my-pi-agent/notice",
			content: "b",
			details,
		};
		const other = {
			...noticeMessage({
				content: "a job, reported by an older build",
				details: { source: "job", title: "1 finished" },
			}),
			role: "custom",
		};
		const messages = [earlier, { role: "user", content: "hello" }, other, newest] as unknown as AgentMessage[];

		const results = await host.emit("context", { messages }, {} as ExtensionContext);
		const kept = results[0] as { messages: AgentMessage[] };

		expect(kept.messages.map((message) => (message as { content?: unknown }).content)).toEqual([
			"hello",
			"a job, reported by an older build",
			"b",
		]);
		expect(kept.messages.filter((message) => isNotice(message))).toHaveLength(2);
	});
});
