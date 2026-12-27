/**
 * The load a channel starts, and who waits instead.
 *
 * A source starts its runtime's scan on `session_start` and arms its listeners when
 * the scan lands, so no answer comes from a table still being read. A failed scan
 * still arms, a shutdown releases synchronously, and a repaint never starts a load.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	PENDING_COLLECT_CHANNEL,
	type PendingBurst,
	type PendingCollectEvent,
} from "./events.ts";
import { registerPendingChannel, type PendingSourceRuntime } from "./pending-source.ts";

type OnHandler = (event: unknown, ctx: ExtensionContext) => unknown;
type ChannelHandler = (data: unknown) => void;

const ctx = {} as ExtensionContext;

const BUS_EXPAND = "`team read`";
const JOB_EXPAND = "`job logs <id>`";

interface FakeHost {
	pi: Pick<ExtensionAPI, "on" | "events">;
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
	} as unknown as Pick<ExtensionAPI, "on" | "events">;
	return {
		pi,
		emit: async (event, payload = {}, context = ctx) => {
			const results: unknown[] = [];
			for (const handler of handlers.get(event) ?? []) results.push(await handler(payload, context));
			return results;
		},
		broadcast: (channel, data) => bus.emit(channel, data),
	};
}

function pendingBurst(): PendingBurst {
	return {
		source: "job",
		count: 2,
		headline: "2 background jobs finished",
		expand: JOB_EXPAND,
		ids: ["j1", "j2"],
		rows: [{ label: "j1 build", detail: "exit 0", severity: "ok" }],
		at: 1,
	};
}

/** One collect's answer, from the fake bus. */
function collect(host: FakeHost): PendingBurst[] {
	const bursts: PendingBurst[] = [];
	host.broadcast(PENDING_COLLECT_CHANNEL, {
		add: (next: readonly PendingBurst[]) => bursts.push(...next),
	} satisfies PendingCollectEvent);
	return bursts;
}

/** A load held open until the case releases it. */
function heldGate(): { landed: Promise<void>; release(): void } {
	let release = (): void => {};
	const landed = new Promise<void>((resolve) => {
		release = resolve;
	});
	return { landed, release: () => release() };
}

/** A deferred promise a runtime callback resolves when it has run. */
function deferred(): { settled: Promise<void>; resolve(): void } {
	let resolve = (): void => {};
	const settled = new Promise<void>((done) => {
		resolve = done;
	});
	return { settled, resolve: () => resolve() };
}

async function flush(): Promise<void> {
	for (let index = 0; index < 8; index += 1) await Promise.resolve();
}

function runtime(log: string[], overrides: Partial<PendingSourceRuntime> = {}): PendingSourceRuntime {
	return {
		load: async () => {
			log.push("load");
		},
		shutdown: async () => {
			log.push("shutdown");
		},
		...overrides,
	};
}

describe("the load a channel starts", () => {
	test("the session start returns while the load is landing, and the answer waits for it", async () => {
		const log: string[] = [];
		const host = fakeHost();
		const scan = heldGate();
		registerPendingChannel(host.pi, {
			source: "session-bus",
			expand: BUS_EXPAND,
			runtime: runtime(log, {
				load: async () => {
					await scan.landed;
					log.push("load");
				},
			}),
			pending: pendingBurst,
			settle: () => {},
		});

		await host.emit("session_start", {}, ctx);
		expect(log).toEqual([]);
		expect(collect(host)).toEqual([]);

		scan.release();
		await scan.landed;
		await flush();

		expect(log).toEqual(["load"]);
		expect(collect(host)).toHaveLength(1);
	});

	test("a failed scan arms anyway, so a source is not muted for the session", async () => {
		const host = fakeHost();
		const failed = deferred();
		registerPendingChannel(host.pi, {
			source: "session-bus",
			expand: BUS_EXPAND,
			runtime: runtime([], {
				load: () => {
					failed.resolve();
					return Promise.reject(new Error("the store is unreadable"));
				},
			}),
			pending: pendingBurst,
			settle: () => {},
		});

		await host.emit("session_start", {}, ctx);
		await failed.settled;
		await flush();

		expect(collect(host)).toHaveLength(1);
	});

	test("a shutdown releases the listeners without waiting, and a late load arms nothing", async () => {
		const log: string[] = [];
		const host = fakeHost();
		const scan = heldGate();
		const shutdown = deferred();
		registerPendingChannel(host.pi, {
			source: "job",
			expand: JOB_EXPAND,
			runtime: runtime(log, {
				load: async () => {
					await scan.landed;
					log.push("load");
				},
				shutdown: async () => {
					log.push("shutdown");
					shutdown.resolve();
				},
			}),
			pending: pendingBurst,
			settle: () => {},
		});

		await host.emit("session_start", {}, ctx);
		await host.emit("session_shutdown", { type: "session_shutdown", reason: "quit" }, ctx);
		expect(collect(host)).toEqual([]);

		scan.release();
		await scan.landed;
		await shutdown.settled;
		await flush();

		expect(log).toContain("shutdown");
		expect(collect(host)).toEqual([]);
	});

	test("a repaint never starts a load", async () => {
		const paints: string[] = [];
		const loads: string[] = [];
		const host = fakeHost();
		registerPendingChannel(host.pi, {
			source: "watch",
			expand: "`watch matches <id>`",
			runtime: runtime([], {
				load: async () => {
					loads.push("load");
				},
				setStatus: () => paints.push("paint"),
			}),
			pending: pendingBurst,
			settle: () => {},
		});

		await host.emit("session_tree", {}, ctx);

		expect(loads).toEqual([]);
		expect(paints).toEqual(["paint"]);
	});
});
