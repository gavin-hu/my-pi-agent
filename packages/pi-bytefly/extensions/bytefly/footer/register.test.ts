/**
 * The footer surface's lifecycle: the tui-only install, the tick that replaces
 * rather than stacks on a tree hop, the shutdown that clears all of it, the
 * once-per-session unpriced notice, and the neutral contribution contract.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import { SUBAGENT_FINISHED_CHANNEL, WORKTREE_CHANGED_CHANNEL } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import type { Tracking } from "@gavin-hu/pi-bytefly/lib/host/git/read.ts";
import {
	FOOTER_REFRESH_CHANNEL,
	type FooterCell,
	type FooterContribution,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/footer-slot.ts";
import { registerFooter } from "./register.ts";
import type { FooterData, TuiLike } from "./types.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "bytefly-footer-"));
	roots.push(dir);
	return dir;
}

const plainTheme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

type FooterFactory = (tui: TuiLike, theme: Theme, footerData: FooterData) => Component;
type OnHandler = (event: Record<string, unknown>, ctx: ExtensionContext) => unknown;

interface ProbeState {
	label: string | null;
	count: number;
	reads: number;
	resets: number;
}

interface Probe {
	contribution: FooterContribution;
	state: ProbeState;
}

/** A contribution with one cell in each contended slot, driven by mutable test state. */
function probe(): Probe {
	const state: ProbeState = { label: null, count: 0, reads: 0, resets: 0 };
	let heldLabel: string | null | undefined;
	let heldCount: number | undefined;
	const contribution: FooterContribution = {
		id: "probe",
		async refresh() {
			state.reads += 1;
			let changed = false;
			if (state.label !== heldLabel) {
				heldLabel = state.label;
				changed = true;
			}
			if (state.count !== heldCount) {
				heldCount = state.count;
				changed = true;
			}
			return changed;
		},
		reset() {
			state.resets += 1;
			heldLabel = undefined;
			heldCount = undefined;
		},
		cells(): readonly FooterCell[] {
			const cells: FooterCell[] = [];
			if (heldLabel !== null && heldLabel !== undefined) {
				cells.push({
					slot: { line: 1, zone: "left", before: "cwd" },
					segment: { id: "probe-label", text: heldLabel, shifts: [], drop: null, separator: " | " },
					order: 0,
				});
			}
			if (heldCount !== undefined && heldCount > 0 && heldLabel) {
				cells.push({
					slot: { line: 1, zone: "right", after: "alert" },
					segment: { id: "probe-count", text: `*${heldCount}`, shifts: [], drop: null, separator: " | " },
					order: 0,
				});
			}
			return cells;
		},
	};
	return { contribution, state };
}

interface FooterHarnessOptions {
	mode?: string;
	entries?: unknown[];
	readTracking?: (cwd: string) => Promise<Tracking | undefined>;
	contributions?: readonly FooterContribution[];
}

interface FooterHarness {
	state: {
		footers: Array<FooterFactory | undefined>;
		schedules: number;
		cancels: number;
		ticks: Array<() => void>;
		renders: number;
		messages: unknown[];
		notifications: string[];
		busChannels: string[];
	};
	tui: TuiLike;
	footerData: FooterData;
	emit(event: string, payload?: Record<string, unknown>): Promise<void>;
	emitBus(channel: string, payload?: unknown): void;
	renderFooter(): string[];
}

