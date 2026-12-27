/**
 * The source half of the drain: what one extension answers, and when.
 *
 * The cases cover the contract with the drain rather than a host: a burst owes a
 * synchronous answer, a settle reaches only the source it names, an outage speaks
 * once until the source recovers, and registration owns the source and expand fields.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	PENDING_COLLECT_CHANNEL,
	PENDING_NUDGE_CHANNEL,
	PENDING_SETTLE_CHANNEL,
	type PendingBurst,
	type PendingSettleEvent,
} from "./events.ts";
import { registerPendingChannel, type PendingSourceRuntime } from "./pending-source.ts";

type OnHandler = (event: unknown, ctx: ExtensionContext) => unknown;
type ChannelHandler = (data: unknown) => void;
type PendingAdd = (bursts: readonly PendingBurst[]) => void;

const ctx = {} as ExtensionContext;

/** The commands these sources register, which is the copy a reader is given. */
const JOB_EXPAND = "`job logs <id>`";
const WATCH_EXPAND = "`watch matches <id>`";

interface FakeHost {
	pi: Pick<ExtensionAPI, "on" | "events">;
	emit(event: string, payload?: unknown, context?: ExtensionContext): Promise<unknown[]>;
	broadcast(channel: string, data: unknown): void;
}

/** A minimal host: event handlers, a channel bus, and the one await a case needs. */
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

/** What every collect in this file asks for, unless a case says otherwise. */
function pendingBurst(overrides: Partial<PendingBurst> = {}): PendingBurst {
	return {
		source: "job",
		count: 2,
		headline: "2 background jobs finished",
		expand: JOB_EXPAND,
		ids: ["j1", "j2"],
		rows: [{ label: "j1 build", detail: "exit 0", severity: "ok" }],
		at: 1,
		...overrides,
	};
}

/** Everything one collect answers. */
function collect(host: FakeHost): PendingBurst[] {
	const bursts: PendingBurst[] = [];
	host.broadcast(PENDING_COLLECT_CHANNEL, { add: (next: readonly PendingBurst[]) => bursts.push(...next) } as {
		add: PendingAdd;
	});
	return bursts;
}

/** A runtime that records what the channel does to it. */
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

/** Wait for the dynamic teardown import and the load promise to land. */
async function flush(): Promise<void> {
	for (let index = 0; index < 8; index += 1) await Promise.resolve();
}

