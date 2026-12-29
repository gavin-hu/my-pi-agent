/**
 * The `/bytefly` command: registration, the bare surface, argument refusals, the
 * settings listing, theme narrowing and the single dock mount in a tui session.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionCommandContext, Theme } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import type { SettingsContribution } from "@gavin-hu/pi-bytefly/lib/host/settings.ts";
import { registerSettingsContribution } from "@gavin-hu/pi-bytefly/lib/host/settings.ts";
import { FOOTER_ROWS } from "../footer/render/lines.ts";
import { settingRows, settingViews } from "../settings/catalogue.ts";
import type { SettingsRuntime, SettingsRuntimeDeps } from "../settings/runtime.ts";
import { openingScope, writeScope } from "../settings/scope.ts";
import type { HostTheme } from "../settings/themes.ts";
import { SHIPPED_THEMES_DIR } from "../settings/themes.ts";
import { registerPanel, type PanelCommandDeps } from "./commands.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempDir(label: string): string {
	const dir = mkdtempSync(join(tmpdir(), `bytefly-commands-${label}-`));
	roots.push(dir);
	return dir;
}

const ENV_KEYS = ["PI_CODING_AGENT_DIR", "PI_WORKTREE_MAIN", "PI_WORKTREE_ROOT", "GIT_DIR", "GIT_WORK_TREE"] as const;

async function withEnv<T>(agentDir: string, fn: () => Promise<T>): Promise<T> {
	const saved = ENV_KEYS.map((name) => [name, process.env[name]] as const);
	for (const name of ["PI_WORKTREE_MAIN", "PI_WORKTREE_ROOT", "GIT_DIR", "GIT_WORK_TREE"]) delete process.env[name];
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

const plainTheme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

function surface(deps: SettingsRuntimeDeps): SettingsRuntime {
	const snapshot = {
		app: deps.store.globalSettings(),
		global: {},
		project: {},
		themes: deps.themes ?? [],
	};
	let scope = openingScope(deps.remembered, deps.trusted);
	return {
		scope: () => scope,
		setScope: (next) => {
			if (next === "project" && !deps.trusted) return;
			if (next === scope) return;
			scope = next;
			deps.remember?.(next);
		},
		projectAvailable: () => deps.trusted,
		views: (viewScope) => settingViews(snapshot, viewScope, settingRows(deps.contributions ?? [])),
		change: async () => {},
		setValue: async () => true,
		reset: async () => true,
		sectionDocument: () => ({}),
		isDirty: () => false,
		pending: () => [],
		markApplied: () => {},
		onChange: () => () => {},
	};
}

interface Command {
	description?: string;
	getArgumentCompletions?: (prefix: string) => Array<{ value: string; label: string }> | null;
	handler: (args: string, ctx: ExtensionCommandContext) => Promise<void>;
}

interface HarnessOptions {
	mode?: string;
	trusted?: boolean;
	themes?: HostTheme[];
	deps?: Partial<PanelCommandDeps>;
	contributions?: readonly SettingsContribution[];
}

interface Harness {
	command: Command;
	notices: Array<{ message: string; kind: string }>;
	customs: number;
	agentDir: string;
	run(args: string): Promise<void>;
	renderMount(width: number): string[];
}

async function harness(options: HarnessOptions = {}): Promise<Harness> {
	const agentDir = tempDir("agent");
	const cwd = tempDir("project");
	const commands = new Map<string, Command>();
	const notices: Array<{ message: string; kind: string }> = [];
	const state = { customs: 0 };
	let mounted: Component | undefined;
	const listeners = new Map<string, Set<(data: unknown) => void>>();
	const events = {
		on: (channel: string, handler: (data: unknown) => void) => {
			const set = listeners.get(channel) ?? new Set();
			set.add(handler);
			listeners.set(channel, set);
			return () => set.delete(handler);
		},
		emit: (channel: string, data: unknown) => {
			for (const handler of listeners.get(channel) ?? []) handler(data);
		},
	};
	const pi = {
		registerCommand: (name: string, command: Command) => {
			commands.set(name, command);
		},
		events,
		exec: async () => ({ stdout: "", stderr: "", code: 0 }),
		getSettings: () => ({}),
	} as unknown as ExtensionAPI;
	for (const contribution of options.contributions ?? []) registerSettingsContribution(pi, contribution);
	const ctx = {
		cwd,
		mode: options.mode ?? "print",
		isProjectTrusted: () => options.trusted ?? true,
		ui: {
			notify: (message: string, kind?: string) => {
				notices.push({ message, kind: kind ?? "info" });
			},
			getAllThemes: () => options.themes ?? [],
			custom: async (factory: unknown) => {
				state.customs += 1;
				const build = factory as (
					tui: { requestRender: () => void; terminal: { rows: number } },
					theme: Theme,
					keybindings: Record<string, never>,
					done: () => void,
				) => Component;
				mounted = build({ requestRender: () => {}, terminal: { rows: 40 } }, plainTheme, {}, () => {});
				return undefined;
			},
		},
	} as unknown as ExtensionCommandContext;
	registerPanel(pi, { settings: options.deps?.settings ?? surface });
	const command = commands.get("bytefly");
	if (command === undefined) throw new Error("bytefly command not registered");
	return {
		command,
		notices,
		agentDir,
		get customs() {
			return state.customs;
		},
		run: (args) => withEnv(agentDir, () => command.handler(args, ctx)),
		renderMount: (width) => {
			if (mounted === undefined) return [];
			return [...mounted.render(width)];
		},
	};
}

describe("the /bytefly command", () => {
	test("registers one bare command with no argument completions", async () => {
		const h = await harness();
		expect(h.command.description).toContain("settings center");
		expect(h.command.getArgumentCompletions).toBeUndefined();
	});

	test("refuses any argument, naming the sanitized word and /bytefly", async () => {
		const h = await harness();
		for (const word of ["settings", "update", "upgrade", "prices", "skills"]) {
			await h.run(word);
			expect(h.notices.at(-1)?.message).toContain(`unknown argument "${word}"`);
			expect(h.notices.at(-1)?.message).toContain("use /bytefly");
		}

		await h.run("bad\u001b[31m");
		expect(h.notices.at(-1)?.message).not.toContain("\u001b");
		expect(h.notices.at(-1)?.message).toContain('unknown argument "bad');
	});

	test("prints the settings listing outside tui and names the remembered scope", async () => {
		const h = await harness();
		await h.run("");
		const text = h.notices.at(-1)?.message ?? "";
		expect(text).toContain("bytefly: Settings · Project · 10 settings");
		expect(text).toContain("Startup screen: Off");
		expect(text).toContain("Currency: USD ($)");

		writeScope(h.agentDir, "global");
		await h.run("");
		expect(h.notices.at(-1)?.message).toContain("bytefly: Settings · Global");
	});

	test("collects facet settings rows over the bus and lists them", async () => {
		const contribution: SettingsContribution = {
			rows: [
				{
					id: "extra.flag",
					group: "Extras",
					label: "Extra flag",
					description: "A contributed flag.",
					source: "bytefly",
					kind: "boolean",
					fallback: "false",
					json: "boolean",
					options: [
						{ value: "false", label: "Off" },
						{ value: "true", label: "On" },
					],
					config: { section: "extra", path: ["flag"] },
				},
			],
		};
		const h = await harness({ contributions: [contribution] });
		await h.run("");
		const text = h.notices.at(-1)?.message ?? "";
		expect(text).toContain("bytefly: Settings · Project · 11 settings");
		expect(text).toContain("Extra flag: Off");
	});

	test("offers only this package's shipped themes to the settings runtime", async () => {
		let themes: readonly string[] | undefined;
		const h = await harness({
			themes: [
				{ name: "system" },
				{ name: "dark", path: "/pi/themes/dark.json" },
				{ name: "bytefly-dark", path: join(SHIPPED_THEMES_DIR, "bytefly-dark.json") },
				{ name: "mine", path: "/agent/themes/mine.json" },
			],
			deps: {
				settings: (deps) => {
					themes = deps.themes;
					return surface(deps);
				},
			},
		});
		await h.run("");
		expect(themes).toEqual(["bytefly-dark"]);
	});

	test("mounts the dock once in tui and budgets it above the footer", async () => {
		const h = await harness({ mode: "tui" });
		await h.run("");
		expect(h.customs).toBe(1);
		const lines = h.renderMount(80);
		expect(lines.length).toBeGreaterThan(0);
		expect(lines.length).toBeLessThanOrEqual(40 - FOOTER_ROWS);
		expect(lines.join("\n")).toContain("Bytefly · Settings");
		expect(lines.join("\n")).toContain("Startup screen");
	});
});
