/**
 * The header lifecycle: the `quietStartup` gate, the tui-only install and
 * restore, and the repaint a later update marker triggers.
 */

import { describe, expect, test } from "bun:test";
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
		mode: options.mode ?? "tui",
		ui: {
			theme: plainTheme,
			setHeader: (header: unknown) => {
				state.headers.push(header as HeaderFactory | undefined);
			},
		},
	} as unknown as ExtensionContext;
	const updates = createUpdateState();
	const handle = registerHeader(pi, updates);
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
	test("installs only when quietStartup is true and the session is tui", async () => {
		const off = harness({ quietStartup: false });
		await off.emit("session_start");
		expect(off.state.headers).toEqual([undefined]);

		const unset = harness();
		await unset.emit("session_start");
		expect(unset.state.headers).toEqual([undefined]);

		const rpc = harness({ mode: "rpc", quietStartup: true });
		await rpc.emit("session_start");
		expect(rpc.state.headers).toEqual([]);

		const on = harness({ quietStartup: true });
		await on.emit("session_start");
		expect(on.state.headers).toHaveLength(1);
		expect(on.state.headers[0]).toBeTypeOf("function");
	});

	test("draws the nameplate with the package it belongs to", async () => {
		const on = harness({ quietStartup: true });
		await on.emit("session_start");
		const lines = on.renderHeader() ?? [];
		const joined = lines.join("\n");
		expect(joined).toContain("bytefly");
		expect(joined).toContain("Pi");
	});

	test("refresh re-applies the last session's header", async () => {
		const on = harness({ quietStartup: true });
		expect(on.state.headers).toEqual([]);
		on.handle.refresh();
		expect(on.state.headers).toEqual([]);
		await on.emit("session_start");
		on.handle.refresh();
		expect(on.state.headers).toHaveLength(2);
	});

	test("shutdown clears the header only in a tui session", async () => {
		const on = harness({ quietStartup: true });
		await on.emit("session_start");
		await on.emit("session_shutdown");
		expect(on.state.headers.at(-1)).toBeUndefined();

		const rpc = harness({ mode: "rpc", quietStartup: true });
		await rpc.emit("session_shutdown");
		expect(rpc.state.headers).toEqual([]);
	});
});
