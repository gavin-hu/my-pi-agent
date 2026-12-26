/**
 * Characterisation of the one-time first-run notice: a TUI session that has
 * neither the bytefly header nor a bytefly theme is told where the two rows
 * live, and the marker keeps every later session quiet.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { NOTICE_TYPE } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import { registerWelcome, welcomeMarkerPath, welcomeWanted } from "./welcome.ts";

const roots: string[] = [];

afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempAgentDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "bytefly-welcome-"));
	roots.push(dir);
	return dir;
}

type SessionStart = (event: unknown, ctx: ExtensionContext) => void;

function harness(options: { agentDir?: string; settings?: Record<string, unknown> } = {}) {
	const agentDir = options.agentDir ?? tempAgentDir();
	const settings = options.settings ?? {};
	const messages: unknown[] = [];
	const handlers: SessionStart[] = [];
	const pi = {
		on: (name: string, handler: SessionStart) => {
			if (name === "session_start") handlers.push(handler);
		},
		getSettings: () => settings,
		sendMessage: (message: unknown) => messages.push(message),
	} as unknown as ExtensionAPI;
	registerWelcome(pi, { agentDir });
	return {
		agentDir,
		messages,
		start(mode = "tui") {
			for (const handler of handlers) handler({}, { mode } as ExtensionContext);
		},
	};
}

describe("when the first-run notice is owed", () => {
	test("asks only when neither the header nor a bytefly theme is on", () => {
		expect(welcomeWanted({})).toBe(true);
		expect(welcomeWanted({ quietStartup: false })).toBe(true);
		expect(welcomeWanted({ theme: "dark" })).toBe(true);
		expect(welcomeWanted({ theme: "" })).toBe(true);
		expect(welcomeWanted({ quietStartup: true })).toBe(false);
		expect(welcomeWanted({ theme: "bytefly-warm" })).toBe(false);
		expect(welcomeWanted({ quietStartup: true, theme: "dark" })).toBe(false);
	});
});

describe("the one-time welcome", () => {
	test("posts the notice once, writes the marker, and stays quiet afterwards", () => {
		const first = harness();
		first.start();
		first.start();

		expect(first.messages).toHaveLength(1);
		expect(first.messages[0]).toMatchObject({
			customType: NOTICE_TYPE,
			display: true,
			details: { source: "bytefly", title: "Welcome to bytefly" },
		});
		expect(existsSync(welcomeMarkerPath(first.agentDir))).toBe(true);
		expect(JSON.parse(readFileSync(welcomeMarkerPath(first.agentDir), "utf8"))).toEqual({ seen: true });

		const next = harness({ agentDir: first.agentDir });
		next.start();
		expect(next.messages).toEqual([]);
	});

	test("writes no marker when the look was already chosen", () => {
		const headerOnly = harness({ settings: { quietStartup: true } });
		headerOnly.start();
		expect(headerOnly.messages).toEqual([]);
		expect(existsSync(welcomeMarkerPath(headerOnly.agentDir))).toBe(false);

		const themed = harness({ settings: { theme: "bytefly-cool", quietStartup: false } });
		themed.start();
		expect(themed.messages).toEqual([]);
		expect(existsSync(welcomeMarkerPath(themed.agentDir))).toBe(false);
	});

	test("posts nothing outside interactive sessions", () => {
		const headless = harness();
		headless.start("print");
		expect(headless.messages).toEqual([]);
		expect(existsSync(welcomeMarkerPath(headless.agentDir))).toBe(false);
	});
});
