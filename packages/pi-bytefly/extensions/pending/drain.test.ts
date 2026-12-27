/**
 * The drain's machine: when it raises a turn, and what a turn is settled for.
 *
 * These are the edges a per-source reporter could not see: a second source waking
 * in the same window, a settle that must follow the send, an aborted run that is
 * not a request to interrupt again, and a session start that forgets the window.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { NOTICE_TYPE, type NoticeMessage } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import {
	PENDING_COLLECT_CHANNEL,
	PENDING_NUDGE_CHANNEL,
	PENDING_SETTLE_CHANNEL,
	type PendingBurst,
	type PendingCollectEvent,
	type PendingSettleEvent,
} from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import pending from "./index.ts";

type OnHandler = (event: unknown, ctx: ExtensionContext) => unknown;
type ChannelHandler = (data: unknown) => void;

interface FakeHost {
	pi: ExtensionAPI;
	sent: Array<{ message: NoticeMessage; options?: Record<string, unknown> }>;
	emit(event: string, payload?: unknown, context?: ExtensionContext): Promise<unknown[]>;
	broadcast(channel: string, data: unknown): void;
	failSend(value: boolean): void;
}

function fakeHost(): FakeHost {
	const handlers = new Map<string, OnHandler[]>();
	const channels = new Map<string, Set<ChannelHandler>>();
	const sent: Array<{ message: NoticeMessage; options?: Record<string, unknown> }> = [];
	let fail = false;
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
		sendMessage: (message: NoticeMessage, options?: Record<string, unknown>): void => {
			if (fail) throw new Error("the host refused the message");
			sent.push({ message, ...(options === undefined ? {} : { options }) });
		},
	} as unknown as ExtensionAPI;
	return {
		pi,
		sent,
		emit: async (event, payload = {}, context = {} as ExtensionContext) => {
			const results: unknown[] = [];
			for (const handler of handlers.get(event) ?? []) results.push(await handler(payload, context));
			return results;
		},
		broadcast: (channel, data) => bus.emit(channel, data),
		failSend: (value) => {
			fail = value;
		},
	};
}

/** A source on the bus: what it owes, and what it was told was reported. */
interface FakeSource {
	owes(bursts: PendingBurst[]): void;
	settles: PendingSettleEvent[];
}

function addSource(host: FakeHost, name: string): FakeSource {
	let owed: PendingBurst[] = [];
	const settles: PendingSettleEvent[] = [];
	host.pi.events.on(PENDING_COLLECT_CHANNEL, (data: unknown) => {
		(data as PendingCollectEvent).add(owed);
	});
	host.pi.events.on(PENDING_SETTLE_CHANNEL, (data: unknown) => {
		const event = data as PendingSettleEvent;
		if (event.source === name) settles.push(event);
	});
	return {
		owes: (bursts) => {
			owed = bursts;
		},
		settles,
	};
}

/** The extension on a fake host, ready for its cases to add sources. */
function mount(): FakeHost {
	const host = fakeHost();
	pending(host.pi);
	return host;
}

/** One burst with the fields a case does not override left at a job default. */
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

/** A session start, where the drain resets its window and re-arms its listener. */
async function start(host: FakeHost): Promise<void> {
	await host.emit("session_start", { type: "session_start", reason: "startup" }, {} as ExtensionContext);
}

/** The turn's notice, from the `before_agent_start` hook. */
async function askTurn(host: FakeHost): Promise<NoticeMessage | undefined> {
	const results = await host.emit("before_agent_start", {}, {} as ExtensionContext);
	for (const result of results) {
		const candidate = result as { message?: NoticeMessage } | undefined;
		if (candidate?.message !== undefined) return candidate.message;
	}
	return undefined;
}

