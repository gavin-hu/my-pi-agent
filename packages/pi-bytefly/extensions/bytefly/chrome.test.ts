/**
 * The transcript rail and the `chrome` config section: the one-column glyph
 * guard, the hidden-thinking label clamp, the per-load rail store, and the
 * session lifecycle that reloads the section.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	createRailSource,
	DEFAULT_CHROME_CONFIG,
	DEFAULT_RAIL_GLYPH,
	isRailGlyph,
	loadChromeConfig,
	MAX_THINKING_LABEL,
	normalizeChromeConfig,
	normalizeThinkingLabel,
	registerChrome,
} from "./chrome.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempDir(label: string): string {
	const dir = mkdtempSync(join(tmpdir(), `bytefly-chrome-${label}-`));
	roots.push(dir);
	return dir;
}

const CONFIG_ENV = ["PI_CODING_AGENT_DIR", "PI_WORKTREE_MAIN", "PI_WORKTREE_ROOT"] as const;

async function withEnv<T>(agentDir: string, fn: () => T | Promise<T>): Promise<T> {
	const saved = CONFIG_ENV.map((name) => [name, process.env[name]] as const);
	delete process.env.PI_WORKTREE_MAIN;
	delete process.env.PI_WORKTREE_ROOT;
	process.env.PI_CODING_AGENT_DIR = agentDir;
	try {
		return await fn();
	} finally {
		for (const [name, value] of saved) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
	}
}

function writeProject(cwd: string, document: Record<string, unknown>): void {
	mkdirSync(join(cwd, ".pi"), { recursive: true });
	writeFileSync(join(cwd, ".pi", "bytefly.json"), JSON.stringify(document));
}

describe("the chrome section", () => {
	test("keeps a glyph to one visible column and an unstyled one", () => {
		expect(isRailGlyph("│")).toBe(true);
		expect(isRailGlyph("││")).toBe(false);
		expect(isRailGlyph("")).toBe(false);
		expect(isRailGlyph("\u001b")).toBe(false);
		expect(isRailGlyph("界")).toBe(false);
	});

	test("clamps the thinking label and treats empty as a value", () => {
		expect(normalizeThinkingLabel("  Reticulating  ", "base")).toBe("Reticulating");
		expect(normalizeThinkingLabel("", "base")).toBe("");
		expect(normalizeThinkingLabel("x".repeat(MAX_THINKING_LABEL + 1), "base")).toBe("base");
		expect(normalizeThinkingLabel(42, "base")).toBe("base");
	});

	test("a total normalizer falls back per field and never throws", () => {
		expect(normalizeChromeConfig(undefined, DEFAULT_CHROME_CONFIG)).toEqual(DEFAULT_CHROME_CONFIG);
		expect(normalizeChromeConfig({ rail: "││", thinking: "x".repeat(99) }, DEFAULT_CHROME_CONFIG)).toEqual({
			rail: DEFAULT_RAIL_GLYPH,
			thinking: DEFAULT_CHROME_CONFIG.thinking,
		});
		expect(normalizeChromeConfig({ rail: "+", thinking: "Planning" }, DEFAULT_CHROME_CONFIG)).toEqual({
			rail: "+",
			thinking: "Planning",
		});
	});

	test("reads the project document over the defaults", async () => {
		const agentDir = tempDir("agent");
		const cwd = tempDir("project");
		writeProject(cwd, { chrome: { rail: "+", thinking: "Planning" } });
		await withEnv(agentDir, () => {
			expect(loadChromeConfig(cwd)).toEqual({ rail: "+", thinking: "Planning" });
			writeFileSync(join(cwd, ".pi", "bytefly.json"), "{ not json");
			expect(loadChromeConfig(cwd)).toEqual(DEFAULT_CHROME_CONFIG);
		});
	});
});

describe("createRailSource", () => {
	test("defaults to the vocabulary's glyph and ignores an invalid set", () => {
		const rail = createRailSource();
		expect(rail.resolve()).toBe(DEFAULT_RAIL_GLYPH);
		rail.set("+");
		expect(rail.resolve()).toBe("+");
		rail.set("++");
		expect(rail.resolve()).toBe("+");
		expect(createRailSource("++").resolve()).toBe(DEFAULT_RAIL_GLYPH);
	});
});

describe("registerChrome", () => {
	test("loads the rail on session start and labels hidden thinking only in a tui session", async () => {
		const agentDir = tempDir("agent");
		const cwd = tempDir("project");
		writeProject(cwd, { chrome: { rail: "+", thinking: "Planning" } });
		const labels: Array<string | undefined> = [];
		const handlers = new Map<string, Array<(event: Record<string, unknown>, ctx: ExtensionContext) => unknown>>();
		const pi = {
			on: (event: string, handler: (event: Record<string, unknown>, ctx: ExtensionContext) => unknown) => {
				const list = handlers.get(event) ?? [];
				list.push(handler);
				handlers.set(event, list);
			},
		} as unknown as ExtensionAPI;
		const emit = async (event: string, ctx: ExtensionContext): Promise<void> => {
			for (const handler of handlers.get(event) ?? []) await handler({}, ctx);
		};
		await withEnv(agentDir, async () => {
			const rail = registerChrome(pi);
			const tui = {
				mode: "tui",
				cwd,
				ui: { setHiddenThinkingLabel: (label: string) => labels.push(label) },
			} as unknown as ExtensionContext;
			await emit("session_start", tui);
			expect(rail.resolve()).toBe("+");
			expect(labels).toEqual(["Planning"]);

			const rpc = { mode: "rpc", cwd, ui: {} } as unknown as ExtensionContext;
			await emit("session_tree", rpc);
			expect(rail.resolve()).toBe("+");
			expect(labels).toEqual(["Planning"]);
		});
	});
});
