/**
 * The footer surface's lifecycle: the tui-only install, the tick that replaces
 * rather than stacks on a tree hop, the shutdown that clears all of it, the
 * once-per-session unpriced notice, and the teammate-name fallback rule.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import { SUBAGENT_FINISHED_CHANNEL, TEAMMATE_CHANNEL } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import type { Tracking } from "@gavin-hu/pi-bytefly/lib/host/git/read.ts";
import { registerFooter, teammateNameOf } from "./register.ts";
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

interface FooterHarnessOptions {
	mode?: string;
	entries?: unknown[];
	readName?: () => Promise<string | null>;
	readMail?: () => Promise<number>;
	readTracking?: (cwd: string) => Promise<Tracking | undefined>;
}

interface FooterHarness {
	state: {
		footers: Array<FooterFactory | undefined>;
		schedules: number;
		cancels: number;
		ticks: Array<() => void>;
		renders: number;
		nameReads: number;
		mailReads: number;
		messages: unknown[];
		notifications: string[];
		busChannels: string[];
	};
	tui: TuiLike;
	footerData: FooterData;
	emit(event: string, payload?: Record<string, unknown>): Promise<void>;
	renderFooter(): string[];
	setName(value: string | null): void;
	setMail(value: number): void;
}

function harness(options: FooterHarnessOptions = {}): FooterHarness {
	const cwd = tempDir();
	const state: FooterHarness["state"] = {
		footers: [],
		schedules: 0,
		cancels: 0,
		ticks: [],
		renders: 0,
		nameReads: 0,
		mailReads: 0,
		messages: [],
		notifications: [],
		busChannels: [],
	};
	let name: string | null = null;
	let mail = 0;
	const handlers = new Map<string, OnHandler[]>();
	const pi = {
		on: (event: string, handler: OnHandler) => {
			const list = handlers.get(event) ?? [];
			list.push(handler);
			handlers.set(event, list);
		},
		events: {
			on: (channel: string) => {
				state.busChannels.push(channel);
				return () => {};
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
		readName: async () => {
			state.nameReads += 1;
			return name;
		},
		readMail: async () => {
			state.mailReads += 1;
			return mail;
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
	});
	return {
		state,
		tui,
		footerData,
		emit: async (event, payload = {}) => {
			for (const handler of handlers.get(event) ?? []) await handler(payload, ctx);
		},
		renderFooter: () => {
			const factory = state.footers.at(-1);
			if (factory === undefined) throw new Error("no footer installed");
			return [...factory(tui, plainTheme, footerData).render(80)];
		},
		setName: (value) => {
			name = value;
		},
		setMail: (value) => {
			mail = value;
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
		const h = harness();
		await h.emit("session_start");
		await flush();
		await h.emit("session_tree");
		await flush();
		expect(h.state.schedules).toBe(2);
		expect(h.state.cancels).toBe(1);
		expect(h.state.nameReads).toBe(2);
		expect(h.state.mailReads).toBe(2);
	});

	test("the tick re-reads the name and mail, repainting only on a change", async () => {
		const h = harness();
		await h.emit("session_start");
		await flush();
		h.renderFooter();
		const before = h.state.renders;

		h.setName("Ada");
		h.setMail(2);
		h.state.ticks.at(-1)?.();
		await flush();
		const after = h.state.renders;
		expect(after).toBeGreaterThan(before);

		h.state.ticks.at(-1)?.();
		await flush();
		expect(h.state.renders).toBe(after);
	});

	test("shutdown stops the tick, so a later one reads nothing", async () => {
		const h = harness();
		await h.emit("session_start");
		await flush();
		await h.emit("session_shutdown");
		const reads = h.state.nameReads;
		h.state.ticks.at(-1)?.();
		await flush();
		expect(h.state.nameReads).toBe(reads);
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

	test("subscribes to the subagent and teammate channels at registration", () => {
		const h = harness();
		expect(h.state.busChannels).toContain(SUBAGENT_FINISHED_CHANNEL);
		expect(h.state.busChannels).toContain(TEAMMATE_CHANNEL);
	});
});

describe("teammateNameOf", () => {
	test("answers the recorded team name first", async () => {
		await expect(teammateNameOf({ details: { team: { name: "Ada" } }, label: "gavin" }, ["gavin"])).resolves.toBe(
			"Ada",
		);
	});

	test("falls back to the configured name the label matches without case", async () => {
		await expect(teammateNameOf({ label: "Gavin" }, ["gavin", "ada"])).resolves.toBe("gavin");
	});

	test("answers null when neither the record nor the list names it", async () => {
		await expect(teammateNameOf({ label: "unknown" }, ["gavin"])).resolves.toBeNull();
	});
});
