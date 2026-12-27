/**
 * Package-default appearance: no explicit theme applies bytefly-warm; an explicit theme in either
 * settings file wins; non-TUI sessions call nothing.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { DEFAULT_BYTEFLY_THEME, registerAppearance } from "./appearance.ts";

let dir = "";
let agentDir = "";
let previousRoot: string | undefined;
let previousCheckout: string | undefined;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "bytefly-appearance-"));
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

type Handler = (event: Record<string, unknown>, ctx: ExtensionContext) => void;

function harness() {
	const handlers: Handler[] = [];
	const themes: string[] = [];
	const pi = {
		on: (name: string, handler: Handler) => {
			if (name === "session_start") handlers.push(handler);
		},
	} as unknown as ExtensionAPI;
	registerAppearance(pi, { agentDir });
	const start = (mode = "tui") => {
		const ctx = {
			cwd: dir,
			mode,
			ui: { setTheme: (theme: string) => themes.push(theme) },
		} as unknown as ExtensionContext;
		for (const handler of handlers) handler({}, ctx);
	};
	return { themes, start };
}

describe("registerAppearance", () => {
	test("applies the default palette when no settings file names a theme", () => {
		const fake = harness();
		fake.start();
		expect(fake.themes).toEqual([DEFAULT_BYTEFLY_THEME]);
	});

	test("leaves an explicit theme alone, in global or project settings", () => {
		writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ theme: "dark" }));
		const fake = harness();
		fake.start();
		expect(fake.themes).toEqual([]);
	});

	test("does nothing outside the TUI", () => {
		const fake = harness();
		fake.start("print");
		expect(fake.themes).toEqual([]);
	});
});
