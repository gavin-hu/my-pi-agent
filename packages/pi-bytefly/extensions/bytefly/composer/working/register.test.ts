/**
 * The live working line: the elapsed wording and the tick that starts at
 * `turn_start`, advances once a second and hands the indicator back at
 * `agent_end` or shutdown.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { WORKING_CONFIG } from "./config.ts";
import { formatElapsed, workingLine } from "./format.ts";
import { registerWorkingTimer } from "./register.ts";

type OnHandler = (event: Record<string, unknown>, ctx: ExtensionContext) => unknown;

describe("working wording", () => {
	test("formats the elapsed clock in whole seconds", () => {
		expect(formatElapsed(0)).toBe("0s");
		expect(formatElapsed(-5000)).toBe("0s");
		expect(formatElapsed(Number.NaN)).toBe("0s");
		expect(formatElapsed(42_900)).toBe("42s");
		expect(formatElapsed(65_000)).toBe("1m05s");
		expect(formatElapsed(3_720_000)).toBe("1h02m");
	});

	test("the line is the word and the clock", () => {
		expect(workingLine(4_000)).toBe(`working · 4s`);
	});
});

interface Harness {
	state: {
		messages: Array<string | undefined>;
		schedules: Array<{ intervalMs: number; tick: () => void }>;
		cancels: number;
	};
	emit(event: string, ctx?: ExtensionContext): Promise<void>;
	ctx(mode?: string): ExtensionContext;
	setNow(next: number): void;
}

function harness(): Harness {
	let now = 1_000;
	const state: Harness["state"] = { messages: [], schedules: [], cancels: 0 };
	const handlers = new Map<string, OnHandler[]>();
	const pi = {
		on: (event: string, handler: OnHandler) => {
			const list = handlers.get(event) ?? [];
			list.push(handler);
			handlers.set(event, list);
		},
	} as unknown as ExtensionAPI;
	registerWorkingTimer(pi, {
		now: () => now,
		schedule: (tick, intervalMs) => {
			state.schedules.push({ intervalMs, tick });
			return () => {
				state.cancels += 1;
			};
		},
	});
	return {
		state,
		emit: async (event, ctx) => {
			for (const handler of handlers.get(event) ?? []) await handler({}, ctx ?? makeCtx("tui"));
		},
		ctx: makeCtx,
		setNow: (next) => {
			now = next;
		},
	};
}

function makeCtx(mode: string): ExtensionContext {
	let working: Array<string | undefined> = [];
	const ctx = {
		mode,
		ui: {
			setWorkingMessage: (message: string | undefined) => {
				working = [...working, message];
			},
		},
	} as unknown as ExtensionContext;
	Object.defineProperty(ctx, "messages", { get: () => working });
	return ctx;
}

function messagesOf(ctx: ExtensionContext): Array<string | undefined> {
	return (ctx as unknown as { messages: Array<string | undefined> }).messages;
}

describe("registerWorkingTimer", () => {
	test("starts at turn_start, ticks once a second and resets the message at agent_end", async () => {
		const h = harness();
		const ctx = h.ctx("tui");
		await h.emit("turn_start", ctx);
		expect(messagesOf(ctx)).toEqual(["working · 0s"]);
		expect(h.state.schedules).toHaveLength(1);
		expect(h.state.schedules[0]?.intervalMs).toBe(WORKING_CONFIG.intervalMs);

		h.setNow(5_000);
		h.state.schedules[0]?.tick();
		expect(messagesOf(ctx).at(-1)).toBe("working · 4s");

		await h.emit("agent_end", ctx);
		expect(messagesOf(ctx).at(-1)).toBeUndefined();
		expect(h.state.cancels).toBe(1);
	});

	test("a second turn inside the same run does not restart the clock", async () => {
		const h = harness();
		const ctx = h.ctx("tui");
		await h.emit("turn_start", ctx);
		h.setNow(3_000);
		await h.emit("turn_start", ctx);
		expect(h.state.schedules).toHaveLength(1);
		expect(messagesOf(ctx)).toEqual(["working · 0s"]);
	});

	test("starts again after a run settles and ignores non-tui sessions", async () => {
		const h = harness();
		const ctx = h.ctx("tui");
		await h.emit("turn_start", ctx);
		await h.emit("agent_end", ctx);
		await h.emit("turn_start", ctx);
		expect(h.state.schedules).toHaveLength(2);

		const rpc = h.ctx("rpc");
		await h.emit("turn_start", rpc);
		await h.emit("agent_end", rpc);
		expect(h.state.schedules).toHaveLength(2);
		expect(messagesOf(rpc)).toEqual([]);
	});

	test("shutdown hands the indicator back once and is idempotent", async () => {
		const h = harness();
		const ctx = h.ctx("tui");
		await h.emit("turn_start", ctx);
		await h.emit("session_shutdown", ctx);
		await h.emit("session_shutdown", ctx);
		expect(h.state.cancels).toBe(1);
		expect(messagesOf(ctx)).toEqual(["working · 0s", undefined]);
	});
});