function harness(options: FooterHarnessOptions = {}): FooterHarness {
	const cwd = tempDir();
	const state: FooterHarness["state"] = {
		footers: [],
		schedules: 0,
		cancels: 0,
		ticks: [],
		renders: 0,
		messages: [],
		notifications: [],
		busChannels: [],
	};
	const handlers = new Map<string, OnHandler[]>();
	const busHandlers = new Map<string, Array<(data: unknown) => void>>();
	const pi = {
		on: (event: string, handler: OnHandler) => {
			const list = handlers.get(event) ?? [];
			list.push(handler);
			handlers.set(event, list);
		},
		events: {
			on: (channel: string, handler: (data: unknown) => void) => {
				state.busChannels.push(channel);
				const list = busHandlers.get(channel) ?? [];
				list.push(handler);
				busHandlers.set(channel, list);
				return () => {};
			},
			emit: (channel: string, data: unknown) => {
				for (const handler of busHandlers.get(channel) ?? []) handler(data);
			},
		},
		sendMessage: (message: unknown) => {
			state.messages.push(message);
		},
	} as unknown as ExtensionAPI;
	const ctx = {
		mode: options.mode ?? "tui",
		cwd,
		thinkingLevel: null,
		ui: {
			theme: plainTheme,
			setFooter: (factory: unknown) => {
				state.footers.push(factory as FooterFactory | undefined);
			},
		},
		sessionManager: {
			getSessionId: () => "s1",
			getLeafId: () => "leaf-1",
			getEntries: () => options.entries ?? [],
		},
		getContextUsage: () => undefined,
	} as unknown as ExtensionContext;
	const tui: TuiLike = {
		requestRender: () => {
			state.renders += 1;
		},
	};
	const footerData: FooterData = {
		getGitBranch: () => "main",
		getExtensionStatuses: () => new Map(),
		getAvailableProviderCount: () => 1,
		onBranchChange: () => () => {},
	};
	registerFooter(pi, {
		notify: (body) => {
			state.notifications.push(body);
		},
		readTracking:
			options.readTracking ??
			(async () => {
				return undefined;
			}),
		interval: (_ms, run) => {
			state.schedules += 1;
			state.ticks.push(run);
			return () => {
				state.cancels += 1;
			};
		},
		...(options.contributions === undefined ? {} : { contributions: options.contributions }),
	});
	return {
		state,
		tui,
		footerData,
		emit: async (event, payload = {}) => {
			for (const handler of handlers.get(event) ?? []) await handler(payload, ctx);
		},
		emitBus: (channel, payload) => {
			for (const handler of busHandlers.get(channel) ?? []) handler(payload);
		},
		renderFooter: () => {
			const factory = state.footers.at(-1);
			if (factory === undefined) throw new Error("no footer installed");
			return [...factory(tui, plainTheme, footerData).render(80)];
		},
	};
}

async function flush(): Promise<void> {
	for (let index = 0; index < 25; index++) await Promise.resolve();
}

describe("registerFooter — install and teardown", () => {
	test("installs a footer only in a tui session and clears it on shutdown", async () => {
		const rpc = harness({ mode: "rpc" });
		await rpc.emit("session_start");
		expect(rpc.state.footers).toEqual([]);
		expect(rpc.state.schedules).toBe(0);
		await rpc.emit("session_shutdown");
		expect(rpc.state.footers).toEqual([]);

		const tui = harness();
		await tui.emit("session_start");
		expect(tui.state.footers).toHaveLength(1);
		expect(tui.state.schedules).toBe(1);
		await tui.emit("session_shutdown");
		expect(tui.state.footers.at(-1)).toBeUndefined();
		expect(tui.state.cancels).toBe(1);
	});

	test("a tree hop replaces the tick rather than stacking a second one", async () => {
		const p = probe();
		const h = harness({ contributions: [p.contribution] });
		await h.emit("session_start");
		await flush();
		await h.emit("session_tree");
		await flush();
		expect(h.state.schedules).toBe(2);
		expect(h.state.cancels).toBe(1);
		expect(p.state.reads).toBe(2);
	});

	test("the tick re-reads the contribution, repainting only on a change", async () => {
		const p = probe();
		const h = harness({ contributions: [p.contribution] });
		await h.emit("session_start");
		await flush();
		h.renderFooter();
		const before = h.state.renders;
		const reads = p.state.reads;

		p.state.label = "Ada";
		p.state.count = 2;
		h.state.ticks.at(-1)?.();
		await flush();
		expect(p.state.reads).toBe(reads + 1);
		expect(h.state.renders).toBeGreaterThan(before);
		const after = h.state.renders;

		h.state.ticks.at(-1)?.();
		await flush();
		expect(p.state.reads).toBe(reads + 2);
		expect(h.state.renders).toBe(after);
	});

	test("the neutral refresh signal re-reads the contribution and repaints on a change", async () => {
		const p = probe();
		const h = harness({ contributions: [p.contribution] });
		await h.emit("session_start");
		await flush();
		h.renderFooter();
		const before = h.state.renders;
		const reads = p.state.reads;

		p.state.label = "Ada";
		h.emitBus(FOOTER_REFRESH_CHANNEL);
		await flush();
		expect(p.state.reads).toBe(reads + 1);
		expect(h.state.renders).toBeGreaterThan(before);
		expect(h.renderFooter().join("\n")).toContain("Ada");
	});

	test("a worktree change re-reads tracking and repaints", async () => {
		const seen: string[] = [];
		const h = harness({
			readTracking: async (cwd) => {
				seen.push(cwd);
				return { ahead: 1, behind: 0 };
			},
		});
		await h.emit("session_start");
		await import("./tracking.ts");
		await flush();
		h.renderFooter();
		const reads = seen.length;
		const before = h.state.renders;

		h.emitBus(WORKTREE_CHANGED_CHANNEL, { active: true, path: tempDir(), branch: "worktree-feature" });
		await flush();
		expect(seen).toHaveLength(reads + 1);
		expect(h.state.renders).toBeGreaterThan(before);
	});

	test("shutdown stops the tick, resets contributions, and a later tick reads nothing", async () => {
		const p = probe();
		const h = harness({ contributions: [p.contribution] });
		await h.emit("session_start");
		await flush();
		await h.emit("session_shutdown");
		expect(p.state.resets).toBe(1);
		const reads = p.state.reads;
		h.state.ticks.at(-1)?.();
		await flush();
		expect(p.state.reads).toBe(reads);
	});
});

