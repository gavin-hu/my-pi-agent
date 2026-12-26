/**
 * The turn separator: the receipt the line carries and what it sheds at a
 * width, the two roles a run's outcome picks, and the registration that counts
 * one settled run and appends one inert entry per user turn.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { createPadStore } from "../../pad.ts";
import { SeparatorComponent } from "./component.ts";
import { CONFIG } from "./config.ts";
import { receiptLabel, receiptRole, separatorLine } from "./format.ts";
import { registerTurnSeparator } from "./register.ts";
import type { TurnSeparatorData } from "./types.ts";

const plainTheme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

const FULL: TurnSeparatorData = { turn: 3, durationMs: 65_000, tools: 3, failures: 1 };

describe("the receipt", () => {
	test("prints the turn, the duration, the tool count and the failure count at rest", () => {
		expect(receiptLabel(FULL, 80)).toBe(`turn 3 · 1m05s · 3 tools · ${CONFIG.failureGlyph}1`);
	});

	test("sheds the tool count, then the duration, then the outcome, keeping the turn", () => {
		expect(receiptLabel(FULL, 20)).toBe(`turn 3 · ${CONFIG.failureGlyph}1`);
		expect(receiptLabel(FULL, 11)).toBe("turn 3");
	});

	test("keeps the label quiet for a sub-second run and names an abort instead of failures", () => {
		expect(receiptLabel({ turn: 1, durationMs: 500, tools: 0 }, 80)).toBe("turn 1");
		expect(receiptLabel({ turn: 1, aborted: true, failures: 2 }, 80)).toBe(`turn 1 · ${CONFIG.abortedLabel}`);
	});

	test("picks the role from the outcome, abort before failure", () => {
		expect(receiptRole({ turn: 1 })).toBe(CONFIG.labelRole);
		expect(receiptRole({ turn: 1, failures: 1 })).toBe(CONFIG.failureRole);
		expect(receiptRole({ turn: 1, aborted: true })).toBe(CONFIG.abortedRole);
		expect(receiptRole({ turn: 1, aborted: true, failures: 2 })).toBe(CONFIG.abortedRole);
	});
});

describe("separatorLine", () => {
	test("draws one centered rule at the width and insets it by the pad", () => {
		const line = separatorLine(FULL, 40, plainTheme);
		expect(line).toHaveLength(1);
		expect(visibleWidth(line[0] ?? "")).toBeLessThanOrEqual(40);
		expect(stripTerminalSequences(line[0] ?? "")).toContain("turn 3");

		const padded = separatorLine(FULL, 40, plainTheme, 2);
		expect(padded[0]?.startsWith("  ")).toBe(true);
		expect(visibleWidth(padded[0] ?? "")).toBeLessThanOrEqual(40);
	});
});

describe("SeparatorComponent", () => {
	test("renders the line for a width and drops the memo on invalidate", () => {
		const component = new SeparatorComponent(FULL, plainTheme);
		const first = component.render(40);
		expect(component.render(40)).toEqual(first);
		component.invalidate();
		expect(component.render(40)).toEqual(first);
	});
});

type OnHandler = (event: Record<string, unknown>, ctx: ExtensionContext) => unknown;
type EntryRenderer = (entry: { data?: unknown }, options: unknown, theme: Theme) => unknown;

interface Harness {
	state: { appended: Array<{ type: string; data: unknown }>; renderers: Map<string, EntryRenderer> };
	emit(event: string, payload?: Record<string, unknown>): Promise<void>;
	setNow(next: number): void;
	ctx(mode?: string, branch?: unknown[]): ExtensionContext;
}

function harness(): Harness {
	let now = 1_000;
	const state: Harness["state"] = { appended: [], renderers: new Map() };
	const handlers = new Map<string, OnHandler[]>();
	const pi = {
		on: (event: string, handler: OnHandler) => {
			const list = handlers.get(event) ?? [];
			list.push(handler);
			handlers.set(event, list);
		},
		registerEntryRenderer: (type: string, renderer: EntryRenderer) => {
			state.renderers.set(type, renderer);
		},
		appendEntry: (type: string, data: unknown) => {
			state.appended.push({ type, data });
		},
	} as unknown as ExtensionAPI;
	registerTurnSeparator(pi, createPadStore(), { now: () => now });
	let lastCtx: ExtensionContext | undefined;
	return {
		state,
		emit: async (event, payload = {}) => {
			for (const handler of handlers.get(event) ?? []) await handler(payload, lastCtx ?? ({} as ExtensionContext));
		},
		setNow: (next) => {
			now = next;
		},
		ctx: (mode = "tui", branch = []) => {
			lastCtx = {
				mode,
				sessionManager: { getBranch: () => branch },
			} as unknown as ExtensionContext;
			return lastCtx;
		},
	};
}

describe("registerTurnSeparator", () => {
	test("appends one entry per settled run with its receipt, numbered from the branch", async () => {
		const h = harness();
		const branch = [
			{ type: "custom", customType: CONFIG.customType },
			{ type: "custom", customType: CONFIG.customType },
			{ type: "custom", customType: "other" },
		];
		const ctx = h.ctx("tui", branch);
		await h.emit("agent_start");
		await h.emit("tool_execution_start", { parentToolCallId: undefined });
		await h.emit("tool_execution_start", { parentToolCallId: undefined });
		// A nested tool is its parent's implementation detail and is not counted.
		await h.emit("tool_execution_start", { parentToolCallId: "parent" });
		await h.emit("tool_execution_end", { parentToolCallId: undefined, isError: true });
		await h.emit("tool_execution_end", { parentToolCallId: undefined, isError: false });
		await h.emit("tool_execution_end", { parentToolCallId: "parent", isError: true });
		h.setNow(4_000);
		await h.emit("agent_settled", { aborted: false });
		expect(h.state.appended).toEqual([
			{
				type: CONFIG.customType,
				data: { turn: 3, durationMs: 3_000, tools: 2, failures: 1 },
			},
		]);
		expect(ctx.mode).toBe("tui");
	});

	test("records an abort and nothing else when no receipt was opened", async () => {
		const h = harness();
		h.ctx("tui", []);
		await h.emit("agent_settled", { aborted: true });
		expect(h.state.appended).toEqual([{ type: CONFIG.customType, data: { turn: 1, aborted: true } }]);
	});

	test("keeps non-tui transcripts and counts nothing there", async () => {
		const h = harness();
		h.ctx("rpc", []);
		await h.emit("agent_start");
		await h.emit("tool_execution_start", {});
		await h.emit("agent_settled", { aborted: false });
		expect(h.state.appended).toEqual([]);

		// The receipt opened in that mode is closed, so a later tui run starts clean.
		h.ctx("tui", []);
		await h.emit("agent_settled", { aborted: false });
		expect(h.state.appended).toEqual([{ type: CONFIG.customType, data: { turn: 1 } }]);
	});

	test("shutdown drops an open receipt", async () => {
		const h = harness();
		h.ctx("tui", []);
		await h.emit("agent_start");
		await h.emit("session_shutdown");
		h.ctx("tui", []);
		await h.emit("agent_settled", { aborted: false });
		expect(h.state.appended).toEqual([{ type: CONFIG.customType, data: { turn: 1 } }]);
	});

	test("the entry renderer draws valid data and answers undefined for an entry without a turn", () => {
		const h = harness();
		const renderer = h.state.renderers.get(CONFIG.customType);
		expect(renderer).toBeDefined();
		expect(renderer?.({ data: { turn: 2, durationMs: 2_000 } }, {}, plainTheme)).toBeInstanceOf(SeparatorComponent);
		expect(renderer?.({ data: { turn: Number.NaN } }, {}, plainTheme)).toBeUndefined();
		expect(renderer?.({ data: undefined }, {}, plainTheme)).toBeUndefined();
	});
});