describe("the turn's one notice", () => {
	test("asks every source and answers with one message, not one per source", async () => {
		const host = mount();
		addSource(host, "job").owes([pendingBurst()]);
		addSource(host, "session-bus").owes([
			pendingBurst({ source: "session-bus", headline: "1 handoff", expand: "`team read`", at: 2 }),
		]);

		const sent = await askTurn(host);

		expect(sent?.customType).toBe(NOTICE_TYPE);
		expect(sent?.content.split("\n")).toEqual([
			"[PENDING]",
			"- job: 1 background job finished — `job logs <id>`",
			"- session-bus: 1 handoff — `team read`",
		]);
		expect(host.sent).toEqual([]);
	});

	test("nothing owed is nothing to inject", async () => {
		const host = mount();
		addSource(host, "job");
		expect(await askTurn(host)).toBeUndefined();
	});

	test("settles each source with its own ids, and only after the notice is built", async () => {
		const host = mount();
		const job = addSource(host, "job");
		job.owes([pendingBurst({ ids: ["j1", "j2"] })]);
		const bus = addSource(host, "session-bus");
		bus.owes([pendingBurst({ source: "session-bus", ids: ["m3"], at: 2 })]);
		expect(job.settles).toEqual([]);

		await askTurn(host);

		expect(job.settles).toEqual([{ source: "job", ids: ["j1", "j2"], woke: false }]);
		expect(bus.settles).toEqual([{ source: "session-bus", ids: ["m3"], woke: false }]);
	});
});

describe("raising a turn", () => {
	test("a nudge sends the notice and asks for one turn", async () => {
		const host = mount();
		await start(host);
		const job = addSource(host, "job");
		job.owes([pendingBurst({ wake: true })]);

		host.broadcast(PENDING_NUDGE_CHANNEL, {});

		expect(host.sent).toHaveLength(1);
		expect(host.sent[0]?.options).toMatchObject({ triggerTurn: true });
		expect(job.settles).toEqual([{ source: "job", ids: ["j1"], woke: true }]);
	});

	test("a second source waking in the same window raises no second turn", async () => {
		const host = mount();
		await start(host);
		addSource(host, "job").owes([pendingBurst({ wake: true })]);
		addSource(host, "session-bus").owes([
			pendingBurst({ source: "session-bus", wake: true, at: 2 }),
		]);

		host.broadcast(PENDING_NUDGE_CHANNEL, {});
		host.broadcast(PENDING_NUDGE_CHANNEL, {});

		expect(host.sent).toHaveLength(1);
	});

	test("a nudge during a run waits for the settle, then raises once", async () => {
		const host = mount();
		await start(host);
		addSource(host, "job").owes([pendingBurst({ wake: true })]);

		await host.emit("agent_start", {}, {} as ExtensionContext);
		host.broadcast(PENDING_NUDGE_CHANNEL, {});
		expect(host.sent).toEqual([]);

		await host.emit("agent_settled", {}, {} as ExtensionContext);
		expect(host.sent).toHaveLength(1);
	});

	test("an aborted settle leaves it owed, and the next settle raises it", async () => {
		const host = mount();
		await start(host);
		addSource(host, "job").owes([pendingBurst({ wake: true })]);

		await host.emit("agent_start", {}, {} as ExtensionContext);
		host.broadcast(PENDING_NUDGE_CHANNEL, {});
		await host.emit("agent_settled", { aborted: true }, {} as ExtensionContext);
		expect(host.sent).toEqual([]);

		await host.emit("agent_settled", {}, {} as ExtensionContext);
		expect(host.sent).toHaveLength(1);
	});

	test("a nudge nothing asked a turn for raises none, and settles nothing", async () => {
		const host = mount();
		await start(host);
		const job = addSource(host, "job");
		job.owes([pendingBurst({ wake: false })]);

		host.broadcast(PENDING_NUDGE_CHANNEL, {});

		expect(host.sent).toEqual([]);
		expect(job.settles).toEqual([]);
		const sent = await askTurn(host);
		expect(sent?.content).toContain("job: 1 background job finished");
	});

	test("a send that throws settles nothing, so the retry reports it again", async () => {
		const host = mount();
		await start(host);
		const job = addSource(host, "job");
		job.owes([pendingBurst({ wake: true })]);

		host.failSend(true);
		host.broadcast(PENDING_NUDGE_CHANNEL, {});
		expect(job.settles).toEqual([]);

		host.failSend(false);
		host.broadcast(PENDING_NUDGE_CHANNEL, {});
		expect(host.sent).toHaveLength(1);
		expect(job.settles).toEqual([{ source: "job", ids: ["j1"], woke: true }]);
	});

	test("a new session forgets the window the last one opened", async () => {
		const host = mount();
		await start(host);
		addSource(host, "job").owes([pendingBurst({ wake: true })]);
		await host.emit("agent_start", {}, {} as ExtensionContext);
		host.broadcast(PENDING_NUDGE_CHANNEL, {});
		expect(host.sent).toEqual([]);

		await start(host);
		host.broadcast(PENDING_NUDGE_CHANNEL, {});

		expect(host.sent).toHaveLength(1);
	});
});