describe("registerFooter — the bar", () => {
	test("draws the bar through the installed factory", async () => {
		const h = harness();
		await h.emit("session_start");
		await flush();
		const lines = h.renderFooter();
		expect(lines.length).toBeGreaterThan(0);
	});

	test("base alone draws no contributed cells", async () => {
		const h = harness();
		await h.emit("session_start");
		await flush();
		const drawn = h.renderFooter().join("\n");
		expect(drawn).toContain("main");
		expect(drawn).not.toContain("Ada");
	});

	test("draws a contribution's cells at its slots", async () => {
		const p = probe();
		const h = harness({ contributions: [p.contribution] });
		await h.emit("session_start");
		p.state.label = "Ada";
		p.state.count = 2;
		h.state.ticks.at(-1)?.();
		await flush();
		const drawn = h.renderFooter().join("\n");
		expect(drawn).toContain("Ada");
		expect(drawn).toContain("*2");
	});

	test("posts the unpriced notice once per session, on the settled run after a render", async () => {
		const entries = [
			{
				type: "usage",
				provider: "anthropic",
				model: "claude-fable-5",
				usage: { input: 100, output: 0, cacheRead: 0, cacheWrite: 0 },
				timestamp: "2026-01-01T00:00:00.000Z",
			},
		];
		const h = harness({ entries });
		await h.emit("session_start");
		await flush();
		h.renderFooter();

		await h.emit("agent_settled", { aborted: false });
		expect(h.state.messages).toHaveLength(1);
		expect(h.state.notifications).toHaveLength(1);
		expect(h.state.notifications[0]).toContain("no rate");

		await h.emit("agent_settled", { aborted: false });
		expect(h.state.messages).toHaveLength(1);
	});

	test("a session with every record priced posts nothing", async () => {
		const h = harness({ entries: [] });
		await h.emit("session_start");
		await flush();
		h.renderFooter();
		await h.emit("agent_settled", { aborted: false });
		expect(h.state.messages).toEqual([]);
		expect(h.state.notifications).toEqual([]);
	});

	test("subscribes to the subagent and footer-refresh channels at registration", () => {
		const h = harness();
		expect(h.state.busChannels).toContain(SUBAGENT_FINISHED_CHANNEL);
		expect(h.state.busChannels).toContain(FOOTER_REFRESH_CHANNEL);
	});
});
