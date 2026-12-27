/**
 * The header lifecycle: the package default installs it when no settings file names quietStartup,
 * an explicit value wins, it is tui-only, and a later update marker repaints it.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import { registerHeader } from "./register.ts";
import { createUpdateState, type UpdateSource } from "../update/state.ts";

type HeaderFactory = (theme: Theme) => Component;
type OnHandler = (event: Record<string, unknown>, ctx: ExtensionContext) => unknown;

const plainTheme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

let dir = "";
let agentDir = "";
let previousRoot: string | undefined;
let previousCheckout: string | undefined;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "bytefly-header-"));
	agentDir = join(dir, "agent");
	mkdirSync(agentDir, { recursive: true });
	previousRoot = process.env.PI_WORKTREE_ROOT;
	previousCheckout = process.env.PI_WORKTREE_MAIN;
	delete process.env.PI_WORKTREE_ROOT;
	delete process.env.PI_WORKTREE_MAIN;
});

afterEach(() => {
	if (previousRoot === undefined) delete process.env.PI_WORKTREE_ROOT;
	else process.env.PI_WORKTREE_ROOT = previousRoot;
	if (previousCheckout === undefined) delete process.env.PI_WORKTREE_MAIN;
	else process.env.PI_WORKTREE_MAIN = previousCheckout;
	rmSync(dir, { recursive: true, force: true });
});

interface Harness {
	state: { headers: Array<HeaderFactory | undefined>; renders: number };
	updates: UpdateSource;
	handle: { refresh(): void };
	emit(event: string): Promise<void>;
	renderHeader(): string[] | undefined;
}

function harness(options: { mode?: string; quietStartup?: unknown; outputPad?: number } = {}): Harness {
	const state: Harness["state"] = { headers: [], renders: 0 };
	const handlers = new Map<string, OnHandler[]>();
	const pi = {
		on: (event: string, handler: OnHandler) => {
			const list = handlers.get(event) ?? [];
			list.push(handler);
			handlers.set(event, list);
		},
		getSettings: () => ({ quietStartup: options.quietStartup, outputPad: options.outputPad }),
	} as unknown as ExtensionAPI;
	const ctx = {
		cwd: dir,
		mode: options.mode ?? "tui",
		ui: {
			theme: plainTheme,
			setHeader: (header: unknown) => {
				state.headers.push(header as HeaderFactory | undefined);
			},
		},
	} as unknown as ExtensionContext;
	const updates = createUpdateState();
	const handle = registerHeader(pi, updates, undefined, { agentDir });
	return {
		state,
		updates,
		handle,
		emit: async (event) => {
			for (const handler of handlers.get(event) ?? []) await handler({}, ctx);
		},
		renderHeader: () => {
			const factory = state.headers.at(-1);
			if (factory === undefined) return undefined;
			const component = factory(plainTheme);
			state.renders += 1;
			return [...component.render(80)];
		},
	};
}

describe("registerHeader", () => {
	test("installs by default when no settings file names quietStartup, and obeys an explicit value", async () => {
		const unset = harness();
		await unset.emit("session_start");
		expect(unset.state.headers).toHaveLength(1);
		expect(unset.state.headers[0]).toBeTypeOf("function");

		writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ quietStartup: false }));
		const off = harness({ quietStartup: false });
		await off.emit("session_start");
		expect(off.state.headers).toEqual([undefined]);

		writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ quietStartup: true }));
		const on = harness({ quietStartup: true });
		await on.emit("session_start");
		expect(on.state.headers).toHaveLength(1);

		const rpc = harness({ mode: "rpc", quietStartup: true });
		await rpc.emit("session_start");
		expect(rpc.state.headers).toEqual([]);
	});

	test("draws the nameplate with the package it belongs to", async () => {
		const on = harness();
		await on.emit("session_start");
		const lines = on.renderHeader() ?? [];
		const joined = lines.join("\n");
		expect(joined).toContain("bytefly");
		expect(joined).toContain("Pi");
	});

	test("refresh re-applies the last session's header", async () => {
		const on = harness();
		expect(on.state.headers).toEqual([]);
		on.handle.refresh();
		expect(on.state.headers).toEqual([]);
		await on.emit("session_start");
		on.handle.refresh();
		expect(on.state.headers).toHaveLength(2);
	});

	test("shutdown clears the header only in a tui session", async () => {
		const on = harness();
		await on.emit("session_start");
		await on.emit("session_shutdown");
		expect(on.state.headers.at(-1)).toBeUndefined();

		const rpc = harness({ mode: "rpc", quietStartup: true });
		await rpc.emit("session_shutdown");
		expect(rpc.state.headers).toEqual([]);
	});
});