describe("answering the drain", () => {
	test("answers a collect with the burst it owes, and nothing when it owes nothing", async () => {
		const log: string[] = [];
		let owed: PendingBurst | undefined = pendingBurst();
		const host = fakeHost();
		registerPendingChannel(host.pi, {
			source: "job",
			expand: JOB_EXPAND,
			runtime: runtime(log),
			pending: () => owed,
			settle: () => {},
		});
		await host.emit("session_start", {}, ctx);

		expect(collect(host)).toEqual([pendingBurst()]);

		owed = undefined;
		expect(collect(host)).toEqual([]);
	});

	test("settles only a settle that names it, and never marks on the way out", async () => {
		const log: string[] = [];
		const marks: Array<{ ids: readonly string[]; woke: boolean }> = [];
		const host = fakeHost();
		registerPendingChannel(host.pi, {
			source: "job",
			expand: JOB_EXPAND,
			runtime: runtime(log),
			pending: pendingBurst,
			settle: (ids, woke) => marks.push({ ids, woke }),
		});
		await host.emit("session_start", {}, ctx);

		collect(host);
		expect(marks).toEqual([]);

		host.broadcast(PENDING_SETTLE_CHANNEL, { source: "watch", ids: ["w3"], woke: false } satisfies PendingSettleEvent);
		expect(marks).toEqual([]);

		host.broadcast(PENDING_SETTLE_CHANNEL, {
			source: "job",
			ids: ["j1", "j2"],
			woke: true,
		} satisfies PendingSettleEvent);
		expect(marks).toEqual([{ ids: ["j1", "j2"], woke: true }]);
	});

	test("a nudge asks for a turn and carries nothing of its own", () => {
		const log: string[] = [];
		const seen: unknown[] = [];
		const host = fakeHost();
		host.pi.events.on(PENDING_NUDGE_CHANNEL, (data: unknown) => seen.push(data));
		const source = registerPendingChannel(host.pi, {
			source: "watch",
			expand: WATCH_EXPAND,
			runtime: runtime(log),
			pending: pendingBurst,
			settle: () => {},
		});

		source.nudge();

		expect(seen).toEqual([{}]);
	});

	test("a source that is not loaded answers nothing rather than throwing", async () => {
		const log: string[] = [];
		const host = fakeHost();
		registerPendingChannel(host.pi, {
			source: "job",
			expand: JOB_EXPAND,
			runtime: runtime(log),
			pending: pendingBurst,
			settle: () => {},
		});

		expect(collect(host)).toEqual([]);
	});

	test("a payload without a door is not an answer, and costs nothing", async () => {
		const log: string[] = [];
		const host = fakeHost();
		registerPendingChannel(host.pi, {
			source: "job",
			expand: JOB_EXPAND,
			runtime: runtime(log),
			pending: pendingBurst,
			settle: () => {},
		});
		await host.emit("session_start", {}, ctx);

		expect(() => host.broadcast(PENDING_COLLECT_CHANNEL, {})).not.toThrow();
		expect(() => host.broadcast(PENDING_SETTLE_CHANNEL, null)).not.toThrow();
	});

	test("the registration's source and command win, so a burst cannot name another channel", async () => {
		const log: string[] = [];
		const host = fakeHost();
		registerPendingChannel(host.pi, {
			source: "job",
			expand: JOB_EXPAND,
			runtime: runtime(log),
			pending: () => pendingBurst({ source: "watch", expand: WATCH_EXPAND }),
			settle: () => {},
		});
		await host.emit("session_start", {}, ctx);

		const [burst] = collect(host);
		expect(burst?.source).toBe("job");
		expect(burst?.expand).toBe(JOB_EXPAND);
	});

	test("a source that cannot answer says so once an outage, and names itself", async () => {
		const log: string[] = [];
		let broken = true;
		const host = fakeHost();
		registerPendingChannel(host.pi, {
			source: "job",
			expand: JOB_EXPAND,
			runtime: runtime(log),
			pending: () => {
				if (broken) throw new Error("the store is gone");
				return pendingBurst();
			},
			settle: () => {},
		});
		await host.emit("session_start", {}, ctx);

		const first = collect(host);
		expect(first).toHaveLength(1);
		expect(first[0]).toMatchObject({
			source: "job",
			expand: JOB_EXPAND,
			count: 0,
			headline: "could not report what it owes",
			ids: [],
			rows: [{ label: "reporting failed", severity: "bad" }],
			wake: false,
		});
		expect(collect(host)).toEqual([]);

		broken = false;
		expect(collect(host)).toEqual([{ ...pendingBurst(), source: "job", expand: JOB_EXPAND }]);
		broken = true;
		expect(collect(host)[0]?.count).toBe(0);
	});

	test("a source runs its start and shutdown callbacks around the listeners", async () => {
		const log: string[] = [];
		const nudges: unknown[] = [];
		const host = fakeHost();
		host.pi.events.on(PENDING_NUDGE_CHANNEL, (data: unknown) => nudges.push(data));
		let ready = false;
		registerPendingChannel(host.pi, {
			source: "job",
			expand: JOB_EXPAND,
			runtime: runtime(log),
			pending: pendingBurst,
			settle: () => {},
			onSessionStart: (_context, source) => {
				ready = true;
				source.nudge();
			},
			onSessionShutdown: () => {
				ready = false;
				log.push("closed");
			},
		});
		await host.emit("session_start", {}, ctx);
		await flush();

		expect(ready).toBe(true);
		expect(nudges).toEqual([{}]);

		await host.emit("session_shutdown", { type: "session_shutdown", reason: "quit" }, ctx);
		await flush();
		expect(ready).toBe(false);
		expect(log).toContain("closed");
		expect(log).toContain("shutdown");
	});
});
